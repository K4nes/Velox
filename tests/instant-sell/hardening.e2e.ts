import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { JsonValue } from 'e2e'
import {
  decodeFunctionData,
  encodeAbiParameters,
  parseUnits,
  toFunctionSelector,
} from 'viem'
import { TOKEN_APPROVAL_ABI } from '@/lib/offers/approval'
import {
  CONDUIT_CONTROLLER_ABI,
  SEAPORT_INFORMATION_ABI,
} from '@/lib/opensea/seaport-abi'
import {
  mintWallets,
  openseaConnection,
  robinhoodRpc,
  walletFolder,
} from '../support/data'
import { collectionFixture } from '../support/fixtures/collection'
import { holdingsFixture } from '../support/fixtures/holdings'
import {
  collectionOfferFixture,
  offerFulfillmentFixture,
  offerMatchFulfillmentFixture,
} from '../support/fixtures/offers'
import type { CollectionOfferFixture } from '../support/fixtures/offers'
import { holdButton } from '../support/hold'
import {
  guardOpenSeaHost,
  mockCollection,
  mockCollectionOffers,
  mockHoldings,
} from '../support/opensea'
import { mockRpc, word } from '../support/rpc'
import { scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'
import {
  decodeFulfillmentCall,
  expectFulfillmentBody,
  FULFILL_SELECTOR,
  MATCH_SELECTOR,
  sentTransactions,
} from './fulfillment-assertions'
import type { FulfillmentRequest } from './fulfillment-assertions'

const SLUG = 'instant-hardening'
const CONTRACT = '0x00000000000000000000000000000000000000bb'
const TOKEN_ID = '1'
const CHAIN_ID = 4663
const RPC_URL = 'http://127.0.0.1:8545'
const SEAPORT = '0x0000000000000068F116a894984e2DB1123eB395'
const WETH_ADDRESS = `0x${'00'.repeat(18)}f0f0`
const CONDUIT_CONTROLLER = '0x00000000000000000000000000000000000000c1'
const CONDUIT_ADDRESS = '0x00000000000000000000000000000000000000c2'
const CONDUIT_KEY = `0x${'42'.repeat(32)}`
const DOMAIN_SEPARATOR = `0x${'11'.repeat(32)}` as const
const IS_APPROVED_FOR_ALL = '0xe985e9c5'
const SEAPORT_INFORMATION_SELECTOR = toFunctionSelector(
  SEAPORT_INFORMATION_ABI[0]
)
const GET_CONDUIT_SELECTOR = toFunctionSelector(CONDUIT_CONTROLLER_ABI[0])
const UNIT_PRICE = parseUnits('0.1', 18)
const UNIT_FEE = parseUnits('0.01', 18)

function ethCallRequests(rpc: Awaited<ReturnType<typeof mockRpc>>) {
  return rpc.calls
    .filter((call) => call.method === 'eth_call')
    .map((call) => {
      const request = call.params[0] as { to?: unknown; data?: unknown }
      return {
        to: String(request.to ?? '').toLowerCase(),
        data: String(request.data ?? '').toLowerCase(),
      }
    })
}

test('matchAdvancedOrders approves and fills a WETH offer through a non-zero conduit', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Instant Conduit')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const bodies: FulfillmentRequest[] = []
  const offer = collectionOfferFixture({
    contract: CONTRACT,
    protocolAddress: SEAPORT,
    pricePerUnitWei: UNIT_PRICE,
    feePerUnitWei: UNIT_FEE,
    remaining: 1,
    currency: { address: WETH_ADDRESS, symbol: 'WETH' },
    itemType: 4,
    conduitKey: CONDUIT_KEY,
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: {
      [IS_APPROVED_FOR_ALL]: word(0),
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

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Instant Conduit',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: TOKEN_ID }]),
  })
  await mockCollectionOffers(browser, {
    slug: SLUG,
    body: { offers: [offer], next: null } as unknown as JsonValue,
  })
  await browser.route(/\/api\/v2\/offers\/fulfillment_data$/, async (route) => {
    bodies.push(JSON.parse(route.request.postData ?? '{}') as FulfillmentRequest)
    await route.fulfill({
      status: 200,
      json: offerMatchFulfillmentFixture({
        offer,
        chainId: CHAIN_ID,
        fulfiller: wallet.address,
        tokenId: TOKEN_ID,
        units: 1,
        counterConduitKey: CONDUIT_KEY,
      }) as unknown as JsonValue,
    })
  })

  await app.open('/instant-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/instant-sell')
  await scanCollection({
    browser,
    screen,
    feature: 'instant-sell',
    collection: SLUG,
    folder: folder.name,
  })
  await screen
    .getByRole('checkbox', { name: `Select token #${TOKEN_ID}` })
    .check()
  await holdButton(
    browser,
    screen.getByRole('button', { name: 'Hold to accept 1 offer' })
  )

  await expect(screen.getByText(/^1 of 1 sold · 0\.09 WETH$/)).toBeVisible()
  expect(bodies).toHaveLength(1)
  expectFulfillmentBody(bodies[0], {
    offer,
    fulfiller: wallet.address,
    contract: CONTRACT,
    tokenId: TOKEN_ID,
    units: 1,
  })

  const requests = ethCallRequests(rpc)
  const controllerCall = requests.find((request) =>
    request.data.startsWith(SEAPORT_INFORMATION_SELECTOR.toLowerCase())
  )
  expect(controllerCall?.to).toBe(SEAPORT.toLowerCase())
  const getConduitCall = requests.find((request) =>
    request.data.startsWith(GET_CONDUIT_SELECTOR.toLowerCase())
  )
  expect(getConduitCall?.to).toBe(CONDUIT_CONTROLLER.toLowerCase())
  expect(getConduitCall?.data.slice(10)).toBe(CONDUIT_KEY.slice(2).toLowerCase())
  const approvalCheck = requests.find((request) =>
    request.data.startsWith(IS_APPROVED_FOR_ALL)
  )
  expect(approvalCheck?.to).toBe(CONTRACT.toLowerCase())
  if (approvalCheck === undefined) throw new Error('no isApprovedForAll call')
  const decodedCheck = decodeFunctionData({
    abi: TOKEN_APPROVAL_ABI,
    data: approvalCheck.data as `0x${string}`,
  })
  expect(decodedCheck.functionName).toBe('isApprovedForAll')
  const checkArgs = decodedCheck.args as unknown as [string, string]
  expect(checkArgs[1]?.toLowerCase()).toBe(CONDUIT_ADDRESS.toLowerCase())

  expect(rpc.count('eth_sendRawTransaction')).toBe(2)
  const txs = sentTransactions(rpc)
  expect(txs).toHaveLength(2)
  const approvalTx = txs[0]
  const fillTx = txs[1]
  if (approvalTx === undefined || fillTx === undefined) {
    throw new Error('missing approval or fill transaction')
  }
  expect(approvalTx.to?.toLowerCase()).toBe(CONTRACT.toLowerCase())
  expect(approvalTx.value ?? 0n).toBe(0n)
  const approval = decodeFunctionData({
    abi: TOKEN_APPROVAL_ABI,
    data: (approvalTx.data ?? '0x') as `0x${string}`,
  })
  expect(approval.functionName).toBe('setApprovalForAll')
  const approvalArgs = approval.args as unknown as [string, boolean]
  expect(approvalArgs[0]?.toLowerCase()).toBe(CONDUIT_ADDRESS.toLowerCase())
  expect(approvalArgs[1]).toBe(true)

  expect(fillTx.to?.toLowerCase()).toBe(SEAPORT.toLowerCase())
  expect(fillTx.value ?? 0n).toBe(0n)
  const call = decodeFulfillmentCall(fillTx)
  expect(call.selector).toBe(MATCH_SELECTOR.toLowerCase())
  expect(call.functionName).toBe('matchAdvancedOrders')
  expect(call.orders).toHaveLength(2)
  const offerOrder = call.orders[0]
  const counterOrder = call.orders[1]
  if (offerOrder === undefined || counterOrder === undefined) {
    throw new Error('missing matched order')
  }
  expect(offerOrder.parameters.offer[0]?.itemType).toBe(1)
  expect(offerOrder.parameters.offer[0]?.token.toLowerCase()).toBe(
    WETH_ADDRESS.toLowerCase()
  )
  expect(offerOrder.parameters.offer[0]?.startAmount).toBe(UNIT_PRICE)
  expect(
    offerOrder.parameters.consideration.some(
      (item) =>
        item.itemType === 1 &&
        item.token.toLowerCase() === WETH_ADDRESS.toLowerCase() &&
        item.startAmount === UNIT_FEE
    )
  ).toBe(true)
  expect(
    offerOrder.parameters.consideration.some(
      (item) =>
        item.itemType === 4 &&
        item.token.toLowerCase() === CONTRACT.toLowerCase()
    )
  ).toBe(true)
  expect(offerOrder.parameters.conduitKey.toLowerCase()).toBe(
    CONDUIT_KEY.toLowerCase()
  )
  expect(counterOrder.parameters.offer[0]?.itemType).toBe(2)
  expect(counterOrder.parameters.offer[0]?.token.toLowerCase()).toBe(
    CONTRACT.toLowerCase()
  )
  expect(counterOrder.parameters.offer[0]?.identifierOrCriteria).toBe(
    BigInt(TOKEN_ID)
  )
  expect(counterOrder.parameters.consideration[0]?.itemType).toBe(1)
  expect(counterOrder.parameters.consideration[0]?.token.toLowerCase()).toBe(
    WETH_ADDRESS.toLowerCase()
  )
  expect(counterOrder.parameters.consideration[0]?.startAmount).toBe(
    UNIT_PRICE - UNIT_FEE
  )
  expect(counterOrder.parameters.conduitKey.toLowerCase()).toBe(
    CONDUIT_KEY.toLowerCase()
  )
  expect(call.criteriaResolvers[0]).toMatchObject({
    orderIndex: 0n,
    identifier: BigInt(TOKEN_ID),
  })
  expect(call.recipient.toLowerCase()).toBe(wallet.address.toLowerCase())
})

test('matchAdvancedOrders accepts the seller counter-order first', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Instant Reversed Match')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const bodies: FulfillmentRequest[] = []
  const offer = collectionOfferFixture({
    contract: CONTRACT,
    protocolAddress: SEAPORT,
    pricePerUnitWei: UNIT_PRICE,
    feePerUnitWei: UNIT_FEE,
    remaining: 1,
    itemType: 4,
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [IS_APPROVED_FOR_ALL]: word(1) },
    allowWrites: true,
  })

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Instant Reversed Match',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: TOKEN_ID }]),
  })
  await mockCollectionOffers(browser, {
    slug: SLUG,
    body: { offers: [offer], next: null } as unknown as JsonValue,
  })
  await browser.route(/\/api\/v2\/offers\/fulfillment_data$/, async (route) => {
    bodies.push(JSON.parse(route.request.postData ?? '{}') as FulfillmentRequest)
    await route.fulfill({
      status: 200,
      json: offerMatchFulfillmentFixture({
        offer,
        chainId: CHAIN_ID,
        fulfiller: wallet.address,
        tokenId: TOKEN_ID,
        units: 1,
        reversed: true,
      }) as unknown as JsonValue,
    })
  })

  await app.open('/instant-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/instant-sell')
  await scanCollection({
    browser,
    screen,
    feature: 'instant-sell',
    collection: SLUG,
    folder: folder.name,
  })
  await screen
    .getByRole('checkbox', { name: `Select token #${TOKEN_ID}` })
    .check()
  await holdButton(
    browser,
    screen.getByRole('button', { name: 'Hold to accept 1 offer' })
  )

  await expect(screen.getByText(/^1 of 1 sold · 0\.09 ETH$/)).toBeVisible()
  const soldRow = screen.getByRole('row').filter({ hasText: /Mock #1[^0-9]/ })
  await expect(soldRow).toContainText('Sold')
  expect(bodies).toHaveLength(1)
  expectFulfillmentBody(bodies[0], {
    offer,
    fulfiller: wallet.address,
    contract: CONTRACT,
    tokenId: TOKEN_ID,
    units: 1,
  })
  expect(rpc.count('eth_sendRawTransaction')).toBe(1)
  const txs = sentTransactions(rpc)
  expect(txs).toHaveLength(1)
  const tx = txs[0]
  if (tx === undefined) throw new Error('no fulfillment transaction')
  expect(tx.to?.toLowerCase()).toBe(SEAPORT.toLowerCase())
  expect(tx.value ?? 0n).toBe(0n)
  const call = decodeFulfillmentCall(tx)
  expect(call.selector).toBe(MATCH_SELECTOR.toLowerCase())
  expect(call.functionName).toBe('matchAdvancedOrders')
  expect(call.orders).toHaveLength(2)
  const counterOrder = call.orders[0]
  const offerOrder = call.orders[1]
  if (counterOrder === undefined || offerOrder === undefined) {
    throw new Error('missing matched order')
  }
  expect(counterOrder.parameters.offerer.toLowerCase()).toBe(
    wallet.address.toLowerCase()
  )
  expect(counterOrder.parameters.offer[0]?.itemType).toBe(2)
  expect(counterOrder.parameters.offer[0]?.identifierOrCriteria).toBe(
    BigInt(TOKEN_ID)
  )
  expect(counterOrder.parameters.offer[0]?.startAmount).toBe(1n)
  expect(offerOrder.parameters.offerer.toLowerCase()).toBe(
    offer.protocol_data.parameters.offerer.toLowerCase()
  )
  expect(call.criteriaResolvers[0]).toMatchObject({
    orderIndex: 1n,
    identifier: BigInt(TOKEN_ID),
  })
  expect(call.recipient.toLowerCase()).toBe(wallet.address.toLowerCase())
})

