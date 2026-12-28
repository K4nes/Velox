import { test } from '@e2e-dev/web'
import type { Browser, WebApp } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { JsonValue, Screen } from 'e2e'
import { mintWallets, openseaConnection, walletFolder } from '../support/data'
import { collectionFixture } from '../support/fixtures/collection'
import { holdingsFixture, holdingsSpread } from '../support/fixtures/holdings'
import {
  expectHeldInventoryHeader,
  expectInventoryClamps,
  filterHeldInventory,
  INVENTORY_FILTER_LABEL,
} from '../support/inventory'
import {
  guardOpenSeaHost,
  mockCollection,
  mockHoldings,
} from '../support/opensea'
import { mockPrice } from '../support/price'
import { READ_COLLECTION_LABEL, scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'

const SLUG = 'mock-collection'
const CONTRACT = '0x00000000000000000000000000000000000000aa'
const SECOND_SLUG = 'second-collection'
const SECOND_CONTRACT = '0x00000000000000000000000000000000000000cc'
const SCATTER_SLUG = 'scatter-portfolio'
const SCATTER_REFUSAL =
  'Scatter is mint-only in Velox — mint it from the Mint page.'

type BatchIdentifier = {
  chain: string
  contract_address: string
  token_id: string
}

type StatTile = { value: string; secondary: string; title: string }

function shortenAddress(address: string): string {
  return address.length > 10
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : address
}

function readStatTiles(browser: Browser): Promise<Record<string, StatTile>> {
  return browser.evaluate(() => {
    const tiles: Record<
      string,
      { value: string; secondary: string; title: string }
    > = {}
    for (const label of document.querySelectorAll('dl dt')) {
      const cell = label.nextElementSibling
      const value = cell
        ? [...cell.childNodes]
            .filter((node) => node.nodeType === Node.TEXT_NODE)
            .map((node) => node.textContent ?? '')
            .join('')
            .trim()
        : ''
      tiles[label.textContent?.trim() ?? ''] = {
        value,
        secondary: cell?.querySelector('span')?.textContent?.trim() ?? '',
        title: label.parentElement?.getAttribute('title') ?? '',
      }
    }
    return tiles
  })
}

async function mockFloorStats(browser: Browser): Promise<void> {
  await browser.route(/\/api\/v2\/collections\/[^/]+\/stats$/, async (route) => {
    await route.fulfill({
      status: 200,
      json: { total: { floor_price: 0.5, floor_price_symbol: 'ETH' } },
    })
  })
}

function rankBatchBody(
  identifiers: readonly BatchIdentifier[],
  omit: readonly string[] = [],
): JsonValue {
  const omitted = new Set(omit)
  return {
    nfts: identifiers
      .filter((identifier) => !omitted.has(identifier.token_id))
      .map((identifier) => ({
        identifier: identifier.token_id,
        rarity: { rank: Number(identifier.token_id) + 4 },
      })),
  }
}

/**
 * Answers `POST /api/v2/nfts/batch` for whatever identifiers the scan asks
 * about and returns the recorded payloads, so a test can assert both the
 * request shape and the rows it produced.
 */
async function mockRankBatch(
  browser: Browser,
  options: {
    omit?: readonly string[]
    respond?: (
      identifiers: readonly BatchIdentifier[],
    ) => { status: number; body: JsonValue }
  } = {},
): Promise<BatchIdentifier[][]> {
  const requests: BatchIdentifier[][] = []
  await browser.route(/\/api\/v2\/nfts\/batch$/, async (route) => {
    const body = JSON.parse(route.request.postData ?? '{}') as {
      identifiers?: BatchIdentifier[]
    }
    const identifiers = body.identifiers ?? []
    requests.push(identifiers)
    const answer = options.respond?.(identifiers) ?? {
      status: 200,
      body: rankBatchBody(identifiers, options.omit),
    }
    await route.fulfill({ status: answer.status, json: answer.body })
  })
  return requests
}

test('a scan fills the inventory and the owned count', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Portfolio')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  // Registered first, so the mocks below win and any other OpenSea path aborts.
  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })
  const batchRequests = await mockRankBatch(browser)
  await mockFloorStats(browser)
  await mockPrice(browser, { price: 2_000 })

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  await expect(
    screen.getByRole(
      'cell',
      'Scan this collection to see what the selected wallets hold.',
    ),
  ).toBeVisible()

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
    collection: SLUG,
    folder: folder.name,
  })

  const row = screen.getByRole('row').filter({ hasText: /Mock #1[^0-9]/ })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Mock #1')
  await expect(row.getByRole('cell').nth(3)).toHaveText(/^#5\s*Epic$/)

  expect(batchRequests, 'rarity batch payloads').toEqual([
    Array.from({ length: 16 }, (_, index) => ({
      chain: 'robinhood',
      contract_address: CONTRACT,
      token_id: String(index + 1),
    })),
  ])

  const totalOwned = browser.locator(
    'xpath=//dt[normalize-space(.)="Owned"]/following-sibling::dd',
  )
  await expect(totalOwned).toHaveText(/^16/)

  await expect(screen.getByText(/could not be ranked/)).toHaveCount(0)

  await expectHeldInventoryHeader(screen, 16)
  await expectInventoryClamps(browser)
  await filterHeldInventory(screen, '#7')
})

test('page state survives a round trip through another page', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Portfolio Keep')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })
  await mockRankBatch(browser)
  await mockFloorStats(browser)
  await mockPrice(browser, { price: 2_000 })

  // Holds the holdings answer until the test releases it, so the scan is still
  // running while the operator visits another page.
  const holdingsReleased = Promise.withResolvers<void>()
  await browser.route(
    new RegExp(
      `/api/v2/chain/robinhood/account/${wallet.address}/nfts(?:\\?.*)?$`,
      'i',
    ),
    async (route) => {
      await holdingsReleased.promise
      await route.fallback()
    },
  )

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(screen.getByText('Scanning Mock Collection…')).toBeVisible()
  await browser.locator('a[href="/settings"]').first().click()
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveCount(0)
  await browser.locator('a[href="/portfolio"]').first().click()
  await expect(screen.getByText('Scanning Mock Collection…')).toBeVisible()

  holdingsReleased.resolve()
  await expect(screen.getByRole('row')).toHaveCount(17)

  await filterHeldInventory(screen, '#7')
  await screen.getByRole('button', { name: 'Rare (1)' }).click()
  await screen.getByRole('combobox', { name: 'Sort held tokens' }).click()
  await screen.getByRole('option', { name: 'Commonest first' }).click()

  await browser.locator('a[href="/settings"]').first().click()
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveCount(0)
  await browser.locator('a[href="/portfolio"]').first().click()

  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveValue(SLUG)
  await expect(
    screen.getByRole('button', { name: /Select wallets/ }),
  ).toHaveText('Select wallets (1 selected)')
  await expect(screen.getByLabel(INVENTORY_FILTER_LABEL)).toHaveValue('#7')
  await expect(
    screen.getByRole('button', { name: 'Rare (1)' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    screen.getByRole('combobox', { name: 'Sort held tokens' }),
  ).toHaveText('Commonest first')
  await expect(screen.getByRole('row')).toHaveCount(2)
  await expectHeldInventoryHeader(screen, 1)
  await expect(
    screen.getByRole('row').filter({ hasText: /Mock #7[^0-9]/ }),
  ).toContainText('Mock #7')

  // A new scan replaces the retained result. The filter and tier are cleared
  // first so the second collection's row is what the table can show.
  await mockCollection(browser, {
    slug: SECOND_SLUG,
    body: collectionFixture({
      slug: SECOND_SLUG,
      name: 'Second Collection',
      contract: SECOND_CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([
      { contract: SECOND_CONTRACT, identifier: '42', name: 'Second #42' },
    ]),
  })

  await screen.getByLabel(INVENTORY_FILTER_LABEL).fill('')
  await screen.getByRole('button', { name: /^All/ }).click()
  await screen
    .getByLabel(READ_COLLECTION_LABEL, { exact: true })
    .fill(SECOND_SLUG)
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(
    screen.getByRole('row').filter({ hasText: /Second #42/ }),
  ).toBeVisible()
  await expect(
    screen.getByRole('row').filter({ hasText: /Mock #7[^0-9]/ }),
  ).toHaveCount(0)
  await expect(screen.getByText(/could not be ranked/)).toHaveCount(0)
})

test('a scan above the batch limit splits rarity reads into batches of 30', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Portfolio Batches')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 35),
  })
  const batchRequests = await mockRankBatch(browser)
  await mockFloorStats(browser)
  await mockPrice(browser, { price: 2_000 })

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(screen.getByText('Scan complete', { exact: true })).toBeVisible()

  const sizes = batchRequests.map((identifiers) => identifiers.length)
  expect(
    [...sizes].sort((a, b) => a - b),
    `rarity batch sizes: ${JSON.stringify(sizes)}`,
  ).toEqual([5, 30])

  const identifiers = batchRequests.flat()
  expect(
    identifiers.every(
      (identifier) =>
        identifier.chain === 'robinhood' &&
        identifier.contract_address === CONTRACT,
    ),
    `rarity batch identifiers: ${JSON.stringify(identifiers)}`,
  ).toBe(true)
  expect(
    identifiers.map((identifier) => identifier.token_id).sort((a, b) => Number(a) - Number(b)),
    `rarity batch token ids: ${JSON.stringify(identifiers.map((identifier) => identifier.token_id))}`,
  ).toEqual(Array.from({ length: 35 }, (_, index) => String(index + 1)))

  const tiles = await readStatTiles(browser)
  expect(
    {
      owned: tiles.Owned,
      best: tiles.Best,
      floor: tiles.Floor,
      wallets: tiles.Wallets,
    },
    `rendered identity bar: ${JSON.stringify(tiles)}`,
  ).toEqual({
    owned: { value: '35', secondary: '35 tokens', title: 'Ranked 35/35' },
    best: { value: '#5', secondary: 'Epic', title: '' },
    floor: { value: '17.5 ETH', secondary: '≈ $35,000', title: '0.5 ETH' },
    wallets: { value: '1', secondary: '1 scanned', title: '' },
  })
  await expect(screen.getByText(/could not be ranked/)).toHaveCount(0)
})

test('the collection header and stat tiles render floor and ETH value', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Portfolio Floor')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
      totalSupply: 100,
      maxRank: 100,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })
  await mockRankBatch(browser)
  await mockFloorStats(browser)
  await mockPrice(browser, { price: 2_000 })

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(screen.getByText('Scan complete', { exact: true })).toBeVisible()
  await expect(
    screen.getByText(shortenAddress(CONTRACT), { exact: true }),
  ).toBeVisible()
  await expect(
    screen.getByText('Supply 100', { exact: true }),
  ).toBeVisible()

  const tiles = await readStatTiles(browser)
  expect(
    tiles,
    `rendered identity bar: ${JSON.stringify(tiles)}`,
  ).toEqual({
    Owned: { value: '16', secondary: '16 tokens', title: 'Ranked 16/16' },
    Best: { value: '#5', secondary: 'Epic', title: '' },
    Floor: { value: '8 ETH', secondary: '≈ $16,000', title: '0.5 ETH' },
    Wallets: { value: '1', secondary: '1 scanned', title: '' },
  })
})

test('a partial rarity answer marks omitted tokens missing and reports them in a toast', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Portfolio Missing')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 4),
  })
  await mockRankBatch(browser, { omit: ['3', '4'] })
  await mockFloorStats(browser)
  await mockPrice(browser, { price: 2_000 })

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(screen.getByText('Not found', { exact: true })).toHaveCount(2)
  await expect(
    browser
      .locator('[data-sonner-toast]')
      .filter({ hasText: '2 tokens could not be ranked — Not found' }),
  ).toBeVisible()
})

test('a failed rarity answer marks tokens unavailable and reports the failure in a toast', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Portfolio Rarity Failure')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 2),
  })
  await mockRankBatch(browser, {
    respond: () => ({
      status: 500,
      body: { errors: ['Rarity service unavailable'] },
    }),
  })
  await mockFloorStats(browser)
  await mockPrice(browser, { price: 2_000 })

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(screen.getByText('Unavailable', { exact: true })).toHaveCount(2)
  await expect(
    browser
      .locator('[data-sonner-toast]')
      .filter({
        hasText: '2 tokens could not be ranked — Rarity service unavailable',
      }),
  ).toBeVisible()
})

