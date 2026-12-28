import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { JsonValue } from 'e2e'
import {
  decodeFunctionData,
  encodeAbiParameters,
  getAddress,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  toFunctionSelector,
} from 'viem'
import type { TransactionSerialized } from 'viem'
import type { Browser } from '@e2e-dev/web'
import type { FolderRow, WalletRow } from '../support/seed'
import {
  mintWallets,
  openseaConnection,
  robinhoodRpc,
  walletFolder,
} from '../support/data'
import { collectionFixture } from '../support/fixtures/collection'
import { holdButton } from '../support/hold'
import { holdingsFixture, holdingsSpread } from '../support/fixtures/holdings'
import {
  guardOpenSeaHost,
  mockCollection,
  mockHoldings,
} from '../support/opensea'
import { mockRpc, word } from '../support/rpc'
import { scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'

const RPC_URL = 'http://127.0.0.1:8545'
const RPC_URL_PATTERN = /^http:\/\/127\.0\.0\.1:8545\/?$/
const DESTINATION = '0x0000000000000000000000000000000000000001'
const REPLACEMENT_HASH = `0x${'22'.repeat(32)}`
const CHAIN_ID = 4663
const SUPPORTS_INTERFACE = toFunctionSelector('supportsInterface(bytes4)')
const OWNER_OF = toFunctionSelector('ownerOf(uint256)')
const BALANCE_OF = toFunctionSelector('balanceOf(address,uint256)')
const ERC721_TRANSFER_ABI = [
  {
    type: 'function',
    name: 'safeTransferFrom',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'tokenId', type: 'uint256' },
    ],
    outputs: [],
  },
] as const
const ERC1155_TRANSFER_ABI = [
  {
    type: 'function',
    name: 'safeTransferFrom',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'from', type: 'address' },
      { name: 'to', type: 'address' },
      { name: 'id', type: 'uint256' },
      { name: 'value', type: 'uint256' },
      { name: 'data', type: 'bytes' },
    ],
    outputs: [],
  },
] as const

async function seedTransfer(
  app: { open(path: string): Promise<void> },
  browser: Browser,
  folder: FolderRow,
  wallet: WalletRow
) {
  await app.open('/transfer')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/transfer')
}

test('an ERC-1155 transfer carries the chosen unit count', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Transfer Units')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  const contract = '0x00000000000000000000000000000000000000bb'
  await mockCollection(browser, {
    slug: 'mock-transfer-units',
    body: collectionFixture({
      slug: 'mock-transfer-units',
      name: 'Mock Transfer Units',
      contract,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([
      {
        contract,
        identifier: '1',
        quantity: 5,
      },
    ]),
  })
  // No ERC-165 answer and no ownerOf answer: the probe falls through to
  // balanceOf, which is the ERC-1155 path.
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    allowWrites: true,
    ethCall: {
      [SUPPORTS_INTERFACE]: '0x',
      [OWNER_OF]: '0x',
      [BALANCE_OF]: word(5),
    },
  })

  await seedTransfer(app, browser, folder, wallet)
  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
    collection: 'mock-transfer-units',
    folder: folder.name,
  })

  const token = screen.getByRole('checkbox', { name: 'Select token #1' })
  await expect(token).toBeEnabled()
  await token.check()
  await screen
    .getByLabel('Units to transfer for token #1')
    .fill('3')

  await screen.getByLabel('Or paste an address').fill(DESTINATION)
  await screen.getByLabel('Or paste an address').press('Tab')

  const button = screen.getByRole('button', { name: 'Hold to transfer 3 units' })
  await expect(button).toBeEnabled()
  await holdButton(browser, button)

  await expect
    .poll(() => rpc.count('eth_sendRawTransaction'))
    .toBe(1)
  const broadcast = rpc.calls.find(
    (call) => call.method === 'eth_sendRawTransaction'
  )
  const raw = String(broadcast?.params[0]) as TransactionSerialized
  const transaction = parseTransaction(raw)
  const decoded = decodeFunctionData({
    abi: ERC1155_TRANSFER_ABI,
    data: transaction.data ?? '0x',
  })
  const signer = await recoverTransactionAddress({
    serializedTransaction: raw,
  })

  expect(transaction.chainId).toBe(CHAIN_ID)
  expect(getAddress(transaction.to ?? '')).toBe(getAddress(contract))
  expect(getAddress(String(decoded.args[0]))).toBe(getAddress(wallet.address))
  expect(getAddress(signer)).toBe(getAddress(wallet.address))
  expect(getAddress(String(decoded.args[1]))).toBe(getAddress(DESTINATION))
  expect(decoded.args[2]).toBe(1n)
  expect(decoded.args[3]).toBe(3n)

  await expect(
    screen.getByRole('row').filter({ hasText: '3 units' })
  ).toBeVisible()
})

