import { test } from '@e2e-dev/web'
import type { Browser, WebApp } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { Screen } from 'e2e'
import {
  mintWallets,
  openseaConnection,
  walletFolder,
  walletRow,
} from '../support/data'
import { readVeloxRows } from '../support/db'
import { dropFixture } from '../support/fixtures/drop'
import { mockScatterNetwork } from '../support/mint'
import {
  guardOpenSeaHost,
  mockAuth,
  mockCollection,
  mockDrop,
  mockEligibility,
} from '../support/opensea'
import { seedVelox } from '../support/seed'
import type { FolderRow, Seed, WalletRow } from '../support/seed'

const SLUG = 'mock-drop'
const COLLECTION_URL = `https://opensea.io/collection/${SLUG}`
const CONTRACT = '0x00000000000000000000000000000000000000aa'
const AUTH_TOKEN = 'e2e-eligibility-token'

// The drop reports an undashed id while eligibility reports the dashed form;
// the app matches the two after removing the dashes.
const STAGE_ID = '01234567-89ab-cdef-0123-456789abcdef'
const SECOND_STAGE_ID = 'fedcba98-7654-3210-fedc-ba9876543210'
const TOKEN_A = 'eligibility-token-a'
const TOKEN_B = 'eligibility-token-b'

type StoredSnapshot = {
  id: string
  createdAt: number
  slug: string
  marketplace: string
  chainName: string
  drop: { name: string; source?: string }
  stageColumns: { uuid: string; label: string }[]
  rows: {
    walletId: string
    label: string
    address: string
    stages: {
      stageUuid: string
      label: string
      eligible: boolean
      maxMintable: string
      priceWei: string
    }[]
    error?: string
  }[]
}

function storedSummary(snapshot: StoredSnapshot) {
  return {
    slug: snapshot.slug,
    marketplace: snapshot.marketplace,
    chainName: snapshot.chainName,
    source: snapshot.drop.source,
    stageColumns: snapshot.stageColumns,
    rows: Object.fromEntries(
      snapshot.rows.map((row) => [
        row.address,
        {
          walletId: row.walletId,
          label: row.label,
          stages: row.stages.map((stage) => ({
            stageUuid: stage.stageUuid,
            label: stage.label,
            eligible: stage.eligible,
            maxMintable: stage.maxMintable,
            priceWei: stage.priceWei,
          })),
        },
      ]),
    ),
  }
}

async function checkOpenSeaCollection(
  browser: Browser,
  screen: Screen,
  folder: FolderRow,
): Promise<void> {
  await screen
    .getByLabel('Collection URL or slug (OpenSea / Scatter)')
    .fill(COLLECTION_URL)
  await screen.getByRole('button', { name: /Select wallets/ }).click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')
  await screen.getByRole('button', { name: 'Check' }).click()
}

async function openEligibilityWith(
  app: WebApp,
  browser: Browser,
  seed: Seed,
): Promise<void> {
  await app.open('/mint/eligibility')
  await seedVelox(browser, seed)
  await app.open('/mint/eligibility')
}

async function checkScatterCollection(
  browser: Browser,
  screen: Screen,
  options: { slug: string; folder: FolderRow },
): Promise<void> {
  await screen
    .getByLabel('Collection URL or slug (OpenSea / Scatter)')
    .fill(`https://scatter.art/c/${options.slug}`)
  await screen.getByRole('button', { name: /Select wallets/ }).click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${options.folder.name}` })
    .click()
  await browser.keyboard.press('Escape')
  await screen.getByRole('button', { name: 'Check' }).click()
}

/** Aborts each matching request and counts it, so an unexpected call cannot reach the network. */
async function abortAndCountRequests(
  browser: Browser,
  pattern: string,
): Promise<() => number> {
  let count = 0
  await browser.route(pattern, async (route) => {
    count += 1
    await route.abort()
  })
  return () => count
}

/** A stored snapshot; omitting `source` writes the pre-Scatter shape with no `drop.source`. */
function snapshotRecord(options: {
  id: string
  marketplace: string
  name: string
  createdAt: number
  wallet: WalletRow
  source?: string
}) {
  const uuid = STAGE_ID.replaceAll('-', '')
  return {
    id: options.id,
    createdAt: options.createdAt,
    slug: SLUG,
    marketplace: options.marketplace,
    chainName: 'Robinhood',
    drop: {
      ...(options.source === undefined ? {} : { source: options.source }),
      slug: SLUG,
      name: options.name,
      chain: 'robinhood',
      contractAddress: CONTRACT,
      dropType: 'seadrop_v1_erc721',
      isMinting: true,
      maxSupply: '100',
      totalSupply: '1',
      activeStage: null,
      nextStage: null,
      stages: [
        {
          uuid,
          stageType: 'public',
          label: 'Public',
          priceWei: '0',
          maxPerWallet: '1',
          startTime: '',
          endTime: '',
        },
      ],
    },
    imageUrl: '',
    stageColumns: [{ uuid, label: 'Public' }],
    rows: [
      {
        walletId: options.wallet.id,
        label: options.wallet.label,
        address: options.wallet.address,
        stages: [
          {
            stageUuid: uuid,
            label: 'Public',
            eligible: true,
            maxMintable: '1',
            priceWei: '0',
          },
        ],
      },
    ],
  }
}

/** One wallet of the selected snapshot's detail list, anchored on its address. */
function snapshotRow(browser: Browser, address: string) {
  return browser.locator(
    `xpath=//span[normalize-space()="${address}"]/ancestor::li[1]`
  )
}

