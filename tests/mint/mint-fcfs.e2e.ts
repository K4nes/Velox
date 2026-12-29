import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { JsonValue, Screen } from 'e2e'
import type { Browser, WebApp, WebRoute } from '@e2e-dev/web'
import {
  decodeFunctionData,
  encodeFunctionData,
  encodeFunctionResult,
  keccak256,
  parseAbi,
  parseTransaction,
  recoverTransactionAddress,
} from 'viem'
import type { TransactionSerialized } from 'viem'
import {
  SEADROP_PUBLIC_ABI,
  SEADROP_V1_ADDRESS,
  encodeSeaDropPublicMint,
} from '@/lib/mint/seadrop-public-abi'
import type { MintTraceApi } from '@/lib/mint/mint-trace'
import {
  mintWallets,
  openseaConnection,
  pinWalletChain,
  testRpc,
  walletFolder,
} from '../support/data'
import {
  MINT_TEST_RPC_URL,
  SCATTER_CONTRACT,
  checkCollection,
  mockScatterNetwork,
  oneWallet,
} from '../support/mint'
import { seedVelox } from '../support/seed'
import type { FolderRow, WalletRow } from '../support/seed'

declare global {
  interface Window {
    __veloxMintTrace?: MintTraceApi
  }
}

const CONTRACT = '0x00000000000000000000000000000000000000aa' as const
const FEE_RECIPIENT = '0x00000000000000000000000000000000000000fe' as const
const PUBLIC_ETH_RPC = 'https://public.velox.test/eth'
const PRIVATE_ETH_RPC = 'https://private.velox.test/eth'
const RPC_ROUTE = /rpc\.velox\.test/
const PUBLIC_ETH_ROUTE = /public\.velox\.test/
const PRIVATE_ETH_ROUTE = /private\.velox\.test/
const PRICE_WEI = '1000000000000000'
const UNIT_AMOUNT = '1000'
const MINT_DATA = '0x4a21a2df'
const TOKEN = '0x4444444444444444444444444444444444444444' as const
const ZERO_ADDRESS = `0x${'00'.repeat(20)}`
const SEADROP_MINT_PUBLIC_SELECTOR = '0x161ac21f'
const ERC20_APPROVE_ABI = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
])
const LIST_PAYMENTS = [
  {
    currencyAddress: TOKEN,
    currencySymbol: 'TKN',
    currencyDecimals: 0,
    unitPaymentValue: UNIT_AMOUNT,
  },
]

type MethodRequest = { id?: JsonValue; method?: string; params?: unknown[] }

type FcfsSend = {
  label: string
  address: string
  txHash: string
  to: string
  data: string
  value: string
  gas: string
  nonce: number
  chainId: number | undefined
  maxFeePerGas: string | undefined
  maxPriorityFeePerGas: string | undefined
  at: number
  /** The test's chain clock when the send arrived. */
  chainNow: number
}

type EthCallAnswer = { to?: string; selector: string; result: string }

type FcfsRpcOptions = {
  browser: Browser
  chainId?: number
  blockTime: () => number
  sendDelayMs?: number
  sendDelayByAddress?: Record<string, number>
  ethCalls?: readonly EthCallAnswer[]
  tokenBalances?: readonly { token: string; owner: string; balance: string }[]
  tokenAllowances?: readonly {
    token: string
    owner: string
    spender: string
    allowance: string
  }[]
  tokenMetadata?: readonly {
    token: string
    symbol: string
    decimals: number
  }[]
  pendingReceipt?: (txHash: string, sends: readonly FcfsSend[]) => boolean
}

type FcfsRpc = {
  attach: (url: string | RegExp, label: string) => Promise<void>
  sends: FcfsSend[]
  requests: { label: string; method: string }[]
  count: (method: string, label?: string) => number
  peakInFlightSends: () => number
}

type TraceEvent = { kind: string; wall: number }

// ABI-encoded `string`, the shape a token's `symbol()` answer takes.
function abiString(value: string): string {
  const bytes = new TextEncoder().encode(value)
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
  const offset = (32).toString(16).padStart(64, '0')
  const length = bytes.length.toString(16).padStart(64, '0')
  const padded = hex.padEnd(Math.ceil(bytes.length / 32) * 64, '0')
  return `0x${offset}${length}${padded}`
}

