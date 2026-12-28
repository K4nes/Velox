import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { parseUnits, recoverTypedDataAddress } from 'viem'
import {
  cancelTypedData,
  parseOrderComponents,
  typedDataForLeaf,
} from '@/lib/opensea/seaport'
import { mintWallets, openseaConnection, walletFolder } from '../support/data'
import { collectionFixture } from '../support/fixtures/collection'
import { holdingsFixture, holdingsSpread } from '../support/fixtures/holdings'
import { listingActionFixture } from '../support/fixtures/listing-actions'
import { orderListingsFixture } from '../support/fixtures/order-listings'
import {
  expectHeldInventoryHeader,
  expectInventoryClamps,
  filterHeldInventory,
  INVENTORY_FILTER_LABEL,
} from '../support/inventory'
import {
  guardOpenSeaHost,
  mockActiveListings,
  mockCollection,
  mockHoldings,
} from '../support/opensea'
import { READ_COLLECTION_LABEL, scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'

const SLUG = 'bulk-sell-mock'
const CONTRACT = '0x00000000000000000000000000000000000000bb'
const CONTRACT_UPPER = '0x00000000000000000000000000000000000000BB'
const CHAIN = 'robinhood'
const ORDER_HASH = `0x${'ab'.repeat(32)}`
const CANCEL_ORDER_HASH = `0x${'cd'.repeat(32)}`
const KEPT_ORDER_HASH = `0x${'ef'.repeat(32)}`
const SEAPORT = '0x0000000000000068F116a894984e2DB1123eB395'
const SCATTER_SLUG = 'scatter-bulk-sell'
const SCATTER_REFUSAL =
  'Scatter is mint-only in Velox — mint it from the Mint page.'

test('selection and price gate the listing run', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Bulk Sell')
  // The wallet is generated per run; the test never signs, so no key is stored
  // beyond the one this run made.
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)

  const listed: string[] = []
  await browser.route(
    /\/api\/v2\/(?:listings\/actions|orders\/.*\/seaport\/listings)$/,
    async (route) => {
      listed.push(route.request.url)
      await route.fulfill({ status: 500, json: { error: 'never listed here' } })
    },
  )

  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })
  await mockHoldings(browser, {
    chain: CHAIN,
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')

  await scanCollection({
    browser,
    screen,
    feature: 'bulk-sell',
    collection: SLUG,
    folder: folder.name,
  })

  const row = screen.getByRole('row').filter({ hasText: /Mock #1[^0-9]/ })
  await expect(row.getByText('#1', { exact: true })).toBeVisible()
  await expect(screen.getByRole('row')).toHaveCount(17)

  const create = screen.getByRole('button', { name: 'List 0 NFTs' })
  await expect(create).toBeDisabled()
  await expect(screen.getByText('Select at least one token')).toBeVisible()

  await screen.getByRole('checkbox', { name: 'Select token #1' }).click()
  await expect(screen.getByText(/^Items to list\s*1$/)).toBeVisible()
  await expect(screen.getByText('Enter a price per item')).toBeVisible()

  await screen.getByLabel('Price per item · ETH').fill('0.01')
  await expect(screen.getByText('Enter a price per item')).toHaveCount(0)
  await expect(screen.getByRole('button', { name: 'List 1 NFT' })).toBeEnabled()

  expect(listed).toEqual([])

  await expectHeldInventoryHeader(screen, 16)
  await expectInventoryClamps(browser)
  await filterHeldInventory(screen, '#7')
})

test('one token spelled two ways is one row', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Bulk Sell Spelling')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)

  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })
  // The API is free to spell the contract in either case.
  await mockHoldings(browser, {
    chain: CHAIN,
    address: wallet.address,
    body: holdingsFixture([
      { contract: CONTRACT, identifier: '1', name: 'Mock #1' },
      { contract: CONTRACT_UPPER, identifier: '1', name: 'Mock #1' },
    ]),
  })

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')

  await scanCollection({
    browser,
    screen,
    feature: 'bulk-sell',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(screen.getByRole('row')).toHaveCount(2)
  await expectHeldInventoryHeader(screen, 1)
})

test('page state survives a round trip through another page', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Bulk Sell Keep')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)

  // The order submit answers only when the test releases it, so the run stays
  // in flight while the operator visits another page.
  const released = Promise.withResolvers<void>()
  const submissions: {
    url: string
    body: {
      parameters?: Record<string, unknown> & {
        totalOriginalConsiderationItems?: unknown
      }
      protocol_address?: unknown
      signature?: unknown
    }
  }[] = []

  await browser.route(
    /\/api\/v2\/(?:listings\/actions|orders\/.*\/seaport\/listings)$/,
    async (route) => {
      if (route.request.url.endsWith('/listings/actions')) {
        const posted = JSON.parse(route.request.postData ?? '{}')
        const item = posted.items[0]
        const endTimeSec = Math.floor(
          new Date(item.end_time).getTime() / 1000,
        )
        await route.fulfill({
          status: 200,
          json: listingActionFixture({
            offerer: posted.address,
            contract: item.contract,
            tokenId: item.token_id,
            chainId: 4663,
            protocolAddress: SEAPORT,
            startTimeSec: endTimeSec - 7 * 86_400,
            endTimeSec,
            amountWei: (
              parseUnits(item.price.amount, 18) * BigInt(item.quantity)
            ).toString(),
            quantity: item.quantity,
          }),
        })
        return
      }

      submissions.push({
        url: route.request.url,
        body: JSON.parse(route.request.postData ?? '{}') as {
          parameters?: Record<string, unknown> & {
            totalOriginalConsiderationItems?: unknown
          }
          protocol_address?: unknown
          signature?: unknown
        },
      })
      await released.promise
      await route.fulfill({
        status: 200,
        json: { order_hash: ORDER_HASH },
      })
    },
  )

  const collection = await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })
  const holdings = await mockHoldings(browser, {
    chain: CHAIN,
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })
  // Holds the holdings answer until the test releases it, so the scan is still
  // running while the operator visits another page.
  const holdingsReleased = Promise.withResolvers<void>()
  await browser.route(
    new RegExp(
      `/api/v2/chain/${CHAIN}/account/${wallet.address}/nfts(?:\\?.*)?$`,
      'i',
    ),
    async (route) => {
      await holdingsReleased.promise
      await route.fallback()
    },
  )

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')

  await scanCollection({
    browser,
    screen,
    feature: 'bulk-sell',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(screen.getByText('Scanning collection…')).toBeVisible()
  await screen.getByRole('link', { name: 'Settings' }).click()
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveCount(0)
  await screen.getByRole('link', { name: 'Bulk Sell' }).click()
  await expect(screen.getByText('Scanning collection…')).toBeVisible()
  holdingsReleased.resolve()
  await expect(screen.getByRole('row')).toHaveCount(17)

  await filterHeldInventory(screen, '#7')
  await screen.getByRole('checkbox', { name: 'Select token #7' }).check()
  await screen.getByLabel('Price per item · ETH').fill('0.01')
  await screen.getByRole('combobox', { name: 'Duration' }).click()
  await screen.getByRole('option', { name: '7 days' }).click()
  await expect(screen.getByText(/^Items to list\s*1$/)).toBeVisible()

  await screen.getByRole('link', { name: 'Settings' }).click()
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveCount(0)
  await screen.getByRole('link', { name: 'Bulk Sell' }).click()

  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveValue(SLUG)
  await expect(
    screen.getByRole('button', { name: /Select wallets/ }),
  ).toHaveText('Select wallets (1 selected)')
  await expect(screen.getByLabel(INVENTORY_FILTER_LABEL)).toHaveValue('#7')
  await expect(screen.getByRole('row')).toHaveCount(2)
  await expectHeldInventoryHeader(screen, 1)
  await expect(
    screen.getByRole('checkbox', { name: 'Select token #7' }),
  ).toBeChecked()
  await expect(screen.getByLabel('Price per item · ETH')).toHaveValue('0.01')
  await expect(screen.getByRole('combobox', { name: 'Duration' })).toHaveText(
    '7 days',
  )

  const row = screen.getByRole('row').filter({ hasText: /Mock #7[^0-9]/ })
  await screen.getByRole('button', { name: 'List 1 NFT' }).click()
  await expect(row).toContainText('Submitting')

  await screen.getByRole('link', { name: 'Settings' }).click()
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveCount(0)
  await screen.getByRole('link', { name: 'Bulk Sell' }).click()
  await expect(row).toContainText('Submitting')
  released.resolve()

  await expect(row).toContainText('Listed')
  await expect(screen.getByText('1 of 1 listed')).toBeVisible()
  expect(submissions).toHaveLength(1)
  const submission = submissions[0]
  if (submission === undefined) throw new Error('no listing submission')
  expect(String(submission.body.protocol_address).toLowerCase()).toBe(
    SEAPORT.toLowerCase(),
  )
  const submittedOrder = parseOrderComponents(submission.body.parameters)
  expect(submittedOrder.offer[0]?.itemType).toBe(2)
  expect(submittedOrder.offer[0]?.identifierOrCriteria).toBe('7')
  expect(submission.body.parameters?.totalOriginalConsiderationItems).toBe(
    submittedOrder.consideration.length,
  )
  const recovered = await recoverTypedDataAddress({
    ...typedDataForLeaf(submittedOrder, {
      name: 'Seaport',
      version: '1.6',
      chainId: 4663,
      verifyingContract: SEAPORT,
    }),
    signature: String(submission.body.signature) as `0x${string}`,
  })
  expect(recovered.toLowerCase()).toBe(wallet.address.toLowerCase())
  expect(holdings.count).toBe(1)
  expect(collection.count).toBe(1)
})

test('the cancel tab withdraws an active listing in one click', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Bulk Sell Cancel')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const nowSec = Math.floor(Date.now() / 1000)
  const feeRecipient = '0x00000000000000000000000000000000000000f1'
  const conduitKey = `0x${'42'.repeat(32)}`
  const cancels: { url: string; body: { offererSignature?: unknown } }[] = []

  await guardOpenSeaHost(browser)

  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })
  await mockHoldings(browser, {
    chain: CHAIN,
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })
  const listings = await mockActiveListings(browser, {
    slug: SLUG,
    body: orderListingsFixture({
      chain: CHAIN,
      maker: wallet.address,
      contract: CONTRACT,
      protocolAddress: SEAPORT,
      orders: [
        {
          tokenId: '1',
          orderHash: CANCEL_ORDER_HASH,
          priceWei: '10000000000000000',
          startTimeSec: nowSec - 3_600,
          expirationTimeSec: nowSec + 7 * 86_400,
          conduitKey,
          fees: [{ amountWei: '100000000000000', recipient: feeRecipient }],
        },
        {
          tokenId: '2',
          orderHash: KEPT_ORDER_HASH,
          priceWei: '10000000000000000',
          startTimeSec: nowSec - 3_600,
          expirationTimeSec: nowSec + 9 * 86_400,
          conduitKey,
          fees: [{ amountWei: '100000000000000', recipient: feeRecipient }],
        },
      ],
    }),
  })
  await browser.route(
    /\/api\/v2\/orders\/chain\/[^/]+\/protocol\/0x[0-9a-fA-F]{40}\/0x[0-9a-fA-F]{64}\/cancel$/,
    async (route) => {
      const posted = JSON.parse(route.request.postData ?? '{}')
      cancels.push({
        url: route.request.url,
        body: posted as { offererSignature?: unknown },
      })
      await route.fulfill({
        status: 200,
        json: {
          // A fulfillment signature vended before the cancel stays fillable for
          // up to five minutes, which is what the row has to report.
          last_signature_issued_valid_until: new Date(
            (nowSec + 240) * 1000,
          ).toISOString(),
        },
      })
    },
  )

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')

  await scanCollection({
    browser,
    screen,
    feature: 'bulk-sell',
    collection: SLUG,
    folder: folder.name,
  })

  const createTab = screen.getByRole('tab', { name: 'Create listings' })
  const cancelTab = screen.getByRole('tab', { name: 'Cancel listings' })
  await expect(createTab).toHaveAttribute('aria-selected', 'true')
  await expect(cancelTab).toHaveAttribute('aria-selected', 'false')
  await expect(listings.count).toBe(0)

  await cancelTab.click()

  await expect(cancelTab).toHaveAttribute('aria-selected', 'true')
  await expect(screen.getByText('2 orders', { exact: true })).toBeVisible()
  await expect(
    screen.getByRole('button', { name: /Copy order hash 0xcdcdcdcd/ }),
  ).toBeVisible()

  // Every order is selected when the read lands, so a full cancel stays one
  // click; the box is what narrows the batch.
  const selectAll = screen.getByRole('checkbox', {
    name: 'Select every active listing',
  })
  const listedBox = screen.getByRole('checkbox', { name: 'Select listing #1' })
  const keptBox = screen.getByRole('checkbox', { name: 'Select listing #2' })
  await expect(selectAll).toBeChecked()
  await expect(listedBox).toBeChecked()
  await expect(keptBox).toBeChecked()

  // A batch that ignored the boxes would still pass every assertion above, so the
  // run below leaves one order out and counts the requests.
  await keptBox.click()
  await expect(
    screen.getByRole('button', { name: 'Cancel 1 listing' }),
  ).toBeEnabled()
  await expect(listedBox).toBeChecked()

  await screen.getByRole('button', { name: 'Cancel 1 listing' }).click()

  await expect(screen.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(screen.getByText('1 of 1 cancelled')).toBeVisible()
  await expect(screen.getByText(/^fills \d+m$/)).toBeVisible()
  // The order left unchecked keeps its expiry cell and was never withdrawn.
  await expect(screen.getByText(/^\d+d$/)).toBeVisible()

  expect(cancels.length).toBe(1)
  const cancel = cancels[0]
  if (cancel === undefined) throw new Error('no cancel request')
  expect(cancel.url).toContain(CANCEL_ORDER_HASH)
  expect(cancel.url).not.toContain(KEPT_ORDER_HASH)
  // The offerer signed the order hash itself, so the request carries a 65-byte
  // signature and not a copy of the order terms.
  const signature = String(cancel.body.offererSignature)
  expect(signature).toMatch(/^0x[0-9a-fA-F]{130}$/)
  expect(cancel.body).toEqual({ offererSignature: signature })
  const recovered = await recoverTypedDataAddress({
    ...cancelTypedData({
      chainId: 4663,
      protocolAddress: SEAPORT,
      orderHash: CANCEL_ORDER_HASH,
    }),
    signature: signature as `0x${string}`,
  })
  expect(recovered.toLowerCase()).toBe(wallet.address.toLowerCase())

  // Nothing reloaded: both orders are still on screen beside the rail.
  await expect(screen.getByRole('row')).toHaveCount(3)
  expect(listings.count).toBe(1)
})