test('a fulfillment calldata suffix stays appended to the signed transaction', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Instant Calldata Suffix')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const bodies: FulfillmentRequest[] = []
  const suffix = '0xdeadbeef1234'
  const offer = collectionOfferFixture({
    contract: CONTRACT,
    protocolAddress: SEAPORT,
    pricePerUnitWei: UNIT_PRICE,
    remaining: 1,
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [IS_APPROVED_FOR_ALL]: word(1) },
    allowWrites: true,
  })

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Instant Calldata Suffix',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: TOKEN_ID }]),
  })
  await mockCollectionOffers(browser, {
    slug: SLUG,
    body: { offers: [offer], next: null } as unknown as JsonValue,
  })
  await browser.route(/\/api\/v2\/offers\/fulfillment_data$/, async (route) => {
    bodies.push(JSON.parse(route.request.postData ?? '{}') as FulfillmentRequest)
    await route.fulfill({
      status: 200,
      json: offerFulfillmentFixture({
        offer,
        chainId: CHAIN_ID,
        fulfiller: wallet.address,
        tokenId: TOKEN_ID,
        units: 1,
        calldataSuffix: suffix,
      }) as unknown as JsonValue,
    })
  })

  await app.open('/instant-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/instant-sell')
  await scanCollection({
    browser,
    screen,
    feature: 'instant-sell',
    collection: SLUG,
    folder: folder.name,
  })
  await screen
    .getByRole('checkbox', { name: `Select token #${TOKEN_ID}` })
    .check()
  await holdButton(
    browser,
    screen.getByRole('button', { name: 'Hold to accept 1 offer' })
  )

  await expect(screen.getByText(/^1 of 1 sold · 0\.1 ETH$/)).toBeVisible()
  expect(bodies).toHaveLength(1)
  expectFulfillmentBody(bodies[0], {
    offer,
    fulfiller: wallet.address,
    contract: CONTRACT,
    tokenId: TOKEN_ID,
    units: 1,
  })
  expect(rpc.count('eth_sendRawTransaction')).toBe(1)
  const txs = sentTransactions(rpc)
  expect(txs).toHaveLength(1)
  const tx = txs[0]
  if (tx === undefined) throw new Error('no fulfillment transaction')
  expect(tx.to?.toLowerCase()).toBe(SEAPORT.toLowerCase())
  expect(tx.value ?? 0n).toBe(0n)
  expect((tx.data ?? '').toLowerCase().endsWith('deadbeef1234')).toBe(true)
  const call = decodeFulfillmentCall(tx, suffix)
  expect(call.selector).toBe(FULFILL_SELECTOR.toLowerCase())
  expect(call.functionName).toBe('fulfillAdvancedOrder')
  expect(call.orders[0]?.numerator).toBe(1n)
  expect(call.orders[0]?.denominator).toBe(1n)
  expect(call.criteriaResolvers[0]?.identifier).toBe(BigInt(TOKEN_ID))
  expect(call.recipient.toLowerCase()).toBe(wallet.address.toLowerCase())
})