function blockBody(timestampMs: number): JsonValue {
  return {
    number: '0x1',
    hash: `0x${'11'.repeat(32)}`,
    parentHash: `0x${'22'.repeat(32)}`,
    nonce: '0x0000000000000000',
    mixHash: `0x${'33'.repeat(32)}`,
    sha3Uncles: `0x${'44'.repeat(32)}`,
    logsBloom: `0x${'00'.repeat(256)}`,
    transactionsRoot: `0x${'55'.repeat(32)}`,
    stateRoot: `0x${'66'.repeat(32)}`,
    receiptsRoot: `0x${'77'.repeat(32)}`,
    miner: ZERO_ADDRESS,
    difficulty: '0x0',
    totalDifficulty: '0x0',
    extraData: '0x',
    size: '0x0',
    gasLimit: '0x1c9c380',
    gasUsed: '0x0',
    timestamp: `0x${Math.max(0, Math.floor(timestampMs / 1000)).toString(16)}`,
    transactions: [],
    uncles: [],
    baseFeePerGas: '0x1',
  }
}

/**
 * Answers every JSON-RPC call an FCFS run makes: the chain clock is controlled
 * by `blockTime`, broadcasts are decoded and recorded with the clock they saw,
 * an `approve` send updates the token allowance, and a receipt can be held
 * pending by hash. `attach` binds the same answers to one or more endpoints so a
 * test can tell which route a send used.
 */