test('an unknown chain reports the chain, not an unreadable token', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Transfer Unknown Chain')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'mock-transfer-unknown',
    body: collectionFixture({
      slug: 'mock-transfer-unknown',
      name: 'Mock Unknown Chain',
      chain: 'mystery',
      contract: '0x00000000000000000000000000000000000000cc',
    }),
  })
  await mockHoldings(browser, {
    chain: 'mystery',
    address: wallet.address,
    body: holdingsSpread('0x00000000000000000000000000000000000000cc', 1),
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [SUPPORTS_INTERFACE]: word(1) },
  })

  await seedTransfer(app, browser, folder, wallet)
  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
    collection: 'mock-transfer-unknown',
    folder: folder.name,
  })

  await expect(
    screen.getByText('Chain not supported: mystery')
  ).toBeVisible()
  await expect(
    screen.getByText('Could not check this token')
  ).toHaveCount(0)
  expect(rpc.count('eth_call')).toBe(0)
})

test('an ENS destination shows the name and the resolved address', async ({
  app,
  browser,
  screen,
}) => {
  await guardOpenSeaHost(browser)
  const ensAddress = getAddress('0x1234567890123456789012345678901234567890')
  const resolved = encodeAbiParameters(
    [{ type: 'bytes' }, { type: 'address' }],
    [
      encodeAbiParameters([{ type: 'address' }], [ensAddress]),
      getAddress('0x0000000000000000000000000000000000000002'),
    ]
  )
  await mockRpc(browser, {
    url: /^https:\/\/ethereum-rpc\.publicnode\.com\/?$/,
    chainId: '0x1',
    ethCall: {
      [toFunctionSelector('resolveWithGateways(bytes,bytes,string[])')]:
        resolved,
    },
  })

  await app.open('/transfer')

  await screen.getByLabel('Or paste an address').fill('alice.eth')
  await expect(
    screen.getByText('Sends to alice.eth (0x1234…7890)')
  ).toBeVisible()
})

test('a repeating holdings cursor stops the scan and warns', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Transfer Repeating Cursor')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  const contract = '0x00000000000000000000000000000000000000dd'
  await mockCollection(browser, {
    slug: 'mock-transfer-repeat',
    body: collectionFixture({
      slug: 'mock-transfer-repeat',
      name: 'Mock Repeat',
      contract,
    }),
  })
  const holdings = await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract, identifier: '1' }], {
      next: 'same-cursor',
    }),
  })
  await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [SUPPORTS_INTERFACE]: word(1) },
  })

  await seedTransfer(app, browser, folder, wallet)
  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
    collection: 'mock-transfer-repeat',
    folder: folder.name,
  })

  await expect(
    screen.getByText('Scan stopped early; some tokens may be missing.')
  ).toBeVisible()
  expect(holdings.count).toBe(2)
  expect(holdings.urls).toHaveLength(2)
  expect(new URL(holdings.urls[0] ?? '').searchParams.get('next')).toBeNull()
  expect(new URL(holdings.urls[1] ?? '').searchParams.get('next')).toBe(
    'same-cursor'
  )
})

test('a rescan keeps a spent token blocked', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Transfer Rescan')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  const contract = '0x00000000000000000000000000000000000000ee'
  await mockCollection(browser, {
    slug: 'mock-transfer-rescan',
    body: collectionFixture({
      slug: 'mock-transfer-rescan',
      name: 'Mock Rescan',
      contract,
    }),
  })
  const holdings = await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract, identifier: '1' }]),
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    allowWrites: true,
    ethCall: { [SUPPORTS_INTERFACE]: word(1) },
  })

  await seedTransfer(app, browser, folder, wallet)
  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
    collection: 'mock-transfer-rescan',
    folder: folder.name,
  })

  const token = screen.getByRole('checkbox', { name: 'Select token #1' })
  await expect(token).toBeEnabled()
  await token.check()
  await screen.getByLabel('Or paste an address').fill(DESTINATION)
  await screen.getByLabel('Or paste an address').press('Tab')
  await holdButton(
    browser,
    screen.getByRole('button', { name: 'Hold to transfer 1 NFT' })
  )

  await expect.poll(() => rpc.count('eth_sendRawTransaction')).toBe(1)

  const broadcast = rpc.calls.find(
    (call) => call.method === 'eth_sendRawTransaction'
  )
  const raw = String(broadcast?.params[0]) as TransactionSerialized
  const transaction = parseTransaction(raw)
  const decoded = decodeFunctionData({
    abi: ERC721_TRANSFER_ABI,
    data: transaction.data ?? '0x',
  })
  const signer = await recoverTransactionAddress({
    serializedTransaction: raw,
  })

  expect(decoded.functionName).toBe('safeTransferFrom')
  expect(decoded.args).toHaveLength(3)
  expect(transaction.chainId).toBe(CHAIN_ID)
  expect(getAddress(transaction.to ?? '')).toBe(getAddress(contract))
  expect(getAddress(String(decoded.args[0]))).toBe(getAddress(wallet.address))
  expect(getAddress(signer)).toBe(getAddress(wallet.address))
  expect(getAddress(String(decoded.args[1]))).toBe(getAddress(DESTINATION))
  expect(decoded.args[2]).toBe(1n)

  await expect(
    screen.getByRole('checkbox', { name: 'Select token #1' })
  ).toBeDisabled()

  await screen.getByRole('button', { name: 'Check' }).click()
  await expect.poll(() => holdings.count).toBe(2)

  const sent = screen.getByText('Sent', { exact: true })
  await expect(sent).toBeVisible()
  await expect(sent).toHaveAttribute(
    'title',
    'This token has already been transferred'
  )
  await expect(
    screen.getByRole('checkbox', { name: 'Select token #1' })
  ).toBeDisabled()
})