test('a fulfillment response that sends value is refused before signing', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Instant Tampered Value')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const offer = collectionOfferFixture({
    contract: CONTRACT,
    protocolAddress: SEAPORT,
    pricePerUnitWei: UNIT_PRICE,
    remaining: 1,
  })
  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Instant Tampered Value',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: TOKEN_ID }]),
  })
  await mockCollectionOffers(browser, {
    slug: SLUG,
    body: { offers: [offer], next: null } as unknown as JsonValue,
  })
  await browser.route(/\/api\/v2\/offers\/fulfillment_data$/, async (route) => {
    const body = offerFulfillmentFixture({
      offer,
      chainId: CHAIN_ID,
      fulfiller: wallet.address,
      tokenId: TOKEN_ID,
      units: 1,
    })
    body.fulfillment_data.transaction.value = '1'
    await route.fulfill({
      status: 200,
      json: body as unknown as JsonValue,
    })
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [IS_APPROVED_FOR_ALL]: word(1) },
    allowWrites: true,
  })

  await app.open('/instant-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/instant-sell')
  await scanCollection({
    browser,
    screen,
    feature: 'instant-sell',
    collection: SLUG,
    folder: folder.name,
  })
  await screen
    .getByRole('checkbox', { name: `Select token #${TOKEN_ID}` })
    .check()
  await holdButton(
    browser,
    screen.getByRole('button', { name: 'Hold to accept 1 offer' })
  )

  await expect(
    browser.locator('span[title*="Offer fulfillment must not send value"]')
  ).toBeVisible()
  expect(rpc.count('eth_sendRawTransaction')).toBe(0)
})