async function mockFcfsRpc(options: FcfsRpcOptions): Promise<FcfsRpc> {
  const sends: FcfsSend[] = []
  const requests: { label: string; method: string }[] = []
  const nonces = new Map<string, number>()
  const transactions = new Map<string, JsonValue>()
  const balances = new Map(
    (options.tokenBalances ?? []).map((entry) => [
      `${entry.token.toLowerCase()}:${entry.owner.toLowerCase()}`,
      entry.balance,
    ])
  )
  const allowances = new Map(
    (options.tokenAllowances ?? []).map((entry) => [
      `${entry.token.toLowerCase()}:${entry.owner.toLowerCase()}:${entry.spender.toLowerCase()}`,
      entry.allowance,
    ])
  )
  const metadata = new Map(
    (options.tokenMetadata ?? []).map((entry) => [
      entry.token.toLowerCase(),
      entry,
    ])
  )
  let inFlightSends = 0
  let peakInFlightSends = 0

  async function handle(route: WebRoute, label: string): Promise<void> {
    const body = JSON.parse(route.request.postData ?? '{}') as MethodRequest
    const method = body.method ?? ''
    const params = body.params ?? []
    requests.push({ label, method })
    const ok = (result: JsonValue) =>
      route.fulfill({
        status: 200,
        json: { jsonrpc: '2.0', id: body.id ?? null, result },
      })
    const fail = (message: string, code = -32601) =>
      route.fulfill({
        status: 200,
        json: {
          jsonrpc: '2.0',
          id: body.id ?? null,
          error: { code, message },
        },
      })

    switch (method) {
      case 'eth_chainId':
        await ok(`0x${(options.chainId ?? 4663).toString(16)}`)
        return
      case 'eth_blockNumber':
        await ok('0x2')
        return
      case 'eth_getBlockByNumber':
        await ok(blockBody(options.blockTime()))
        return
      case 'eth_maxPriorityFeePerGas':
      case 'eth_gasPrice':
        await ok('0x3b9aca00')
        return
      case 'eth_estimateGas':
        await ok('0x30d40')
        return
      case 'eth_getBalance':
        await ok('0xde0b6b3a7640000')
        return
      case 'eth_getCode':
        await ok('0x')
        return
      case 'eth_getTransactionCount': {
        const address = String(params[0] ?? '').toLowerCase()
        await ok(`0x${(nonces.get(address) ?? 0).toString(16)}`)
        return
      }
      case 'eth_call': {
        const call = (params[0] ?? {}) as { to?: string; data?: string }
        const to = (call.to ?? '').toLowerCase()
        const data = call.data ?? ''
        const selector = data.slice(0, 10).toLowerCase()
        if (selector === '0x70a08231') {
          const owner = `0x${data.slice(34, 74)}`.toLowerCase()
          const value = balances.get(`${to}:${owner}`) ?? '0'
          await ok(`0x${BigInt(value).toString(16).padStart(64, '0')}`)
          return
        }
        if (selector === '0xdd62ed3e') {
          const owner = `0x${data.slice(34, 74)}`.toLowerCase()
          const spender = `0x${data.slice(98, 138)}`.toLowerCase()
          const value = allowances.get(`${to}:${owner}:${spender}`) ?? '0'
          await ok(`0x${BigInt(value).toString(16).padStart(64, '0')}`)
          return
        }
        if (selector === '0x95d89b41') {
          const entry = metadata.get(to)
          if (entry === undefined) {
            await fail('execution reverted', -32000)
            return
          }
          await ok(abiString(entry.symbol))
          return
        }
        if (selector === '0x313ce567') {
          const entry = metadata.get(to)
          if (entry === undefined) {
            await fail('execution reverted', -32000)
            return
          }
          await ok(
            `0x${BigInt(entry.decimals).toString(16).padStart(64, '0')}`
          )
          return
        }
        const matched = (options.ethCalls ?? []).find(
          (entry) =>
            entry.selector.toLowerCase() === selector &&
            (entry.to === undefined || entry.to.toLowerCase() === to)
        )
        if (matched !== undefined) {
          await ok(matched.result)
          return
        }
        await fail(`unexpected eth_call selector ${selector}`, -32000)
        return
      }
      case 'eth_sendRawTransaction': {
        const raw = String(params[0] ?? '0x') as TransactionSerialized
        const address = (
          await recoverTransactionAddress({ serializedTransaction: raw })
        ).toLowerCase()
        const transaction = parseTransaction(raw)
        const to = (transaction.to ?? '').toLowerCase()
        const data = transaction.data ?? '0x'
        const txHash = keccak256(raw).toLowerCase()
        inFlightSends += 1
        peakInFlightSends = Math.max(peakInFlightSends, inFlightSends)
        sends.push({
          label,
          address,
          txHash,
          to,
          data,
          value: (transaction.value ?? 0n).toString(),
          gas: (transaction.gas ?? 0n).toString(),
          nonce: transaction.nonce ?? 0,
          chainId: transaction.chainId,
          maxFeePerGas: transaction.maxFeePerGas?.toString(),
          maxPriorityFeePerGas: transaction.maxPriorityFeePerGas?.toString(),
          at: Date.now(),
          chainNow: options.blockTime(),
        })
        nonces.set(
          address,
          Math.max(nonces.get(address) ?? 0, (transaction.nonce ?? 0) + 1)
        )
        transactions.set(txHash, {
          hash: txHash,
          blockHash: null,
          blockNumber: null,
          transactionIndex: null,
          from: address,
          to,
          value: `0x${(transaction.value ?? 0n).toString(16)}`,
          input: data,
          nonce: `0x${(transaction.nonce ?? 0).toString(16)}`,
          gas: `0x${(transaction.gas ?? 0n).toString(16)}`,
          gasPrice: '0x0',
          maxFeePerGas: `0x${(transaction.maxFeePerGas ?? 0n).toString(16)}`,
          maxPriorityFeePerGas: `0x${(
            transaction.maxPriorityFeePerGas ?? 0n
          ).toString(16)}`,
          type: '0x2',
          chainId: `0x${(transaction.chainId ?? 4663).toString(16)}`,
        })
        if (data.slice(0, 10).toLowerCase() === '0x095ea7b3') {
          const spender = `0x${data.slice(34, 74)}`.toLowerCase()
          const amount = BigInt(`0x${data.slice(74, 138)}`)
          allowances.set(`${to}:${address}:${spender}`, amount.toString())
        }
        const delay =
          options.sendDelayByAddress?.[address] ?? options.sendDelayMs ?? 0
        if (delay > 0) {
          await new Promise((resolve) => setTimeout(resolve, delay))
        }
        inFlightSends -= 1
        await ok(txHash)
        return
      }
      case 'eth_getTransactionReceipt': {
        const hash = String(params[0] ?? '').toLowerCase()
        if (!transactions.has(hash)) {
          await fail(`unknown transaction hash ${hash}`, -32000)
          return
        }
        if (options.pendingReceipt?.(hash, sends) === true) {
          await ok(null)
          return
        }
        const sent = sends.find((entry) => entry.txHash === hash)
        await ok({
          transactionHash: hash,
          transactionIndex: '0x0',
          blockHash: `0x${'00'.repeat(32)}`,
          blockNumber: '0x1',
          from: sent?.address ?? ZERO_ADDRESS,
          to: sent?.to ?? ZERO_ADDRESS,
          cumulativeGasUsed: '0x5208',
          gasUsed: '0x5208',
          contractAddress: null,
          logs: [],
          logsBloom: `0x${'00'.repeat(256)}`,
          status: '0x1',
          type: '0x2',
          effectiveGasPrice: '0x1',
        })
        return
      }
      case 'eth_getTransactionByHash': {
        const hash = String(params[0] ?? '').toLowerCase()
        await ok(transactions.get(hash) ?? null)
        return
      }
      default:
        await fail(`unexpected RPC method ${method}`)
    }
  }

  return {
    attach: async (url, label) => {
      await options.browser.route(url, (route) => handle(route, label))
    },
    sends,
    requests,
    count: (method, label) =>
      requests.filter(
        (entry) =>
          entry.method === method &&
          (label === undefined || entry.label === label)
      ).length,
    peakInFlightSends: () => peakInFlightSends,
  }
}