function pickWallets(count: number, folderId: string): WalletRow[] {
  const wallets = mintWallets(count, folderId)
  if (wallets.length !== count) {
    throw new Error(`mintWallets(${count}) returned ${wallets.length}`)
  }
  return wallets
}

test('an eligible wallet renders and saves a snapshot', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility')
  const [wallet] = mintWallets(1, folder.id)
  const drop = dropFixture({
    slug: SLUG,
    contract: CONTRACT,
    totalSupply: '1',
    stages: [
      {
        uuid: STAGE_ID.replaceAll('-', ''),
        label: 'Public',
        maxPerWallet: '1',
        startTime: '2026-01-01T00:00:00.000Z',
        endTime: '2026-01-02T00:00:00.000Z',
      },
    ],
  })

  await guardOpenSeaHost(browser)
  const drops = await mockDrop(browser, { slug: SLUG, body: drop })
  const collection = await mockCollection(browser, {
    slug: SLUG,
    body: {
      collection: SLUG,
      name: 'Mock Drop',
      image_url: '',
      contracts: [{ address: CONTRACT, chain: 'robinhood' }],
      total_supply: 1,
    },
  })
  const eligibility = await mockEligibility(browser, {
    slug: SLUG,
    token: AUTH_TOKEN,
    body: {
      stages: [
        {
          stage_uuid: STAGE_ID,
          is_eligible: true,
          max_total_mintable_by_wallet: '1',
          price: '0',
        },
      ],
    },
  })
  const auth = await mockAuth(browser, { token: AUTH_TOKEN })

  await app.open('/mint/eligibility')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/mint/eligibility')

  await expect(screen.getByText('Select at least one wallet')).toBeVisible()

  await screen
    .getByLabel('Collection URL or slug (OpenSea / Scatter)')
    .fill(COLLECTION_URL)
  await screen.getByRole('button', { name: /Select wallets/ }).click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')

  await screen.getByRole('button', { name: 'Check' }).click()

  // One header row plus exactly one result row, whose stage cell is Eligible.
  await expect(screen.getByRole('row')).toHaveCount(2)
  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row).toHaveCount(1)
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible()

  await screen.getByRole('button', { name: 'Save snapshot' }).click()
  await screen.getByRole('tab', { name: 'Snapshots' }).click()

  await expect(browser.locator('[data-snapshot-id]')).toHaveCount(1)
  await expect(screen.getByRole('button', { name: 'Refresh' })).toHaveCount(1)

  const uuid = STAGE_ID.replaceAll('-', '')
  const stored = await readVeloxRows<StoredSnapshot>(browser, 'snapshots')
  expect(
    stored.map(storedSummary),
    `stored snapshots: ${JSON.stringify(stored)}`,
  ).toEqual([
    {
      slug: SLUG,
      marketplace: 'OpenSea',
      chainName: 'Robinhood Chain',
      source: 'opensea',
      stageColumns: [{ uuid, label: 'Public' }],
      rows: {
        [wallet.address]: {
          walletId: wallet.id,
          label: wallet.label,
          stages: [
            {
              stageUuid: uuid,
              label: 'Public',
              eligible: true,
              maxMintable: '1',
              priceWei: '0',
            },
          ],
        },
      },
    },
  ])

  // A reload reads the saved snapshot back from storage and renders its detail.
  await app.open('/mint/eligibility')
  await screen.getByRole('tab', { name: 'Snapshot' }).click()
  await browser.locator('[data-snapshot-id]').click()
  await expect(screen.getByText('Mock Drop', { exact: true })).toBeVisible()
  await expect(screen.getByText('OpenSea', { exact: true })).toBeVisible()
  await expect(
    screen.getByText('Robinhood Chain', { exact: true }),
  ).toBeVisible()
  await expect(
    screen.getByRole('columnheader', { name: 'Public' }),
  ).toBeVisible()
  await expect(
    screen
      .getByRole('row')
      .filter({ hasText: wallet.address })
      .getByText('Eligible', { exact: true }),
  ).toBeVisible()

  expect(collection.count).toBe(1)
  expect(drops.count).toBe(1)
  expect(eligibility.count).toBe(1)
  expect(auth.nonce.count).toBe(1)
  expect(auth.token.count).toBe(1)
})