test('an offer that expires while its fulfillment is in flight is refused', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Instant Expiry Race')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  let endTimeSec = 0
  let deliveredOffer: CollectionOfferFixture | undefined

  await browser.route(
    new RegExp(`/api/v2/offers/collection/${SLUG}(?:\\?.*)?$`),
    async (route) => {
      const offer = collectionOfferFixture({
        contract: CONTRACT,
        protocolAddress: SEAPORT,
        pricePerUnitWei: UNIT_PRICE,
        remaining: 1,
        durationSec: 4,
      })
      deliveredOffer = offer
      endTimeSec = Number(offer.protocol_data.parameters.endTime)
      await route.fulfill({
        status: 200,
        json: {
          offers: [offer],
          next: null,
        } as unknown as JsonValue,
      })
    }
  )
  await browser.route(/\/api\/v2\/offers\/fulfillment_data$/, async (route) => {
    if (deliveredOffer === undefined) {
      throw new Error('fulfillment requested before the offer was delivered')
    }
    const waitMs = (endTimeSec + 1) * 1000 - Date.now()
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs))
    }
    await route.fulfill({
      status: 200,
      json: offerFulfillmentFixture({
        offer: deliveredOffer,
        chainId: CHAIN_ID,
        fulfiller: wallet.address,
        tokenId: TOKEN_ID,
        units: 1,
      }) as unknown as JsonValue,
    })
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [IS_APPROVED_FOR_ALL]: word(1) },
    allowWrites: true,
  })

  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Instant Expiry Race',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: TOKEN_ID }]),
  })

  await app.open('/instant-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/instant-sell')
  await scanCollection({
    browser,
    screen,
    feature: 'instant-sell',
    collection: SLUG,
    folder: folder.name,
  })
  await screen
    .getByRole('checkbox', { name: `Select token #${TOKEN_ID}` })
    .check()
  await holdButton(
    browser,
    screen.getByRole('button', { name: 'Hold to accept 1 offer' })
  )

  await expect(
    browser.locator(
      'span[title*="Offer expired before it could be filled"]'
    )
  ).toBeVisible()
  expect(rpc.count('eth_sendRawTransaction')).toBe(0)
})