type DropStageFixture = {
  uuid: string
  label?: string
  stageType?: string
  priceWei?: string
  maxPerWallet?: string
  startTime: string
  endTime: string
}

/** Answers OpenSea sign-in, collection, drop, eligibility and mint in memory. */
async function mockOpenSeaDrop(options: {
  browser: Browser
  slug: string
  chain: string
  contract: string
  stage: DropStageFixture
  active: boolean
}): Promise<{ mintCalls: number[] }> {
  const mintCalls: number[] = []
  const stageJson = {
    uuid: options.stage.uuid,
    stage_type: options.stage.stageType ?? 'public',
    label: options.stage.label ?? 'Public',
    price: options.stage.priceWei ?? '0',
    max_per_wallet: options.stage.maxPerWallet ?? '1',
    start_time: options.stage.startTime,
    end_time: options.stage.endTime,
  }
  await options.browser.route(/\/api\/auth\/nonce$/, async (route) => {
    await route.fulfill({
      status: 200,
      json: { message: 'velox deterministic sign-in' },
    })
  })
  await options.browser.route(/\/api\/auth\/token$/, async (route) => {
    await route.fulfill({
      status: 200,
      json: { token: 'deterministic-token', expiresAt: Date.now() + 3_600_000 },
    })
  })
  await options.browser.route(/\/api\/v2\/collections\/[^/]+$/, async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        collection: options.slug,
        name: 'Mock Drop',
        image_url: '',
        total_supply: 100,
        contracts: [{ address: options.contract, chain: options.chain }],
      },
    })
  })
  await options.browser.route(
    /\/api\/v2\/drops\/[^/]+\/eligibility$/,
    async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          stages: [
            {
              stage_uuid: options.stage.uuid,
              is_eligible: true,
              max_total_mintable_by_wallet: stageJson.max_per_wallet,
              price: stageJson.price,
            },
          ],
        },
      })
    }
  )
  await options.browser.route(/\/api\/v2\/drops\/[^/]+\/mint$/, async (route) => {
    mintCalls.push(Date.now())
    await route.fulfill({
      status: 200,
      json: {
        chain: options.chain,
        to: options.contract,
        data: '0x12345678',
        value: '0',
      },
    })
  })
  await options.browser.route(/\/api\/v2\/drops\/[^/]+$/, async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        collection_slug: options.slug,
        collection_name: 'Mock Drop',
        chain: options.chain,
        contract_address: options.contract,
        drop_type: 'seadrop_v1_erc721',
        is_minting: options.active,
        max_supply: '100',
        total_supply: '0',
        active_stage: options.active ? stageJson : null,
        stages: [stageJson],
      },
    })
  })
  return { mintCalls }
}