test('page state survives a round trip while the check is running', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Keep')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const drop = dropFixture({
    slug: SLUG,
    contract: CONTRACT,
    totalSupply: '1',
    stages: [
      {
        uuid: STAGE_ID.replaceAll('-', ''),
        label: 'Public',
        maxPerWallet: '1',
        startTime: '2026-01-01T00:00:00.000Z',
        endTime: '2026-01-02T00:00:00.000Z',
      },
    ],
  })

  await guardOpenSeaHost(browser)
  await mockDrop(browser, { slug: SLUG, body: drop })
  await mockCollection(browser, {
    slug: SLUG,
    body: {
      collection: SLUG,
      name: 'Mock Drop',
      image_url: '',
      contracts: [{ address: CONTRACT, chain: 'robinhood' }],
      total_supply: 1,
    },
  })
  await mockAuth(browser, { token: AUTH_TOKEN })

  // Holds the eligibility answer, so the check is still running while the
  // operator visits another page.
  const released = Promise.withResolvers<void>()
  await browser.route(
    new RegExp(`/api/v2/drops/${SLUG}/eligibility$`),
    async (route) => {
      await released.promise
      await route.fulfill({
        status: 200,
        json: {
          stages: [
            {
              stage_uuid: STAGE_ID,
              is_eligible: true,
              max_total_mintable_by_wallet: '1',
              price: '0',
            },
          ],
        },
      })
    },
  )

  await app.open('/mint/eligibility')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/mint/eligibility')

  await screen.getByLabel('Collection URL or slug (OpenSea / Scatter)').fill(COLLECTION_URL)
  await screen.getByRole('button', { name: /Select wallets/ }).click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(screen.getByRole('button', { name: /Check/ })).toBeDisabled()

  await browser.locator('a[href="/settings"]').first().click()
  await expect(
    screen.getByLabel('Collection URL or slug (OpenSea / Scatter)'),
  ).toHaveCount(0)
  await browser.locator('a[href="/mint/eligibility"]').first().click()
  await expect(browser).toHaveURL('/mint/eligibility')

  await expect(
    screen.getByLabel('Collection URL or slug (OpenSea / Scatter)'),
  ).toHaveValue(COLLECTION_URL)
  await expect(
    screen.getByRole('button', { name: /Select wallets/ }),
  ).toHaveText('Select wallets (1 selected)')
  await expect(screen.getByRole('button', { name: /Check/ })).toBeDisabled()

  released.resolve()
  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible()

  await browser.locator('a[href="/settings"]').first().click()
  await browser.locator('a[href="/mint/eligibility"]').first().click()

  await expect(
    screen.getByLabel('Collection URL or slug (OpenSea / Scatter)'),
  ).toHaveValue(COLLECTION_URL)
  await expect(
    screen.getByRole('button', { name: /Select wallets/ }),
  ).toHaveText('Select wallets (1 selected)')
  await expect(
    screen.getByRole('row').filter({ hasText: wallet.address }),
  ).toContainText('Eligible')
})

test('a Scatter URL produces Scatter rows instead of an OpenSea read', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Scatter')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  const calls = await mockScatterNetwork({
    browser,
    slug: 'scatter-eligibility',
    lists: [
      {
        id: 'friends',
        name: 'Friends Discount',
        currencySymbol: 'USDC',
        decimals: 6,
      },
    ],
  })

  await app.open('/mint/eligibility')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await app.open('/mint/eligibility')

  await screen
    .getByLabel('Collection URL or slug (OpenSea / Scatter)')
    .fill('https://scatter.art/c/scatter-eligibility')
  await screen.getByRole('button', { name: /Select wallets/ }).click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  // The label comes from the source that answered, not from the OpenSea reader.
  await expect(screen.getByText('Scatter', { exact: true })).toBeVisible()

  expect(calls.collections).toEqual(['scatter-eligibility'])
  // One bare read builds the public columns; the second read asks what this wallet
  // can enter, which is the only answer eligibility can come from.
  expect(calls.lists.map((call) => call.minter)).toEqual([null, wallet.address])
  // The eligibility tab has no selected list and no token ID field, so it must not
  // ask for a mint build.
  expect(calls.mintBodies).toHaveLength(0)
})