test('a Scatter collection URL is refused without a provider request', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Portfolio Scatter')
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
    }),
  })

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  // The header's live region repeats the sentence for a screen reader, so the
  // message the operator reads is queried on its own element.
  const refusal = browser.locator('td').filter({ hasText: SCATTER_REFUSAL })

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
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

  expect(collection.count).toBe(0)
})

async function openBulkSellHandoff(options: {
  app: WebApp
  browser: Browser
  screen: Screen
}): Promise<void> {
  const { app, browser, screen } = options
  const folder = walletFolder('Portfolio Handoff')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Collection',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsFixture([
      { contract: CONTRACT, identifier: '1', name: 'Mock #1' },
    ]),
  })
  await mockRankBatch(browser)
  await browser.route(
    new RegExp(`/api/v2/collections/${SLUG}/stats$`),
    async (route) => {
      await route.fulfill({
        status: 200,
        json: { total: { floor_price: 0.5, floor_price_symbol: 'ETH' } },
      })
    },
  )
  await mockPrice(browser, { price: 2_000 })

  await app.open('/portfolio')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/portfolio')

  await scanCollection({
    browser,
    screen,
    feature: 'portfolio',
    collection: SLUG,
    folder: folder.name,
  })
  await expect(
    screen.getByRole('row').filter({ hasText: /Mock #1[^0-9]/ }),
  ).toHaveCount(1)

  await screen.getByRole('checkbox', { name: 'Select token #1' }).click()
  await screen.getByRole('button', { name: 'Bulk sell' }).click()
}

test('Bulk sell opens the bulk sell page', async ({ app, browser, screen }) => {
  await openBulkSellHandoff({ app, browser, screen })
  await expect(browser).toHaveURL('/bulk-sell')
})

test('Bulk sell pre-fills the collection URL', async ({
  app,
  browser,
  screen,
}) => {
  await openBulkSellHandoff({ app, browser, screen })
  await browser.waitForURL('/bulk-sell')
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveValue(SLUG)
})