const SEADROP_SELECTORS = {
  getPublicDrop: encodeFunctionData({
    abi: SEADROP_PUBLIC_ABI,
    functionName: 'getPublicDrop',
    args: [CONTRACT],
  }).slice(0, 10),
  getAllowedFeeRecipients: encodeFunctionData({
    abi: SEADROP_PUBLIC_ABI,
    functionName: 'getAllowedFeeRecipients',
    args: [CONTRACT],
  }).slice(0, 10),
  getMintStats: encodeFunctionData({
    abi: SEADROP_PUBLIC_ABI,
    functionName: 'getMintStats',
    args: [CONTRACT, CONTRACT],
  }).slice(0, 10),
}

/** The three SeaDrop v1 reads a local public mint build makes. */
function seaDropEthCalls(options: {
  mintPriceWei: string
  startMs: number
  endMs: number
}): EthCallAnswer[] {
  return [
    {
      selector: SEADROP_SELECTORS.getPublicDrop,
      result: encodeFunctionResult({
        abi: SEADROP_PUBLIC_ABI,
        functionName: 'getPublicDrop',
        result: {
          mintPrice: BigInt(options.mintPriceWei),
          startTime: Math.floor(options.startMs / 1000),
          endTime: Math.floor(options.endMs / 1000),
          maxTotalMintableByWallet: 2n,
          feeBps: 0n,
          restrictFeeRecipients: false,
        },
      }),
    },
    {
      selector: SEADROP_SELECTORS.getAllowedFeeRecipients,
      result: encodeFunctionResult({
        abi: SEADROP_PUBLIC_ABI,
        functionName: 'getAllowedFeeRecipients',
        result: [FEE_RECIPIENT],
      }),
    },
    {
      selector: SEADROP_SELECTORS.getMintStats,
      result: encodeFunctionResult({
        abi: SEADROP_PUBLIC_ABI,
        functionName: 'getMintStats',
        result: [0n, 0n, 100n],
      }),
    },
  ]
}

async function openMintPage(options: {
  app: WebApp
  browser: Browser
  folder: FolderRow
  wallets: WalletRow[]
  chain: string
  connections: Record<string, unknown>[]
}): Promise<void> {
  await pinWalletChain(options.browser, options.chain)
  await options.app.open('/mint/tasks')
  await seedVelox(options.browser, {
    folders: [options.folder],
    wallets: options.wallets,
    connections: options.connections,
  })
  await options.app.open('/mint/tasks')
}

/** Switches the task to FCFS mode, opens its settings and pins the fee fields. */
async function openFcfsSettings(
  screen: Screen,
  options?: { privateRpcUrl?: string }
): Promise<void> {
  await screen.getByRole('button', { name: 'FCFS', exact: true }).click()
  await screen.getByRole('button', { name: 'FCFS Settings', exact: true }).click()
  await screen.getByLabel('Max Fee (Gwei)').fill('1')
  await screen.getByLabel('Priority Fee (Gwei)').fill('0.1')
  if (options?.privateRpcUrl !== undefined) {
    await screen.getByLabel('Route').click()
    await screen.getByRole('option', { name: 'Private' }).click()
    await screen.getByLabel('Private RPC URL').fill(options.privateRpcUrl)
  }
}

async function traceEvents(browser: Browser): Promise<TraceEvent[]> {
  return browser.evaluate<TraceEvent[]>(
    () => window.__veloxMintTrace?.snapshot() ?? []
  )
}

async function countTrace(browser: Browser, kind: string): Promise<number> {
  const events = await traceEvents(browser)
  return events.filter((event) => event.kind === kind).length
}

function alignedNow(): number {
  return Math.floor(Date.now() / 1000) * 1000
}

test('switching to FCFS shows the active chain ordering policy', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('FCFS Policy')
  const wallet = oneWallet(folder)
  await openMintPage({
    app,
    browser,
    folder,
    wallets: [wallet],
    chain: 'robinhood',
    connections: [
      testRpc('robinhood', MINT_TEST_RPC_URL),
      openseaConnection('deterministic-key'),
    ],
  })

  await screen.getByRole('button', { name: 'FCFS', exact: true }).click()
  await expect(
    screen.getByText(
      'FCFS arrival: extra fee does not reorder; direct sequencer send.'
    )
  ).toBeVisible()
})