test('a private list one wallet can enter becomes a column every row answers', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Union')
  const [first, second, third] = pickWallets(3, folder.id)
  if (!first || !second || !third) throw new Error('three wallets required')

  // The address is the identity the API sees, so a second record for one address
  // must spend one read and produce one row.
  const duplicate = walletRow({
    label: 'union-duplicate',
    privateKey: first.privateKey,
    folderId: folder.id,
  })
  const now = Date.now()

  await guardOpenSeaHost(browser)
  const calls = await mockScatterNetwork({
    browser,
    slug: 'scatter-union',
    lists: [
      {
        id: 'public',
        name: 'Public',
        startTime: new Date(now).toISOString(),
      },
      {
        id: 'friends',
        name: 'Friends Discount',
        private: true,
        startTime: new Date(now - 90_000).toISOString(),
      },
      {
        id: 'vip',
        name: 'VIP',
        private: true,
        startTime: new Date(now - 30_000).toISOString(),
      },
    ],
    eligible: (minter) => {
      const address = (minter ?? '').toLowerCase()
      if (address === first.address.toLowerCase()) return ['friends']
      if (address === third.address.toLowerCase()) return ['vip']
      return []
    },
  })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [first, duplicate, second, third],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkScatterCollection(browser, screen, {
    slug: 'scatter-union',
    folder,
  })

  const firstRow = screen.getByRole('row').filter({ hasText: first.address })
  await expect(firstRow.getByText('Eligible', { exact: true })).toHaveCount(2, {
    timeout: 60_000,
  })
  // One header plus one row per unique address, not per record.
  await expect(screen.getByRole('row')).toHaveCount(4)

  // The public stage starts after both private lists, so it sits at the far
  // right. OpenSea and Scatter share that start-time order.
  const stageHeaders = ['Friends Discount', 'VIP', 'Public']
  const expectedHeaders = ['#', 'Wallet Profile', 'Address', ...stageHeaders]
  const headers = await Promise.all(
    (await screen.getByRole('columnheader').all()).map((header) =>
      header.textContent(),
    ),
  )
  expect(headers).toEqual(expectedHeaders)

  const ledger = [
    { wallet: first, eligible: 2, missing: 1 },
    { wallet: second, eligible: 1, missing: 2 },
    { wallet: third, eligible: 2, missing: 1 },
  ]
  for (const entry of ledger) {
    const row = screen.getByRole('row').filter({ hasText: entry.wallet.address })
    await expect(row).toHaveCount(1)
    await expect(row.getByText('Eligible', { exact: true })).toHaveCount(
      entry.eligible,
    )
    await expect(row.getByText('Not eligible', { exact: true })).toHaveCount(
      entry.missing,
    )
    // A checked row answered for every column; a dash would mean it did not.
    await expect(row.getByText('—')).toHaveCount(0)
  }
  await expect(screen.getByText('Blocked')).toHaveCount(0)

  expect(calls.collections).toEqual(['scatter-union'])
  const walletReads = calls.lists.filter((call) => call.minter !== null)
  expect(calls.lists.filter((call) => call.minter === null)).toHaveLength(1)
  expect(walletReads.map((call) => (call.minter ?? '').toLowerCase()).sort()).toEqual(
    [first, second, third]
      .map((wallet) => wallet.address.toLowerCase())
      .sort(),
  )
  const gaps = walletReads
    .slice(1)
    .map((call, index) => call.at - walletReads[index].at)
  expect(gaps.every((gap) => gap >= 200)).toBe(true)
})

test('one wallet failing mid-run leaves the other rows checked', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Failure')
  const [first, second, third] = pickWallets(3, folder.id)
  if (!first || !second || !third) throw new Error('three wallets required')

  await guardOpenSeaHost(browser)
  const calls = await mockScatterNetwork({
    browser,
    slug: 'scatter-failure',
    lists: [{ id: 'public', name: 'Public' }],
    failMinters: [second.address],
  })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [first, second, third],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkScatterCollection(browser, screen, {
    slug: 'scatter-failure',
    folder,
  })

  const failedRow = screen.getByRole('row').filter({ hasText: second.address })
  await expect(failedRow.getByText('Scatter list read failed')).toBeVisible({
    timeout: 60_000,
  })
  // A failed read earns no verdict, so the row never claims ineligibility.
  await expect(failedRow.getByText('Eligible', { exact: true })).toHaveCount(0)
  await expect(failedRow.getByText('Not eligible', { exact: true })).toHaveCount(0)

  for (const wallet of [first, third]) {
    await expect(
      screen
        .getByRole('row')
        .filter({ hasText: wallet.address })
        .getByText('Eligible', { exact: true }),
    ).toBeVisible()
  }

  expect(calls.collections).toHaveLength(1)
  // The third wallet was read after the second one failed.
  expect(calls.lists.filter((call) => call.minter !== null)).toHaveLength(3)
})

