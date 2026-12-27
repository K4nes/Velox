import { test } from '@e2e-dev/web'
import type { Browser } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { Screen } from 'e2e'
import {
  parseTransaction,
  recoverTypedDataAddress,
} from 'viem'
import type { TransactionSerialized } from 'viem'
import { cancelTypedData } from '@/lib/opensea/seaport'
import {
  mintWallets,
  openseaConnection,
  robinhoodRpc,
  walletFolder,
} from '../support/data'
import { collectionFixture } from '../support/fixtures/collection'
import { holdingsFixture } from '../support/fixtures/holdings'
import { orderListingsFixture } from '../support/fixtures/order-listings'
import {
  guardOpenSeaHost,
  mockActiveListings,
  mockCollection,
  mockHoldings,
} from '../support/opensea'
import { mockRpc } from '../support/rpc'
import { scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'

const SLUG = 'cancel-actions-fallback'
const CONTRACT = '0x00000000000000000000000000000000000000bb'
const CHAIN = 'robinhood'
const SEAPORT = '0x0000000000000068F116a894984e2DB1123eB395'
const CANCEL_ORDER_HASH = `0x${'cd'.repeat(32)}`
const FEE_RECIPIENT = '0x00000000000000000000000000000000000000f1'
const CONDUIT_KEY = `0x${'42'.repeat(32)}`
const CANCEL_CALLDATA = `0x${'ca'.repeat(32)}`
const RPC_URL = 'http://127.0.0.1:8545'
const CHAIN_ID = 4663

type CancelActionRequest = { address?: unknown }

async function submitCancelWithStatus(input: {
  app: { open(path: string): Promise<void> }
  browser: Browser
  screen: Screen
  status: 400 | 409
}) {
  const folder = walletFolder(`Cancel Fallback ${input.status}`)
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const nowSec = Math.floor(Date.now() / 1000)

  await guardOpenSeaHost(input.browser)

  const events: string[] = []
  const cancelBodies: { offererSignature?: unknown }[] = []
  const actionBodies: CancelActionRequest[] = []

  await input.browser.route(
    /\/api\/v2\/orders\/chain\/[^/]+\/protocol\/0x[0-9a-fA-F]{40}\/0x[0-9a-fA-F]{64}\/cancel\/actions$/,
    async (route) => {
      events.push('actions')
      actionBodies.push(
        JSON.parse(route.request.postData ?? '{}') as CancelActionRequest
      )
      await route.fulfill({
        status: 200,
        json: {
          steps: [
            {
              cancelOrderAction: {
                transaction: {
                  to: SEAPORT,
                  data: CANCEL_CALLDATA,
                  value: '0',
                },
              },
            },
          ],
        },
      })
    }
  )
  await input.browser.route(
    /\/api\/v2\/orders\/chain\/[^/]+\/protocol\/0x[0-9a-fA-F]{40}\/0x[0-9a-fA-F]{64}\/cancel$/,
    async (route) => {
      events.push('cancel')
      cancelBodies.push(
        JSON.parse(route.request.postData ?? '{}') as {
          offererSignature?: unknown
        }
      )
      await route.fulfill({
        status: input.status,
        json: { error: 'cancel requires the on-chain fallback' },
      })
    }
  )

  await mockCollection(input.browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Cancel Fallback',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })
  await mockHoldings(input.browser, {
    chain: CHAIN,
    address: wallet.address,
    body: holdingsFixture([{ contract: CONTRACT, identifier: '1' }]),
  })
  const listings = await mockActiveListings(input.browser, {
    slug: SLUG,
    body: orderListingsFixture({
      chain: CHAIN,
      maker: wallet.address,
      contract: CONTRACT,
      protocolAddress: SEAPORT,
      conduitKey: CONDUIT_KEY,
      orders: [
        {
          tokenId: '1',
          orderHash: CANCEL_ORDER_HASH,
          priceWei: '10000000000000000',
          startTimeSec: nowSec - 3_600,
          expirationTimeSec: nowSec + 7 * 86_400,
          conduitKey: CONDUIT_KEY,
          fees: [{ amountWei: '100000000000000', recipient: FEE_RECIPIENT }],
        },
      ],
    }),
  })
  const rpc = await mockRpc(input.browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    allowWrites: true,
  })

  await input.app.open('/bulk-sell')
  await seedVelox(input.browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await input.app.open('/bulk-sell')
  await scanCollection({
    browser: input.browser,
    screen: input.screen,
    feature: 'bulk-sell',
    collection: SLUG,
    folder: folder.name,
  })

  await input.screen.getByRole('tab', { name: 'Cancel listings' }).click()
  await expect(
    input.screen.getByText('1 order', { exact: true })
  ).toBeVisible()
  await input.screen.getByRole('button', { name: 'Cancel 1 listing' }).click()

  return {
    wallet,
    events,
    cancelBodies,
    actionBodies,
    listings,
    rpc,
  }
}

async function expectOnChainCancelFallback(input: {
  result: Awaited<ReturnType<typeof submitCancelWithStatus>>
  screen: Screen
}) {
  const { result, screen } = input
  await expect(screen.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(screen.getByText('1 of 1 cancelled')).toBeVisible()
  expect(result.listings.count).toBe(1)

  expect(result.events).toEqual(['cancel', 'actions'])
  expect(result.cancelBodies).toHaveLength(1)
  const cancelBody = result.cancelBodies[0]
  const signature = String(cancelBody?.offererSignature)
  expect(signature).toMatch(/^0x[0-9a-fA-F]{130}$/)
  const recovered = await recoverTypedDataAddress({
    ...cancelTypedData({
      chainId: CHAIN_ID,
      protocolAddress: SEAPORT,
      orderHash: CANCEL_ORDER_HASH,
    }),
    signature: signature as `0x${string}`,
  })
  expect(recovered.toLowerCase()).toBe(result.wallet.address.toLowerCase())

  expect(result.actionBodies).toHaveLength(1)
  const actionBody = result.actionBodies[0]
  if (actionBody === undefined) throw new Error('no cancel actions request')
  expect(Object.keys(actionBody)).toEqual(['address'])
  expect(String(actionBody.address).toLowerCase()).toBe(
    result.wallet.address.toLowerCase()
  )

  expect(result.rpc.count('eth_sendRawTransaction')).toBe(1)
  const broadcast = result.rpc.calls.find(
    (call) => call.method === 'eth_sendRawTransaction'
  )
  if (broadcast === undefined) throw new Error('no cancellation transaction')
  const tx = parseTransaction(
    String(broadcast.params[0]) as TransactionSerialized
  )
  expect(tx.to?.toLowerCase()).toBe(SEAPORT.toLowerCase())
  expect(tx.value ?? 0n).toBe(0n)
  expect(tx.data?.toLowerCase()).toBe(CANCEL_CALLDATA.toLowerCase())
}

test('a 400 off-chain cancel falls back to the on-chain cancellation action', async ({
  app,
  browser,
  screen,
}) => {
  const result = await submitCancelWithStatus({
    app,
    browser,
    screen,
    status: 400,
  })
  await expectOnChainCancelFallback({ result, screen })
})

test('a 409 off-chain cancel falls back to the on-chain cancellation action', async ({
  app,
  browser,
  screen,
}) => {
  const result = await submitCancelWithStatus({
    app,
    browser,
    screen,
    status: 409,
  })
  await expectOnChainCancelFallback({ result, screen })
})