test('an armed FCFS public SeaDrop fires locally without a mint API call', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('FCFS Local SeaDrop')
  const wallet = oneWallet(folder)
  const base = alignedNow()
  let chainNow = base
  const startMs = base + 2_000
  const endMs = base + 3_600_000
  const slug = 'fcfs-local-drop'

  const drop = await mockOpenSeaDrop({
    browser,
    slug,
    chain: 'robinhood',
    contract: CONTRACT,
    stage: {
      uuid: 'public-stage',
      label: 'Public',
      stageType: 'public',
      priceWei: PRICE_WEI,
      maxPerWallet: '1',
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
    },
    active: false,
  })
  const rpc = await mockFcfsRpc({
    browser,
    blockTime: () => chainNow,
    ethCalls: seaDropEthCalls({
      mintPriceWei: PRICE_WEI,
      startMs,
      endMs,
    }),
  })
  await rpc.attach(RPC_ROUTE, 'robinhood')

  await openMintPage({
    app,
    browser,
    folder,
    wallets: [wallet],
    chain: 'robinhood',
    connections: [
      testRpc('robinhood', MINT_TEST_RPC_URL),
      openseaConnection('deterministic-key'),
    ],
  })
  await checkCollection(
    browser,
    screen,
    folder,
    `https://opensea.io/collection/${slug}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Scheduled', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Public' }).click()
  await openFcfsSettings(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(screen.getByText('Mint opens in')).toBeVisible({
    timeout: 10_000,
  })

  // The local build and pre-sign finished before the chain clock reaches the open.
  await expect
    .poll(() => countTrace(browser, 'sign-end'), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(1)
  chainNow = startMs
  await expect.poll(() => rpc.sends.length, { timeout: 60_000 }).toBe(1)
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 30_000,
  })

  const send = rpc.sends[0]
  if (send === undefined) throw new Error('the armed FCFS run sent nothing')
  expect({
    mintCalls: drop.mintCalls.length,
    to: send.to,
    selector: send.data.slice(0, 10),
    data: send.data,
    value: send.value,
  }).toEqual({
    mintCalls: 0,
    to: SEADROP_V1_ADDRESS.toLowerCase(),
    selector: SEADROP_MINT_PUBLIC_SELECTOR,
    data: encodeSeaDropPublicMint({
      nftContract: CONTRACT,
      feeRecipient: FEE_RECIPIENT,
      quantity: 1,
    }).toLowerCase(),
    value: PRICE_WEI,
  })
})

test('FCFS broadcasts every wallet in one parallel burst', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('FCFS Burst')
  const wallets = mintWallets(4, folder.id)
  const slug = 'fcfs-burst-drop'

  await mockScatterNetwork({
    browser,
    slug,
    chainId: 4663,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    mint: {},
  })
  const rpc = await mockFcfsRpc({
    browser,
    blockTime: () => Date.now(),
    sendDelayMs: 250,
  })
  await rpc.attach(RPC_ROUTE, 'robinhood')

  await openMintPage({
    app,
    browser,
    folder,
    wallets,
    chain: 'robinhood',
    connections: [testRpc('robinhood', MINT_TEST_RPC_URL)],
  })
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${slug}`
  )
  await expect(screen.getByText('Eligible', { exact: true })).toHaveCount(4, {
    timeout: 60_000,
  })

  await openFcfsSettings(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(screen.getByText('Confirmed', { exact: true })).toHaveCount(4, {
    timeout: 60_000,
  })

  expect({
    sends: rpc.sends.length,
    distinctHashes: new Set(rpc.sends.map((send) => send.txHash)).size,
    peakInFlightSends: rpc.peakInFlightSends(),
  }).toEqual({ sends: 4, distinctHashes: 4, peakInFlightSends: 4 })
})