test('a saved Scatter snapshot reloads and refreshes through Scatter', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Refresh')
  const [first, second] = pickWallets(2, folder.id)
  if (!first || !second) throw new Error('two wallets required')

  // The mock reads this map on every list call, so a refresh sees the new grant.
  const grants = new Map<string, string[]>([
    [first.address.toLowerCase(), ['friends']],
  ])

  await guardOpenSeaHost(browser)
  const calls = await mockScatterNetwork({
    browser,
    slug: 'scatter-refresh',
    lists: [
      { id: 'public', name: 'Public' },
      { id: 'friends', name: 'Friends Discount', private: true },
    ],
    eligible: (minter) => grants.get((minter ?? '').toLowerCase()) ?? [],
  })
  const openSeaRequests = await abortAndCountRequests(
    browser,
    '**/api.opensea.io/**',
  )

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [first, second],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkScatterCollection(browser, screen, {
    slug: 'scatter-refresh',
    folder,
  })

  await expect(
    screen
      .getByRole('row')
      .filter({ hasText: first.address })
      .getByText('Eligible', { exact: true }),
  ).toHaveCount(2, { timeout: 60_000 })
  await screen.getByRole('button', { name: 'Save snapshot' }).click()

  await app.open('/mint/eligibility')
  await screen.getByRole('tab', { name: 'Snapshots' }).click()
  await expect(browser.locator('[data-snapshot-id]')).toHaveCount(1)
  await browser.locator('[data-snapshot-id]').click()

  const priceWei = '10000000000000000'
  const stored = await readVeloxRows<StoredSnapshot>(browser, 'snapshots')
  expect(
    stored.map(storedSummary),
    `stored snapshots: ${JSON.stringify(stored)}`,
  ).toEqual([
    {
      slug: 'scatter-refresh',
      marketplace: 'Scatter',
      chainName: 'Robinhood Chain',
      source: 'scatter',
      stageColumns: [
        { uuid: 'public', label: 'Public' },
        { uuid: 'friends', label: 'Friends Discount' },
      ],
      rows: {
        [first.address]: {
          walletId: first.id,
          label: first.label,
          stages: [
            {
              stageUuid: 'public',
              label: 'Public',
              eligible: true,
              maxMintable: '1',
              priceWei,
            },
            {
              stageUuid: 'friends',
              label: 'Friends Discount',
              eligible: true,
              maxMintable: '1',
              priceWei,
            },
          ],
        },
        [second.address]: {
          walletId: second.id,
          label: second.label,
          stages: [
            {
              stageUuid: 'public',
              label: 'Public',
              eligible: true,
              maxMintable: '1',
              priceWei,
            },
            {
              stageUuid: 'friends',
              label: 'Friends Discount',
              eligible: false,
              maxMintable: '0',
              priceWei,
            },
          ],
        },
      },
    },
  ])

  await expect(browser.locator('[data-snapshot-id]')).toContainText('Scatter')
  await expect(
    snapshotRow(browser, first.address),
  ).toContainText('Friends Discount: Eligible')
  await expect(
    snapshotRow(browser, second.address),
  ).toContainText('Friends Discount: Not eligible')

  grants.set(second.address.toLowerCase(), ['friends'])
  await screen.getByRole('button', { name: 'Refresh' }).click()
  await expect(
    screen.getByRole('button', { name: 'Refresh' }),
  ).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })

  await expect(
    snapshotRow(browser, second.address),
  ).toContainText('Friends Discount: Eligible')
  await expect(screen.getByRole('alert')).toHaveCount(0)
  await expect(browser.locator('[data-snapshot-id]')).toContainText('Scatter')

  expect(openSeaRequests()).toBe(0)
  expect(calls.collections).toHaveLength(2)
  expect(calls.lists.filter((call) => call.minter === null)).toHaveLength(2)
  expect(calls.lists.filter((call) => call.minter !== null)).toHaveLength(4)
})

test('a Scatter collection on an unsignable chain refuses before any wallet read', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Polygon')
  const [wallet] = pickWallets(1, folder.id)
  if (!wallet) throw new Error('one wallet required')

  await guardOpenSeaHost(browser)
  const calls = await mockScatterNetwork({
    browser,
    slug: 'scatter-polygon',
    chainId: 137,
    lists: [{ id: 'public', name: 'Public' }],
  })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkScatterCollection(browser, screen, {
    slug: 'scatter-polygon',
    folder,
  })

  await expect(screen.getByText(/Polygon \(chain 137\)/)).toBeVisible({
    timeout: 60_000,
  })
  await expect(screen.getByText(/cannot sign for/)).toBeVisible()

  expect(calls.collections).toEqual(['scatter-polygon'])
  expect(calls.lists).toHaveLength(0)
})

