import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import {
  decodeFunctionData,
  encodeAbiParameters,
  parseTransaction,
  parseUnits,
  recoverTypedDataAddress,
  toFunctionSelector,
} from 'viem'
import type { TransactionSerialized } from 'viem'
import { TOKEN_APPROVAL_ABI } from '@/lib/offers/approval'
import {
  CONDUIT_CONTROLLER_ABI,
  SEAPORT_INFORMATION_ABI,
} from '@/lib/opensea/seaport-abi'
import {
  parseOrderComponents,
  typedDataForLeaf,
} from '@/lib/opensea/seaport'
import {
  mintWallets,
  openseaConnection,
  robinhoodRpc,
  walletFolder,
} from '../support/data'
import { collectionFixture } from '../support/fixtures/collection'
import { holdingsFixture } from '../support/fixtures/holdings'
import { listingActionFixture } from '../support/fixtures/listing-actions'
import {
  guardOpenSeaHost,
  mockCollection,
  mockHoldings,
} from '../support/opensea'
import { mockRpc } from '../support/rpc'
import { scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'

const SLUG = 'bulk-listing-order'
const CONTRACT = '0x00000000000000000000000000000000000000bb'
const CHAIN = 'robinhood'
const ORDER_HASH = `0x${'ab'.repeat(32)}`
const SEAPORT = '0x0000000000000068F116a894984e2DB1123eB395'
const FEE_RECIPIENT = '0x00000000000000000000000000000000000000f1'
const FEE_WEI = '1000000000000000'
const PRICE = '0.01'
const RPC_URL = 'http://127.0.0.1:8545'
const CHAIN_ID = 4663
const ZERO_ADDRESS = `0x${'00'.repeat(20)}`
const ZERO_BYTES32 = `0x${'00'.repeat(32)}`
const CONDUIT_CONTROLLER = '0x00000000000000000000000000000000000000c1'
const CONDUIT_ADDRESS = '0x00000000000000000000000000000000000000c2'
const CONDUIT_KEY = `0x${'42'.repeat(32)}`
const DOMAIN_SEPARATOR = `0x${'11'.repeat(32)}` as const
const SEAPORT_INFORMATION_SELECTOR = toFunctionSelector(
  SEAPORT_INFORMATION_ABI[0]
)
const GET_CONDUIT_SELECTOR = toFunctionSelector(CONDUIT_CONTROLLER_ABI[0])

type SubmittedOrder = {
  parameters: Record<string, unknown> & {
    consideration?: unknown[]
    totalOriginalConsiderationItems?: unknown
  }
  protocol_address: string
  signature: string
}

type ListingActionRequest = {
  address: string
  items: {
    contract: string
    token_id: string
    quantity: number
    end_time: string
    price: { amount: string }
  }[]
}

function broadcastTransaction(rpc: Awaited<ReturnType<typeof mockRpc>>) {
  const broadcast = rpc.calls.find(
    (call) => call.method === 'eth_sendRawTransaction'
  )
  if (broadcast === undefined) throw new Error('no raw transaction sent')
  return parseTransaction(
    String(broadcast.params[0]) as TransactionSerialized
  )
}

async function expectSeaportOrderSignature(input: {
  submitted: SubmittedOrder
  walletAddress: string
  parameters: ReturnType<typeof parseOrderComponents>
}) {
  const recovered = await recoverTypedDataAddress({
    ...typedDataForLeaf(input.parameters, {
      name: 'Seaport',
      version: '1.6',
      chainId: CHAIN_ID,
      verifyingContract: SEAPORT,
    }),
    signature: input.submitted.signature as `0x${string}`,
  })
  expect(recovered.toLowerCase()).toBe(input.walletAddress.toLowerCase())
}

test('a listing approval is signed and the submitted order carries fees', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Listing Order Approval')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)

  const submissions: SubmittedOrder[] = []
  let expectedEndTimeSec = 0
  await browser.route(/\/api\/v2\/listings\/actions$/, async (route) => {
    const posted = JSON.parse(
      route.request.postData ?? '{}'
    ) as ListingActionRequest
    const item = posted.items[0]
    if (item === undefined) throw new Error('listing request had no items')
    expectedEndTimeSec = Math.floor(new Date(item.end_time).getTime() / 1000)
    await route.fulfill({
      status: 200,
      json: listingActionFixture({
        offerer: posted.address,
        contract: item.contract,
        tokenId: item.token_id,
        chainId: CHAIN_ID,
        protocolAddress: SEAPORT,
        startTimeSec: expectedEndTimeSec - 86_400,
        endTimeSec: expectedEndTimeSec,
        amountWei: (
          parseUnits(item.price.amount, 18) * BigInt(item.quantity)
        ).toString(),
        quantity: item.quantity,
        approval: { operator: SEAPORT },
        fees: [{ amountWei: FEE_WEI, recipient: FEE_RECIPIENT }],
      }),
    })
  })
  await browser.route(
    /\/api\/v2\/orders\/[^/]+\/seaport\/listings$/,
    async (route) => {
      submissions.push(
        JSON.parse(route.request.postData ?? '{}') as SubmittedOrder
      )
      await route.fulfill({
        status: 200,
        json: { order_hash: ORDER_HASH },
      })
    }
  )

  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Listing Order Approval',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })
  await mockHoldings(browser, {
    chain: CHAIN,
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: '1' }]),
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    allowWrites: true,
  })

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')
  await scanCollection({
    browser,
    screen,
    feature: 'bulk-sell',
    collection: SLUG,
    folder: folder.name,
  })

  await screen.getByRole('checkbox', { name: 'Select token #1' }).check()
  await screen.getByLabel('Price per item · ETH').fill(PRICE)
  await screen.getByRole('button', { name: 'Create listings' }).click()

  const row = screen.getByRole('row').filter({ hasText: /Mock #1[^0-9]/ })
  await expect(row).toContainText('Listed')
  await expect(screen.getByText('1 of 1 listed')).toBeVisible()

  expect(rpc.count('eth_sendRawTransaction')).toBe(1)
  const tx = broadcastTransaction(rpc)
  expect(tx.to?.toLowerCase()).toBe(CONTRACT.toLowerCase())
  expect(tx.value ?? 0n).toBe(0n)
  const approval = decodeFunctionData({
    abi: TOKEN_APPROVAL_ABI,
    data: (tx.data ?? '0x') as `0x${string}`,
  })
  expect(approval.functionName).toBe('setApprovalForAll')
  const approvalArgs = approval.args as unknown as [string, boolean]
  expect(approvalArgs[0]?.toLowerCase()).toBe(SEAPORT.toLowerCase())
  expect(approvalArgs[1]).toBe(true)

  expect(submissions).toHaveLength(1)
  const submitted = submissions[0]
  if (submitted === undefined) throw new Error('no listing submitted')
  expect(submitted.protocol_address.toLowerCase()).toBe(SEAPORT.toLowerCase())
  const parameters = parseOrderComponents(submitted.parameters)
  const offered = parameters.offer[0]
  if (offered === undefined) throw new Error('listing offered no token')
  expect(offered.itemType).toBe(2)
  expect(offered.token.toLowerCase()).toBe(CONTRACT.toLowerCase())
  expect(offered.identifierOrCriteria).toBe('1')
  expect(offered.startAmount).toBe('1')
  expect(offered.endAmount).toBe('1')
  expect(parameters.offerer.toLowerCase()).toBe(wallet.address.toLowerCase())
  expect(parameters.startTime).toBe(String(expectedEndTimeSec - 86_400))
  expect(parameters.endTime).toBe(String(expectedEndTimeSec))
  expect(parameters.salt).toBe('1')
  expect(parameters.counter).toBe('0')
  expect(parameters.conduitKey.toLowerCase()).toBe(ZERO_BYTES32)

  expect(parameters.consideration).toHaveLength(2)
  const proceeds = parameters.consideration[0]
  const fee = parameters.consideration[1]
  if (proceeds === undefined || fee === undefined) {
    throw new Error('missing consideration items')
  }
  const gross = parseUnits(PRICE, 18)
  expect(proceeds.itemType).toBe(0)
  expect(proceeds.token.toLowerCase()).toBe(ZERO_ADDRESS)
  expect(proceeds.recipient.toLowerCase()).toBe(wallet.address.toLowerCase())
  expect(proceeds.startAmount).toBe((gross - BigInt(FEE_WEI)).toString())
  expect(proceeds.endAmount).toBe((gross - BigInt(FEE_WEI)).toString())
  expect(fee.itemType).toBe(0)
  expect(fee.token.toLowerCase()).toBe(ZERO_ADDRESS)
  expect(fee.recipient.toLowerCase()).toBe(FEE_RECIPIENT.toLowerCase())
  expect(fee.startAmount).toBe(FEE_WEI)
  expect(fee.endAmount).toBe(FEE_WEI)
  expect(submitted.parameters.totalOriginalConsiderationItems).toBe(
    submitted.parameters.consideration?.length
  )

  await expectSeaportOrderSignature({
    submitted,
    walletAddress: wallet.address,
    parameters,
  })
})