test('an armed FCFS task on Robinhood sends nothing before the chain reaches the open', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('FCFS Early Send')
  const wallet = oneWallet(folder)
  const base = alignedNow()
  let chainNow = base
  const startMs = base + 2_000
  const endMs = base + 3_600_000
  const slug = 'fcfs-early-drop'

  await mockOpenSeaDrop({
    browser,
    slug,
    chain: 'robinhood',
    contract: CONTRACT,
    stage: {
      uuid: 'allowlist-stage',
      label: 'Allowlist',
      stageType: 'allowlist',
      maxPerWallet: '1',
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
    },
    active: false,
  })
  const rpc = await mockFcfsRpc({
    browser,
    blockTime: () => chainNow,
  })
  await rpc.attach(RPC_ROUTE, 'robinhood')

  await openMintPage({
    app,
    browser,
    folder,
    wallets: [wallet],
    chain: 'robinhood',
    connections: [
      testRpc('robinhood', MINT_TEST_RPC_URL),
      openseaConnection('deterministic-key'),
    ],
  })
  await checkCollection(
    browser,
    screen,
    folder,
    `https://opensea.io/collection/${slug}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Scheduled', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Allowlist' }).click()
  await openFcfsSettings(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(screen.getByText('Mint opens in')).toBeVisible({
    timeout: 10_000,
  })

  // The arm loop polled the chain several times with the clock still before the
  // stage start, so the fire decision was made more than once.
  await expect
    .poll(() => countTrace(browser, 'poll'), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(5)
  expect(
    rpc.sends.length,
    'no broadcast before chain time reaches the open'
  ).toBe(0)

  chainNow = startMs
  await expect.poll(() => rpc.sends.length, { timeout: 60_000 }).toBe(1)
  expect({
    totalSends: rpc.sends.length,
    earliestChainNow: rpc.sends[0]?.chainNow,
  }).toEqual({ totalSends: 1, earliestChainNow: startMs })
})

test('a pending FCFS mint is replaced at the same nonce with both fee fields bumped', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('FCFS Replacement')
  const wallet = oneWallet(folder)
  const now = alignedNow()
  const slug = 'fcfs-replace-drop'

  await mockOpenSeaDrop({
    browser,
    slug,
    chain: 'robinhood',
    contract: CONTRACT,
    stage: {
      uuid: 'live-allowlist',
      label: 'Allowlist',
      stageType: 'allowlist',
      maxPerWallet: '1',
      startTime: new Date(now - 60_000).toISOString(),
      endTime: new Date(now + 3_600_000).toISOString(),
    },
    active: true,
  })
  const rpc = await mockFcfsRpc({
    browser,
    blockTime: () => now,
    pendingReceipt: (hash, sends) =>
      sends.length > 0 && hash === sends[0]?.txHash,
  })
  await rpc.attach(RPC_ROUTE, 'robinhood')

  await openMintPage({
    app,
    browser,
    folder,
    wallets: [wallet],
    chain: 'robinhood',
    connections: [
      testRpc('robinhood', MINT_TEST_RPC_URL),
      openseaConnection('deterministic-key'),
    ],
  })
  await checkCollection(
    browser,
    screen,
    folder,
    `https://opensea.io/collection/${slug}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await openFcfsSettings(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  const [original, replacement] = rpc.sends
  if (original === undefined || replacement === undefined) {
    throw new Error('the run did not send the original and the replacement')
  }
  const href = await row
    .getByRole('link', { name: /Tx Hash/ })
    .getAttribute('href')
  expect({
    sends: rpc.sends.length,
    originalNonce: original.nonce,
    nonce: replacement.nonce,
    originalMaxFeePerGas: original.maxFeePerGas,
    maxFeePerGas: replacement.maxFeePerGas,
    originalMaxPriorityFeePerGas: original.maxPriorityFeePerGas,
    maxPriorityFeePerGas: replacement.maxPriorityFeePerGas,
    rowHash: (href ?? '').split('/').at(-1)?.toLowerCase(),
  }).toEqual({
    sends: 2,
    originalNonce: 0,
    nonce: 0,
    originalMaxFeePerGas: '1000000000',
    maxFeePerGas: '1150000000',
    originalMaxPriorityFeePerGas: '100000000',
    maxPriorityFeePerGas: '115000000',
    rowHash: replacement.txHash,
  })
})