test('a snapshot written before the source was recorded refreshes through OpenSea', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Legacy')
  const [wallet] = pickWallets(1, folder.id)
  if (!wallet) throw new Error('one wallet required')

  const scatterRequests = await abortAndCountRequests(
    browser,
    '**/api.scatter.art/**',
  )
  await guardOpenSeaHost(browser)
  const drops = await mockDrop(browser, {
    slug: SLUG,
    body: dropFixture({
      slug: SLUG,
      contract: CONTRACT,
      name: 'Legacy Drop',
      stages: [
        {
          uuid: STAGE_ID.replaceAll('-', ''),
          label: 'Public',
          maxPerWallet: '1',
          startTime: '2026-01-01T00:00:00.000Z',
          endTime: '2026-01-02T00:00:00.000Z',
        },
      ],
    }),
  })
  const collection = await mockCollection(browser, {
    slug: SLUG,
    body: {
      collection: SLUG,
      name: 'Legacy Drop',
      image_url: '',
      contracts: [{ address: CONTRACT, chain: 'robinhood' }],
      total_supply: 1,
    },
  })
  const eligibility = await mockEligibility(browser, {
    slug: SLUG,
    token: AUTH_TOKEN,
    body: {
      stages: [
        {
          stage_uuid: STAGE_ID,
          is_eligible: true,
          max_total_mintable_by_wallet: '1',
          price: '0',
        },
      ],
    },
  })
  const auth = await mockAuth(browser, { token: AUTH_TOKEN })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
    snapshots: [
      snapshotRecord({
        id: 'legacy-opensea',
        marketplace: 'OpenSea',
        name: 'OpenSea Legacy',
        createdAt: 1_760_000_000_000,
        wallet,
      }),
      snapshotRecord({
        id: 'legacy-scatter',
        marketplace: 'Scatter',
        name: 'Scatter Legacy',
        createdAt: 1_760_000_001_000,
        wallet,
      }),
    ],
  })
  await screen.getByRole('tab', { name: 'Snapshots' }).click()

  // Both records load with the label and the row they were written with.
  await expect(browser.locator('[data-snapshot-id]')).toHaveCount(2)
  await expect(
    browser.locator('[data-snapshot-id="legacy-opensea"]'),
  ).toContainText('OpenSea')
  await expect(
    browser.locator('[data-snapshot-id="legacy-scatter"]'),
  ).toContainText('Scatter')

  await browser.locator('[data-snapshot-id="legacy-opensea"]').click()
  await expect(screen.getByText(wallet.address)).toBeVisible()
  await expect(snapshotRow(browser, wallet.address)).toContainText(
    'Public: Eligible',
  )
  await screen.getByRole('button', { name: 'Refresh' }).click()
  await expect(
    screen.getByRole('button', { name: 'Refresh' }),
  ).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })

  expect(drops.count).toBe(1)
  expect(collection.count).toBe(1)
  expect(eligibility.count).toBe(1)
  expect(auth.nonce.count).toBe(1)
  expect(auth.token.count).toBe(1)
  expect(scatterRequests()).toBe(0)
  await expect(screen.getByRole('alert')).toHaveCount(0)

  // A reload clears the cached sign-in token, so the second refresh signs in again
  // and every OpenSea endpoint has answered twice.
  await app.open('/mint/eligibility')
  await screen.getByRole('tab', { name: 'Snapshots' }).click()
  await browser.locator('[data-snapshot-id="legacy-scatter"]').click()
  await expect(
    browser.locator('[data-snapshot-id="legacy-scatter"]'),
  ).toContainText('Scatter')
  await screen.getByRole('button', { name: 'Refresh' }).click()
  await expect(
    screen.getByRole('button', { name: 'Refresh' }),
  ).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })

  expect(drops.count).toBe(2)
  expect(collection.count).toBe(2)
  expect(eligibility.count).toBe(2)
  expect(auth.nonce.count).toBe(2)
  expect(auth.token.count).toBe(2)
  expect(scatterRequests()).toBe(0)
  await expect(screen.getByRole('alert')).toHaveCount(0)
  // OpenSea answered, so the record's old Scatter label is corrected.
  await expect(
    browser.locator('[data-snapshot-id="legacy-scatter"]'),
  ).toContainText('OpenSea')
})

test('Send to Mint hands the collection and wallets to Mint Tasks', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Handoff')
  const [wallet] = pickWallets(1, folder.id)
  if (!wallet) throw new Error('one wallet required')
  const COLLECTION = 'https://scatter.art/c/scatter-handoff'

  await mockScatterNetwork({
    browser,
    slug: 'scatter-handoff',
    lists: [{ id: 'public', name: 'Public' }],
    eligible: () => ['public'],
  })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkScatterCollection(browser, screen, {
    slug: 'scatter-handoff',
    folder,
  })
  await expect(
    screen
      .getByRole('row')
      .filter({ hasText: wallet.address })
      .getByText('Eligible', { exact: true }),
  ).toBeVisible({ timeout: 60_000 })

  await screen.getByRole('button', { name: 'Send 1 to Mint' }).click()

  await expect(browser).toHaveURL('/mint/tasks')
  await expect(
    screen.getByLabel('Collection URL or slug (OpenSea / Scatter)'),
  ).toHaveValue(COLLECTION)
})