test('a Scatter collection URL is refused without a provider request', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Bulk Sell Scatter')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  // Registered first, so the mock below wins and any other OpenSea path aborts.
  await guardOpenSeaHost(browser)
  const collection = await mockCollection(browser, {
    slug: SCATTER_SLUG,
    body: collectionFixture({
      slug: SCATTER_SLUG,
      name: 'Scatter Collection',
      contract: CONTRACT,
      chain: CHAIN,
    }),
  })

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')

  // The header's live region repeats the sentence for a screen reader, so the
  // message the operator reads is queried on its own element.
  const refusal = browser.locator('p').filter({ hasText: SCATTER_REFUSAL })

  await scanCollection({
    browser,
    screen,
    feature: 'bulk-sell',
    collection: `https://scatter.art/c/${SCATTER_SLUG}`,
    folder: folder.name,
  })
  await expect(refusal).toBeVisible()

  // The token-shaped URL is the shape the slug gate used to swallow, so the
  // field is filled again and the wallet step is left as it stands. The message
  // clearing on the edit is what makes the second refusal a new one.
  await screen
    .getByLabel(READ_COLLECTION_LABEL, { exact: true })
    .fill(`https://scatter.art/c/${SCATTER_SLUG}/42`)
  await expect(screen.getByText(SCATTER_REFUSAL)).toHaveCount(0)
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(refusal).toBeVisible()

  // The host check is case-blind and accepts any Scatter subdomain, so the same
  // collection spelled with an uppercase label and a `www.` prefix is refused.
  await screen
    .getByLabel(READ_COLLECTION_LABEL, { exact: true })
    .fill(`https://WWW.Scatter.Art/c/${SCATTER_SLUG}`)
  await expect(screen.getByText(SCATTER_REFUSAL)).toHaveCount(0)
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(refusal).toBeVisible()

  expect(collection.count).toBe(0)
})