test('a replaced transaction is linked by its replacement hash', async ({
  app,
  browser,
  screen,
}) => {
  await guardOpenSeaHost(browser)

  const folder = walletFolder('Transfer Replaced')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  const contract = '0x00000000000000000000000000000000000000ff'
  const replacementTarget = '0x00000000000000000000000000000000000000fe'
  await mockCollection(browser, {
    slug: 'mock-transfer-replaced',
    body: collectionFixture({
      slug: 'mock-transfer-replaced',
      name: 'Mock Replaced',
      contract,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract, identifier: '1' }]),
  })
  await mockRpc(browser, {
    url: RPC_URL_PATTERN,
    allowWrites: true,
    ethCall: { [SUPPORTS_INTERFACE]: word(1) },
  })

  let originalHash: string | null = null
  let sends = 0
  const replacementTransaction = {
    hash: REPLACEMENT_HASH,
    from: wallet.address,
    to: replacementTarget,
    input: '0x',
    value: '0x0',
    nonce: '0x0',
    type: '0x2',
    chainId: '0x1237',
    gas: '0x30d40',
    maxFeePerGas: '0x3b9aca00',
    maxPriorityFeePerGas: '0x3b9aca00',
    blockHash: null,
    blockNumber: null,
    transactionIndex: null,
    v: '0x0',
    r: `0x${'00'.repeat(32)}`,
    s: `0x${'00'.repeat(32)}`,
  }
  const replacementReceipt = {
    transactionHash: REPLACEMENT_HASH,
    transactionIndex: '0x0',
    blockHash: `0x${'00'.repeat(32)}`,
    blockNumber: '0x2',
    from: wallet.address,
    to: replacementTarget,
    cumulativeGasUsed: '0x5208',
    gasUsed: '0x5208',
    contractAddress: null,
    logs: [],
    logsBloom: `0x${'00'.repeat(256)}`,
    status: '0x1',
    type: '0x2',
    effectiveGasPrice: '0x1',
  }

  await browser.route(RPC_URL_PATTERN, async (route) => {
    const body = JSON.parse(route.request.postData ?? '{}') as {
      id?: JsonValue
      method?: string
      params?: JsonValue[]
    }
    const answer = (result: JsonValue) =>
      route.fulfill({
        status: 200,
        json: { jsonrpc: '2.0', id: body.id ?? null, result },
      })
    const requested =
      typeof body.params?.[0] === 'string'
        ? body.params[0].toLowerCase()
        : null

    if (body.method === 'eth_sendRawTransaction') {
      sends += 1
      const raw = body.params?.[0]
      if (typeof raw === 'string') {
        originalHash = keccak256(raw as `0x${string}`).toLowerCase()
      }
      await answer(originalHash ?? REPLACEMENT_HASH)
      return
    }
    if (
      body.method === 'eth_getTransactionBySenderAndNonce' ||
      (body.method === 'eth_getTransactionReceipt' &&
        requested === REPLACEMENT_HASH)
    ) {
      await answer(
        body.method === 'eth_getTransactionBySenderAndNonce'
          ? replacementTransaction
          : replacementReceipt
      )
      return
    }
    if (
      (body.method === 'eth_getTransactionReceipt' ||
        body.method === 'eth_getTransactionByHash') &&
      originalHash !== null &&
      requested === originalHash
    ) {
      await answer(null)
      return
    }
    await route.fallback()
  })

  await seedTransfer(app, browser, folder, wallet)
  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
    collection: 'mock-transfer-replaced',
    folder: folder.name,
  })

  const token = screen.getByRole('checkbox', { name: 'Select token #1' })
  await expect(token).toBeEnabled()
  await token.check()
  await screen.getByLabel('Or paste an address').fill(DESTINATION)
  await screen.getByLabel('Or paste an address').press('Tab')
  await holdButton(
    browser,
    screen.getByRole('button', { name: 'Hold to transfer 1 NFT' })
  )

  await expect.poll(() => sends).toBe(1)
  const row = screen.getByRole('row').filter({ hasText: 'Unconfirmed' })
  await expect(row).toBeVisible({ timeout: 60_000 })
  await expect(row).toContainText('Replaced by')
  expect(originalHash).not.toBeNull()

  const link = screen.getByRole('link', { name: /Tx Hash/ })
  await expect(link).toHaveAttribute('href', new RegExp(REPLACEMENT_HASH))
  const href = await link.getAttribute('href')
  expect(href).not.toContain(originalHash ?? 'never-sent')
})