test('a 401 eligibility answer signs in again and retries the check', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Token Retry')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const drop = dropFixture({
    slug: SLUG,
    contract: CONTRACT,
    totalSupply: '1',
    stages: [
      {
        uuid: STAGE_ID.replaceAll('-', ''),
        label: 'Public',
        maxPerWallet: '1',
        startTime: '2026-01-01T00:00:00.000Z',
        endTime: '2026-01-02T00:00:00.000Z',
      },
      {
        uuid: SECOND_STAGE_ID.replaceAll('-', ''),
        label: 'VIP',
        maxPerWallet: '1',
        startTime: '2026-01-02T00:00:00.000Z',
        endTime: '2026-01-03T00:00:00.000Z',
      },
    ],
  })

  await guardOpenSeaHost(browser)
  await mockDrop(browser, { slug: SLUG, body: drop })
  await mockCollection(browser, {
    slug: SLUG,
    body: {
      collection: SLUG,
      name: 'Mock Drop',
      image_url: '',
      contracts: [{ address: CONTRACT, chain: 'robinhood' }],
      total_supply: 1,
    },
  })

  let nonceCalls = 0
  let tokenCalls = 0
  await browser.route(/\/api\/auth\/nonce$/, async (route) => {
    nonceCalls += 1
    await route.fulfill({
      status: 200,
      json: { message: 'velox deterministic sign-in' },
    })
  })
  await browser.route(/\/api\/auth\/token$/, async (route) => {
    tokenCalls += 1
    await route.fulfill({
      status: 200,
      json: {
        token: tokenCalls === 1 ? TOKEN_A : TOKEN_B,
        expiresAt: Date.now() + 3_600_000,
      },
    })
  })

  const eligibilityLog: { authorization: string; status: number }[] = []
  await browser.route(
    new RegExp(`/api/v2/drops/${SLUG}/eligibility$`),
    async (route) => {
      const authorization = route.request.headers.authorization ?? ''
      if (authorization === `Bearer ${TOKEN_B}`) {
        eligibilityLog.push({ authorization, status: 200 })
        await route.fulfill({
          status: 200,
          json: {
            stages: [
              {
                stage_uuid: STAGE_ID,
                is_eligible: true,
                max_total_mintable_by_wallet: '1',
                price: '0',
              },
              {
                stage_uuid: SECOND_STAGE_ID,
                is_eligible: true,
                max_total_mintable_by_wallet: '1',
                price: '0',
              },
            ],
          },
        })
        return
      }

      // The first check succeeds with the cached token; the next request
      // carrying it is refused so the client must sign in again.
      if (eligibilityLog.length === 0) {
        eligibilityLog.push({ authorization, status: 200 })
        await route.fulfill({
          status: 200,
          json: {
            stages: [
              {
                stage_uuid: STAGE_ID,
                is_eligible: true,
                max_total_mintable_by_wallet: '1',
                price: '0',
              },
            ],
          },
        })
        return
      }

      eligibilityLog.push({ authorization, status: 401 })
      await route.fulfill({ status: 401, json: { errors: ['unauthorized'] } })
    },
  )

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkOpenSeaCollection(browser, screen, folder)

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toHaveCount(1)
  await expect(row.getByText('Not eligible', { exact: true })).toHaveCount(1)

  await screen.getByRole('button', { name: 'Check' }).click()

  await expect(row.getByText('Eligible', { exact: true })).toHaveCount(2)
  await expect(row.getByText('Not eligible', { exact: true })).toHaveCount(0)
  await expect(screen.getByRole('row')).toHaveCount(2)

  expect(
    eligibilityLog,
    `eligibility requests: ${JSON.stringify(eligibilityLog)}`,
  ).toEqual([
    { authorization: `Bearer ${TOKEN_A}`, status: 200 },
    { authorization: `Bearer ${TOKEN_A}`, status: 401 },
    { authorization: `Bearer ${TOKEN_B}`, status: 200 },
  ])
  expect(
    { nonceCalls, tokenCalls },
    `auth calls: ${JSON.stringify({ nonceCalls, tokenCalls })}`,
  ).toEqual({ nonceCalls: 2, tokenCalls: 2 })
})

test('a drop with no stages and no eligible stages renders the fallback column', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility No Stages')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockDrop(browser, {
    slug: SLUG,
    body: dropFixture({
      slug: SLUG,
      contract: CONTRACT,
      totalSupply: '1',
      stages: [],
    }),
  })
  await mockCollection(browser, {
    slug: SLUG,
    body: {
      collection: SLUG,
      name: 'Mock Drop',
      image_url: '',
      contracts: [{ address: CONTRACT, chain: 'robinhood' }],
      total_supply: 1,
    },
  })
  await mockEligibility(browser, {
    slug: SLUG,
    token: AUTH_TOKEN,
    body: { stages: [] },
  })
  await mockAuth(browser, { token: AUTH_TOKEN })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkOpenSeaCollection(browser, screen, folder)

  await expect(
    screen.getByRole('columnheader', { name: 'Mint Stage' }),
  ).toBeVisible()
  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row).toHaveCount(1)
  expect(
    await row.getByRole('cell').allTextContents(),
    `row cells for ${wallet.address}`,
  ).toEqual(['1', wallet.label, wallet.address, '—'])
})