test('a non-zero listing conduit is resolved on chain and approved', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Listing Order Conduit')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)

  const submissions: SubmittedOrder[] = []
  let expectedEndTimeSec = 0
  await browser.route(/\/api\/v2\/listings\/actions$/, async (route) => {
    const posted = JSON.parse(
      route.request.postData ?? '{}'
    ) as ListingActionRequest
    const item = posted.items[0]
    if (item === undefined) throw new Error('listing request had no items')
    expectedEndTimeSec = Math.floor(new Date(item.end_time).getTime() / 1000)
    await route.fulfill({
      status: 200,
      json: listingActionFixture({
        offerer: posted.address,
        contract: item.contract,
        tokenId: item.token_id,
        chainId: CHAIN_ID,
        protocolAddress: SEAPORT,
        startTimeSec: expectedEndTimeSec - 86_400,
        endTimeSec: expectedEndTimeSec,
        amountWei: (
          parseUnits(item.price.amount, 18) * BigInt(item.quantity)
        ).toString(),
        quantity: item.quantity,
        conduitKey: CONDUIT_KEY,
        approval: { operator: CONDUIT_ADDRESS },
        fees: [{ amountWei: FEE_WEI, recipient: FEE_RECIPIENT }],
      }),
    })
  })
  await browser.route(
    /\/api\/v2\/orders\/[^/]+\/seaport\/listings$/,
    async (route) => {
      submissions.push(
        JSON.parse(route.request.postData ?? '{}') as SubmittedOrder
      )
      await route.fulfill({
        status: 200,
        json: { order_hash: ORDER_HASH },
      })
    }
  )

  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Listing Order Conduit',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })
  await mockHoldings(browser, {
    chain: CHAIN,
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: '1' }]),
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: {
      [SEAPORT_INFORMATION_SELECTOR]: encodeAbiParameters(
        [{ type: 'string' }, { type: 'bytes32' }, { type: 'address' }],
        ['1.6', DOMAIN_SEPARATOR, CONDUIT_CONTROLLER]
      ),
      [GET_CONDUIT_SELECTOR]: encodeAbiParameters(
        [{ type: 'address' }, { type: 'bool' }],
        [CONDUIT_ADDRESS, true]
      ),
    },
    allowWrites: true,
  })

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')
  await scanCollection({
    browser,
    screen,
    feature: 'bulk-sell',
    collection: SLUG,
    folder: folder.name,
  })

  await screen.getByRole('checkbox', { name: 'Select token #1' }).check()
  await screen.getByLabel('Price per item · ETH').fill(PRICE)
  await screen.getByRole('button', { name: 'Create listings' }).click()

  const row = screen.getByRole('row').filter({ hasText: /Mock #1[^0-9]/ })
  await expect(row).toContainText('Listed')
  await expect(screen.getByText('1 of 1 listed')).toBeVisible()

  const requests = rpc.calls
    .filter((call) => call.method === 'eth_call')
    .map((call) => {
      const request = call.params[0] as { to?: unknown; data?: unknown }
      return {
        to: String(request.to ?? '').toLowerCase(),
        data: String(request.data ?? '').toLowerCase(),
      }
    })
  const controllerCall = requests.find((request) =>
    request.data.startsWith(SEAPORT_INFORMATION_SELECTOR.toLowerCase())
  )
  expect(controllerCall?.to).toBe(SEAPORT.toLowerCase())
  const getConduitCall = requests.find((request) =>
    request.data.startsWith(GET_CONDUIT_SELECTOR.toLowerCase())
  )
  expect(getConduitCall?.to).toBe(CONDUIT_CONTROLLER.toLowerCase())
  expect(getConduitCall?.data.slice(10)).toBe(
    CONDUIT_KEY.slice(2).toLowerCase()
  )

  expect(rpc.count('eth_sendRawTransaction')).toBe(1)
  const tx = broadcastTransaction(rpc)
  expect(tx.to?.toLowerCase()).toBe(CONTRACT.toLowerCase())
  expect(tx.value ?? 0n).toBe(0n)
  const approval = decodeFunctionData({
    abi: TOKEN_APPROVAL_ABI,
    data: (tx.data ?? '0x') as `0x${string}`,
  })
  expect(approval.functionName).toBe('setApprovalForAll')
  const approvalArgs = approval.args as unknown as [string, boolean]
  expect(approvalArgs[0]?.toLowerCase()).toBe(CONDUIT_ADDRESS.toLowerCase())
  expect(approvalArgs[1]).toBe(true)

  expect(submissions).toHaveLength(1)
  const submitted = submissions[0]
  if (submitted === undefined) throw new Error('no listing submitted')
  expect(submitted.protocol_address.toLowerCase()).toBe(SEAPORT.toLowerCase())
  const parameters = parseOrderComponents(submitted.parameters)
  expect(parameters.conduitKey.toLowerCase()).toBe(CONDUIT_KEY.toLowerCase())
  expect(parameters.endTime).toBe(String(expectedEndTimeSec))
  expect(parameters.consideration).toHaveLength(2)
  await expectSeaportOrderSignature({
    submitted,
    walletAddress: wallet.address,
    parameters,
  })
})