test('an Ethereum FCFS private route broadcasts only to the private RPC', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('FCFS Private Route')
  const wallet = oneWallet(folder)
  const now = alignedNow()
  const slug = 'fcfs-private-drop'

  await mockOpenSeaDrop({
    browser,
    slug,
    chain: 'ethereum',
    contract: CONTRACT,
    stage: {
      uuid: 'eth-allowlist',
      label: 'Allowlist',
      stageType: 'allowlist',
      maxPerWallet: '1',
      startTime: new Date(now - 60_000).toISOString(),
      endTime: new Date(now + 3_600_000).toISOString(),
    },
    active: true,
  })
  const rpc = await mockFcfsRpc({
    browser,
    chainId: 1,
    blockTime: () => now,
  })
  await rpc.attach(PUBLIC_ETH_ROUTE, 'public')
  await rpc.attach(PRIVATE_ETH_ROUTE, 'private')

  await openMintPage({
    app,
    browser,
    folder,
    wallets: [wallet],
    chain: 'ethereum',
    connections: [
      testRpc('ethereum', PUBLIC_ETH_RPC),
      openseaConnection('deterministic-key'),
    ],
  })
  await checkCollection(
    browser,
    screen,
    folder,
    `https://opensea.io/collection/${slug}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await openFcfsSettings(screen, { privateRpcUrl: PRIVATE_ETH_RPC })
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  expect({
    privateSends: rpc.count('eth_sendRawTransaction', 'private'),
    publicSends: rpc.count('eth_sendRawTransaction', 'public'),
    sendLabel: rpc.sends[0]?.label,
    chainId: rpc.sends[0]?.chainId,
  }).toEqual({
    privateSends: 1,
    publicSends: 0,
    sendLabel: 'private',
    chainId: 1,
  })
})

test('an armed FCFS token list approves before the open and sends only the mint at the open', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('FCFS Pre Approval')
  const wallet = oneWallet(folder)
  const base = alignedNow()
  let chainNow = base
  const startMs = base + 7_000
  const endMs = base + 3_600_000
  const slug = 'fcfs-token-drop'

  await mockScatterNetwork({
    browser,
    slug,
    chainId: 4663,
    lists: [
      {
        id: 'token-list',
        name: 'Token List',
        price: UNIT_AMOUNT,
        currencySymbol: 'TKN',
        currencyAddress: TOKEN,
        decimals: 0,
        walletLimit: 1,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(endMs).toISOString(),
      },
    ],
    mint: {
      erc20s: [{ address: TOKEN, amount: UNIT_AMOUNT }],
      listPayments: LIST_PAYMENTS,
    },
  })
  const rpc = await mockFcfsRpc({
    browser,
    blockTime: () => chainNow,
    tokenBalances: [
      { token: TOKEN, owner: wallet.address, balance: '10000' },
    ],
    tokenAllowances: [
      {
        token: TOKEN,
        owner: wallet.address,
        spender: SCATTER_CONTRACT,
        allowance: '0',
      },
    ],
  })
  await rpc.attach(RPC_ROUTE, 'robinhood')

  await openMintPage({
    app,
    browser,
    folder,
    wallets: [wallet],
    chain: 'robinhood',
    connections: [testRpc('robinhood', MINT_TEST_RPC_URL)],
  })
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${slug}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Scheduled', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Token List' }).click()
  await openFcfsSettings(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(screen.getByText('Mint opens in')).toBeVisible({
    timeout: 10_000,
  })

  // The pre-open approval is sent while the chain clock is still before the open.
  await expect.poll(() => rpc.sends.length, { timeout: 30_000 }).toBe(1)
  chainNow = startMs
  await expect.poll(() => rpc.sends.length, { timeout: 60_000 }).toBe(2)
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 30_000,
  })

  const [approvalSend, mintSend] = rpc.sends
  if (approvalSend === undefined || mintSend === undefined) {
    throw new Error('the armed FCFS run did not send the approval and mint')
  }
  const approval = decodeFunctionData({
    abi: ERC20_APPROVE_ABI,
    data: approvalSend.data as `0x${string}`,
  })
  expect({
    sends: rpc.sends.length,
    approval: {
      to: approvalSend.to,
      beforeOpen: approvalSend.chainNow < startMs,
      spender: String(approval.args[0] ?? '').toLowerCase(),
      amount: String(approval.args[1] ?? ''),
    },
    mint: {
      to: mintSend.to,
      data: mintSend.data,
      atOpen: mintSend.chainNow >= startMs,
    },
    nonces: [approvalSend.nonce, mintSend.nonce],
  }).toEqual({
    sends: 2,
    approval: {
      to: TOKEN.toLowerCase(),
      beforeOpen: true,
      spender: SCATTER_CONTRACT.toLowerCase(),
      amount: UNIT_AMOUNT,
    },
    mint: {
      to: SCATTER_CONTRACT.toLowerCase(),
      data: MINT_DATA,
      atOpen: true,
    },
    nonces: [0, 1],
  })
})