test('a drop with no stages builds its columns from the eligibility answer', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Stages From Answer')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)
  await mockDrop(browser, {
    slug: SLUG,
    body: dropFixture({
      slug: SLUG,
      contract: CONTRACT,
      totalSupply: '1',
      stages: [],
    }),
  })
  await mockCollection(browser, {
    slug: SLUG,
    body: {
      collection: SLUG,
      name: 'Mock Drop',
      image_url: '',
      contracts: [{ address: CONTRACT, chain: 'robinhood' }],
      total_supply: 1,
    },
  })
  await mockEligibility(browser, {
    slug: SLUG,
    token: AUTH_TOKEN,
    body: {
      stages: [
        {
          stage_uuid: STAGE_ID,
          is_eligible: true,
          max_total_mintable_by_wallet: '2',
          price: '0',
        },
      ],
    },
  })
  await mockAuth(browser, { token: AUTH_TOKEN })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
  })
  await checkOpenSeaCollection(browser, screen, folder)

  await expect(
    screen.getByRole('columnheader', { name: STAGE_ID }),
  ).toBeVisible()
  await expect(
    screen.getByRole('columnheader', { name: 'Mint Stage' }),
  ).toHaveCount(0)
  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row).toHaveCount(1)
  expect(
    await row.getByRole('cell').allTextContents(),
    `row cells for ${wallet.address}`,
  ).toEqual(['1', wallet.label, wallet.address, 'Eligible'])
})

test('deleting a snapshot removes its card and its stored row', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Delete')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await guardOpenSeaHost(browser)

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
    snapshots: [
      snapshotRecord({
        id: 'delete-me',
        marketplace: 'OpenSea',
        name: 'Doomed Drop',
        createdAt: 1_760_000_000_000,
        wallet,
        source: 'opensea',
      }),
    ],
  })
  await screen.getByRole('tab', { name: 'Snapshot' }).click()
  await expect(browser.locator('[data-snapshot-id]')).toHaveCount(1)

  await screen
    .getByRole('button', { name: 'Delete Doomed Drop snapshot' })
    .click()

  await expect(browser.locator('[data-snapshot-id]')).toHaveCount(0)
  await expect(
    screen.getByText('No snapshots yet', { exact: true }),
  ).toBeVisible()
  expect(
    await readVeloxRows(browser, 'snapshots'),
    'stored snapshots after delete',
  ).toEqual([])
})

test('a refresh failure leaves the saved snapshot and its rows unchanged', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Eligibility Refresh Failure')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  const drop = dropFixture({
    slug: SLUG,
    contract: CONTRACT,
    totalSupply: '1',
    stages: [
      {
        uuid: STAGE_ID.replaceAll('-', ''),
        label: 'Public',
        maxPerWallet: '1',
        startTime: '2026-01-01T00:00:00.000Z',
        endTime: '2026-01-02T00:00:00.000Z',
      },
    ],
  })

  await guardOpenSeaHost(browser)
  await mockDrop(browser, { slug: SLUG, body: drop })
  await mockCollection(browser, {
    slug: SLUG,
    body: {
      collection: SLUG,
      name: 'Mock Drop',
      image_url: '',
      contracts: [{ address: CONTRACT, chain: 'robinhood' }],
      total_supply: 1,
    },
  })
  await browser.route(
    new RegExp(`/api/v2/drops/${SLUG}/eligibility$`),
    async (route) => {
      await route.fulfill({
        status: 500,
        json: { errors: ['Eligibility service unavailable'] },
      })
    },
  )
  await mockAuth(browser, { token: AUTH_TOKEN })

  await openEligibilityWith(app, browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [openseaConnection('deterministic-key')],
    snapshots: [
      snapshotRecord({
        id: 'refresh-failure',
        marketplace: 'OpenSea',
        name: 'Refresh Failure',
        createdAt: 1_760_000_000_000,
        wallet,
        source: 'opensea',
      }),
    ],
  })
  await screen.getByRole('tab', { name: 'Snapshot' }).click()
  await browser.locator('[data-snapshot-id="refresh-failure"]').click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row).toHaveCount(1)
  const storedBefore = await readVeloxRows<StoredSnapshot>(browser, 'snapshots')

  await screen.getByRole('button', { name: 'Refresh snapshot' }).click()

  await expect(screen.getByRole('alert')).toHaveText(
    '1 wallet could not be checked. Snapshot left unchanged.',
  )
  expect(
    await row.getByRole('cell').allTextContents(),
    `displayed row for ${wallet.address}`,
  ).toEqual(['1', wallet.label, wallet.address, 'Eligible'])
  expect(
    await readVeloxRows<StoredSnapshot>(browser, 'snapshots'),
    'stored snapshots after failed refresh',
  ).toEqual(storedBefore)
})