test('the scan control answers an input that names no collection', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Bulk Sell Scatter Path')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)

  await app.open('/bulk-sell')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/bulk-sell')

  // A Scatter host whose path is not a collection. The page cannot serve it, and
  // the operator still has to be able to ask and be told.
  await screen
    .getByLabel(READ_COLLECTION_LABEL, { exact: true })
    .fill('https://scatter.art/collection/whatever')
  await screen.getByRole('button', { name: /Select wallets/ }).click()
  await screen.getByRole('checkbox', { name: `Select all in ${folder.name}` }).click()
  await browser.keyboard.press('Escape')

  await expect(
    screen.getByRole('button', { name: /Select wallets/ }),
  ).toHaveText('Select wallets (1 selected)')

  const scan = screen.getByRole('button', { name: 'Check' })
  const field = screen.getByLabel(READ_COLLECTION_LABEL, { exact: true })
  // The header's live region repeats the message for a screen reader, so the
  // sentence the operator reads is queried on its own element.
  const message = browser
    .locator('p')
    .filter({ hasText: 'Collection URL not recognised' })

  // A bare slug is a collection, so the control is live.
  await field.fill('control-slug')
  await expect(scan).toBeEnabled()

  // A value that names no collection keeps the control live too. The page can
  // answer and does, which is the whole point of not disabling it.
  await field.fill('123')
  await expect(scan).toBeEnabled()
  await scan.click()
  await expect(message).toBeVisible()

  // A Scatter host whose path is not a collection answers the same way. The
  // message clearing on the edit is what makes the second one new.
  await field.fill('https://scatter.art/collection/whatever')
  await expect(message).toHaveCount(0)
  await scan.click()
  await expect(message).toBeVisible()
})
