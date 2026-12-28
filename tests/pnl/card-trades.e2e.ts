import { test } from '@e2e-dev/web'
import type { Browser } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { JsonValue } from 'e2e'
import {
  coinmarketcapConnection,
  mintWallets,
  openseaConnection,
  walletFolder,
} from '../support/data'
import { collectionFixture } from '../support/fixtures/collection'
import {
  PINNED_NOW,
  dayKey,
  pinBrowserDate,
  pnlRecordFixture,
} from '../support/fixtures/pnl'
import { guardOpenSeaHost, mockCollection } from '../support/opensea'
import { mockPrice } from '../support/price'
import { scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'
import {
  mockBlockscout,
  type ExplorerTransaction,
  type ExplorerTransfer,
} from './blockscout'

const SELLER = `0x${'a1'.repeat(20)}`
const BUYER = `0x${'b2'.repeat(20)}`
const TOKEN_PAYMENT_CONTRACT = `0x${'c3'.repeat(20)}`
const USDC = `0x${'d4'.repeat(20)}`
const ERC1155_CONTRACT = `0x${'e5'.repeat(20)}`
const WETH = '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73'

const BUY_HASH = `0x${'11'.repeat(32)}`
const SELL_HASH = `0x${'22'.repeat(32)}`
const UNIT_BUY_HASH = `0x${'33'.repeat(32)}`
const UNIT_SELL_HASH = `0x${'44'.repeat(32)}`

const ETH = 10n ** 18n

type StoredRecord = {
  contract: string
  createdAt: number
  netPnl: string
  ethPriceUsd: number | null
  truncated: boolean
  unpriced: boolean
  breakdown?: {
    v: number
    realized: string
    spent: string
    basis: string
    held: number
    sold: number
  }
}

function isStoredRecord(value: JsonValue): value is StoredRecord {
  if (typeof value !== 'object' || value === null) return false
  return (
    'contract' in value &&
    typeof value.contract === 'string' &&
    'breakdown' in value
  )
}

async function readPnlRecords(browser: Browser): Promise<StoredRecord[]> {
  const body = await browser.evaluate(async (): Promise<{ rows: JsonValue[] }> => {
    const opened = Promise.withResolvers<IDBDatabase>()
    const request = indexedDB.open('velox')
    request.onsuccess = () => opened.resolve(request.result)
    request.onerror = () => opened.reject(request.error)
    const db = await opened.promise
    try {
      const rows = Promise.withResolvers<JsonValue[]>()
      const all = db
        .transaction('pnl-records', 'readonly')
        .objectStore('pnl-records')
        .getAll()
      all.onsuccess = () => rows.resolve(all.result as JsonValue[])
      all.onerror = () => rows.reject(all.error)
      return { rows: await rows.promise }
    } finally {
      db.close()
    }
  })

  return body.rows.filter(isStoredRecord)
}

test('a sale paid in another token is left out instead of booked at zero', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('PnL Token Payment')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const address = wallet.address.toLowerCase()

  const bought: ExplorerTransfer = {
    hash: BUY_HASH,
    blockNumber: 100,
    from: SELLER,
    to: address,
    token: TOKEN_PAYMENT_CONTRACT,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const sold: ExplorerTransfer = {
    hash: SELL_HASH,
    blockNumber: 101,
    from: address,
    to: BUYER,
    token: TOKEN_PAYMENT_CONTRACT,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const usdcPayment: ExplorerTransfer = {
    hash: SELL_HASH,
    blockNumber: 101,
    from: BUYER,
    to: address,
    token: USDC,
    standard: 'ERC-20',
    units: 2_000_000_000,
    decimals: 6,
  }
  const transactions: Record<string, ExplorerTransaction> = {
    [BUY_HASH]: {
      hash: BUY_HASH,
      from: address,
      to: SELLER,
      value: ETH,
      transfers: [bought],
    },
    [SELL_HASH]: {
      hash: SELL_HASH,
      from: BUYER,
      to: TOKEN_PAYMENT_CONTRACT,
      transfers: [sold, usdcPayment],
    },
  }

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'token-payment-pnl',
    body: collectionFixture({
      slug: 'token-payment-pnl',
      name: 'Token Payment',
      contract: TOKEN_PAYMENT_CONTRACT,
    }),
  })
  await mockPrice(browser, { price: 2_000 })
  await mockBlockscout(browser, {
    // Newest first, the order the explorer lists them in.
    transfers: { [address]: [sold, bought] },
    transactions,
  })

  await app.open('/pnl/card')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [
      openseaConnection('deterministic-key'),
      coinmarketcapConnection('deterministic-key'),
    ],
  })
  await app.open('/pnl/card')
  await scanCollection({
    browser,
    screen,
    feature: 'pnl-card',
    collection: 'token-payment-pnl',
    folder: folder.name,
  })

  await expect(
    browser
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'Some trades are left out because their payment is unclear' }),
  ).toBeVisible()

  // The priced buy keeps a lot, so the check still saves a row; the USDC sale
  // must not turn it into a complete zero.
  await expect.poll(async () => (await readPnlRecords(browser)).length).toBe(1)
  const [stored] = await readPnlRecords(browser)
  if (stored === undefined) throw new Error('the card saved no record')

  expect(stored.unpriced, 'the USDC sale was booked as a priced trade').toBe(true)
  expect(stored.truncated).toBe(false)
  expect(stored.netPnl).toBe('0')
  expect(stored.breakdown).toEqual({
    v: 2,
    realized: '0',
    spent: ETH.toString(),
    basis: ETH.toString(),
    held: 1,
    sold: 0,
  })
})

test('a 1155 sale is priced per unit and marks every open unit', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('PnL Unit Sale')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const address = wallet.address.toLowerCase()

  const bought: ExplorerTransfer = {
    hash: UNIT_BUY_HASH,
    blockNumber: 200,
    from: SELLER,
    to: address,
    token: ERC1155_CONTRACT,
    standard: 'ERC-1155',
    tokenId: '7',
    units: 3,
  }
  const sold: ExplorerTransfer = {
    hash: UNIT_SELL_HASH,
    blockNumber: 201,
    from: address,
    to: BUYER,
    token: ERC1155_CONTRACT,
    standard: 'ERC-1155',
    tokenId: '7',
    units: 1,
  }
  const transactions: Record<string, ExplorerTransaction> = {
    [UNIT_BUY_HASH]: {
      hash: UNIT_BUY_HASH,
      from: address,
      to: SELLER,
      value: 3n * ETH,
      transfers: [bought],
    },
    [UNIT_SELL_HASH]: {
      hash: UNIT_SELL_HASH,
      from: BUYER,
      to: address,
      value: 2n * ETH,
      transfers: [sold],
    },
  }

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'unit-sale-pnl',
    body: collectionFixture({
      slug: 'unit-sale-pnl',
      name: 'Edition Sale',
      contract: ERC1155_CONTRACT,
    }),
  })
  await mockPrice(browser, { price: 2_000 })
  await mockBlockscout(browser, {
    transfers: { [address]: [sold, bought] },
    transactions,
  })

  await app.open('/pnl/card')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [
      openseaConnection('deterministic-key'),
      coinmarketcapConnection('deterministic-key'),
    ],
  })
  await app.open('/pnl/card')
  await scanCollection({
    browser,
    screen,
    feature: 'pnl-card',
    collection: 'unit-sale-pnl',
    folder: folder.name,
  })

  // Three units cost 3 ETH, one sells for 2 ETH, and the two still held are
  // marked at that last unit price: realized 1, current value 4.
  await expect(browser.locator('span:text-is("Realized") + span')).toContainText(
    '1.0000 ETH',
  )
  await expect(browser.locator('span:text-is("Invested") + span')).toContainText(
    '3.0000 ETH',
  )
  await expect(
    browser.locator('span:text-is("Current value") + span'),
  ).toContainText('4.0000 ETH')
  await expect(browser.locator('span:text-is("Total PnL") + span')).toContainText(
    '3.0000 ETH',
  )

  await expect.poll(async () => (await readPnlRecords(browser)).length).toBe(1)
  const [stored] = await readPnlRecords(browser)
  if (stored === undefined) throw new Error('the card saved no record')

  expect(stored.truncated).toBe(false)
  expect(stored.unpriced).toBe(false)
  expect(stored.netPnl).toBe((3n * ETH).toString())
  expect(stored.breakdown).toEqual({
    v: 2,
    realized: ETH.toString(),
    spent: (3n * ETH).toString(),
    basis: (2n * ETH).toString(),
    held: 2,
    sold: 1,
  })
})

test('transfers served across pages are all read before the trade list is built', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('PnL Pagination')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const address = wallet.address.toLowerCase()
  const contract = `0x${'f1'.repeat(20)}`
  const firstHash = `0x${'51'.repeat(32)}`
  const secondHash = `0x${'52'.repeat(32)}`

  const boughtFirst: ExplorerTransfer = {
    hash: firstHash,
    blockNumber: 400,
    from: SELLER,
    to: address,
    token: contract,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const boughtSecond: ExplorerTransfer = {
    hash: secondHash,
    blockNumber: 401,
    from: SELLER,
    to: address,
    token: contract,
    standard: 'ERC-721',
    tokenId: '2',
  }
  const transactions: Record<string, ExplorerTransaction> = {
    [firstHash]: {
      hash: firstHash,
      from: address,
      to: SELLER,
      value: ETH,
      transfers: [boughtFirst],
    },
    [secondHash]: {
      hash: secondHash,
      from: address,
      to: SELLER,
      value: ETH,
      transfers: [boughtSecond],
    },
  }

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'paged-pnl',
    body: collectionFixture({
      slug: 'paged-pnl',
      name: 'Paged Collection',
      contract,
    }),
  })
  await mockPrice(browser, { price: 2_000 })
  const blockscout = await mockBlockscout(browser, {
    transfers: { [address]: [boughtSecond, boughtFirst] },
    transactions,
    pageSize: 1,
  })

  await app.open('/pnl/card')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [
      openseaConnection('deterministic-key'),
      coinmarketcapConnection('deterministic-key'),
    ],
  })
  await app.open('/pnl/card')
  await scanCollection({
    browser,
    screen,
    feature: 'pnl-card',
    collection: 'paged-pnl',
    folder: folder.name,
  })

  await expect.poll(async () => (await readPnlRecords(browser)).length).toBe(1)
  const transferUrls = blockscout.urls.filter((url) =>
    new URL(url).pathname.endsWith(`/addresses/${address}/token-transfers`),
  )
  expect(
    transferUrls.some((url) => new URL(url).searchParams.get('page') === '2'),
    'the second page was never requested',
  ).toBe(true)
  expect(transferUrls.length, 'the address list took more than two pages').toBe(2)

  const [stored] = await readPnlRecords(browser)
  if (stored === undefined) throw new Error('the card saved no record')

  expect(stored.truncated).toBe(false)
  expect(stored.breakdown).toEqual({
    v: 2,
    realized: '0',
    spent: (2n * ETH).toString(),
    basis: (2n * ETH).toString(),
    held: 2,
    sold: 0,
  })
})

test('a transfer list past the page cap is marked truncated and stops at five pages', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('PnL Truncation')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const address = wallet.address.toLowerCase()
  const contract = `0x${'f2'.repeat(20)}`

  const transfers: ExplorerTransfer[] = []
  const transactions: Record<string, ExplorerTransaction> = {}
  for (let index = 0; index < 6; index += 1) {
    const hash = `0x${String(60 + index).padStart(2, '0').repeat(32)}`
    const transfer: ExplorerTransfer = {
      hash,
      blockNumber: 500 + index,
      from: SELLER,
      to: address,
      token: contract,
      standard: 'ERC-721',
      tokenId: String(index + 1),
    }
    transfers.push(transfer)
    transactions[hash] = {
      hash,
      from: address,
      to: SELLER,
      value: ETH,
      transfers: [transfer],
    }
  }

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'truncated-pnl',
    body: collectionFixture({
      slug: 'truncated-pnl',
      name: 'Truncated Collection',
      contract,
    }),
  })
  await mockPrice(browser, { price: 2_000 })
  const blockscout = await mockBlockscout(browser, {
    transfers: { [address]: [...transfers].reverse() },
    transactions,
    pageSize: 1,
  })

  await app.open('/pnl/card')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [
      openseaConnection('deterministic-key'),
      coinmarketcapConnection('deterministic-key'),
    ],
  })
  await app.open('/pnl/card')
  await scanCollection({
    browser,
    screen,
    feature: 'pnl-card',
    collection: 'truncated-pnl',
    folder: folder.name,
  })

  await expect(
    browser
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'These numbers only cover the newest transfers' }),
  ).toBeVisible()
  await expect.poll(async () => (await readPnlRecords(browser)).length).toBe(1)

  const transferUrls = blockscout.urls.filter((url) =>
    new URL(url).pathname.endsWith(`/addresses/${address}/token-transfers`),
  )
  expect(transferUrls.length, 'the read did not stop at the page cap').toBe(5)

  const [stored] = await readPnlRecords(browser)
  if (stored === undefined) throw new Error('the card saved no record')
  expect(stored.truncated).toBe(true)
})

test('a trade paid in wrapped native WETH is priced from the token leg', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('PnL WETH Payment')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const address = wallet.address.toLowerCase()
  const contract = `0x${'f3'.repeat(20)}`
  const buyHash = `0x${'71'.repeat(32)}`
  const sellHash = `0x${'72'.repeat(32)}`

  const bought: ExplorerTransfer = {
    hash: buyHash,
    blockNumber: 600,
    from: SELLER,
    to: address,
    token: contract,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const sold: ExplorerTransfer = {
    hash: sellHash,
    blockNumber: 601,
    from: address,
    to: BUYER,
    token: contract,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const buyPayment: ExplorerTransfer = {
    hash: buyHash,
    blockNumber: 600,
    from: address,
    to: SELLER,
    token: WETH,
    standard: 'ERC-20',
    units: ETH,
  }
  const sellPayment: ExplorerTransfer = {
    hash: sellHash,
    blockNumber: 601,
    from: BUYER,
    to: address,
    token: WETH,
    standard: 'ERC-20',
    units: 2n * ETH,
    decimals: 18,
  }
  const transactions: Record<string, ExplorerTransaction> = {
    [buyHash]: {
      hash: buyHash,
      from: address,
      to: SELLER,
      value: 0n,
      transfers: [bought, buyPayment],
    },
    [sellHash]: {
      hash: sellHash,
      from: BUYER,
      to: address,
      value: 0n,
      transfers: [sold, sellPayment],
    },
  }

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'weth-pnl',
    body: collectionFixture({
      slug: 'weth-pnl',
      name: 'WETH Collection',
      contract,
    }),
  })
  await mockPrice(browser, { price: 2_000 })
  await mockBlockscout(browser, {
    transfers: { [address]: [sold, bought] },
    transactions,
  })

  await app.open('/pnl/card')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [
      openseaConnection('deterministic-key'),
      coinmarketcapConnection('deterministic-key'),
    ],
  })
  await app.open('/pnl/card')
  await scanCollection({
    browser,
    screen,
    feature: 'pnl-card',
    collection: 'weth-pnl',
    folder: folder.name,
  })

  await expect.poll(async () => (await readPnlRecords(browser)).length).toBe(1)
  const [stored] = await readPnlRecords(browser)
  if (stored === undefined) throw new Error('the card saved no record')

  expect(stored.unpriced).toBe(false)
  expect(stored.truncated).toBe(false)
  expect(stored.netPnl).toBe(ETH.toString())
  expect(stored.breakdown).toEqual({
    v: 2,
    realized: ETH.toString(),
    spent: ETH.toString(),
    basis: '0',
    held: 0,
    sold: 1,
  })
})

test('an internal leg repeating the root call is not counted twice', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('PnL Internal Dedup')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const address = wallet.address.toLowerCase()
  const contract = `0x${'f4'.repeat(20)}`
  const buyHash = `0x${'81'.repeat(32)}`

  const bought: ExplorerTransfer = {
    hash: buyHash,
    blockNumber: 700,
    from: SELLER,
    to: address,
    token: contract,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const transactions: Record<string, ExplorerTransaction> = {
    [buyHash]: {
      hash: buyHash,
      from: address,
      to: SELLER,
      value: ETH,
      internals: [
        { from: address, to: SELLER, value: ETH },
        { from: SELLER, to: BUYER, value: 5n * ETH },
      ],
      transfers: [bought],
    },
  }

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'dedup-pnl',
    body: collectionFixture({
      slug: 'dedup-pnl',
      name: 'Dedup Collection',
      contract,
    }),
  })
  await mockPrice(browser, { price: 2_000 })
  await mockBlockscout(browser, {
    transfers: { [address]: [bought] },
    transactions,
  })

  await app.open('/pnl/card')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [
      openseaConnection('deterministic-key'),
      coinmarketcapConnection('deterministic-key'),
    ],
  })
  await app.open('/pnl/card')
  await scanCollection({
    browser,
    screen,
    feature: 'pnl-card',
    collection: 'dedup-pnl',
    folder: folder.name,
  })

  await expect.poll(async () => (await readPnlRecords(browser)).length).toBe(1)
  const [stored] = await readPnlRecords(browser)
  if (stored === undefined) throw new Error('the card saved no record')

  expect(stored.breakdown).toEqual({
    v: 2,
    realized: '0',
    spent: ETH.toString(),
    basis: ETH.toString(),
    held: 1,
    sold: 0,
  })
})

test('a same-day recheck without a quote keeps the stored ethPriceUsd', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('PnL Quote Preservation')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')
  const address = wallet.address.toLowerCase()
  const contract = `0x${'f5'.repeat(20)}`
  const buyHash = `0x${'91'.repeat(32)}`
  const sellHash = `0x${'92'.repeat(32)}`
  const day = dayKey(new Date(PINNED_NOW))
  const earlier = new Date(PINNED_NOW - 3 * 60 * 60 * 1000).getTime()

  const bought: ExplorerTransfer = {
    hash: buyHash,
    blockNumber: 800,
    from: SELLER,
    to: address,
    token: contract,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const sold: ExplorerTransfer = {
    hash: sellHash,
    blockNumber: 801,
    from: address,
    to: BUYER,
    token: contract,
    standard: 'ERC-721',
    tokenId: '1',
  }
  const transactions: Record<string, ExplorerTransaction> = {
    [buyHash]: {
      hash: buyHash,
      from: address,
      to: SELLER,
      value: ETH,
      transfers: [bought],
    },
    [sellHash]: {
      hash: sellHash,
      from: BUYER,
      to: address,
      value: 2n * ETH,
      transfers: [sold],
    },
  }

  await pinBrowserDate(browser)
  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: 'recheck-pnl',
    body: collectionFixture({
      slug: 'recheck-pnl',
      name: 'Recheck Collection',
      contract,
    }),
  })
  await mockPrice(browser, {
    status: 502,
    body: { error: 'provider is down' },
  })
  await mockBlockscout(browser, {
    transfers: { [address]: [sold, bought] },
    transactions,
  })

  await app.open('/pnl/card')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [
      openseaConnection('deterministic-key'),
      coinmarketcapConnection('deterministic-key'),
    ],
    pnlRecords: [
      pnlRecordFixture({
        contract,
        name: 'Recheck Collection',
        day,
        createdAt: earlier,
        wallets: [address],
        netPnl: (5n * ETH).toString(),
        ethPriceUsd: 3000,
        realized: (5n * ETH).toString(),
        spent: (5n * ETH).toString(),
        basis: '0',
        held: 0,
        sold: 5,
      }),
    ],
  })
  await app.open('/pnl/card')
  await scanCollection({
    browser,
    screen,
    feature: 'pnl-card',
    collection: 'recheck-pnl',
    folder: folder.name,
  })

  await expect
    .poll(async () => (await readPnlRecords(browser))[0]?.netPnl)
    .toBe(ETH.toString())
  const [stored] = await readPnlRecords(browser)
  if (stored === undefined) throw new Error('the card saved no record')

  expect(stored.createdAt).toBe(PINNED_NOW)
  expect(stored.ethPriceUsd).toBe(3000)
  expect(stored.breakdown).toEqual({
    v: 2,
    realized: ETH.toString(),
    spent: ETH.toString(),
    basis: '0',
    held: 0,
    sold: 1,
  })
})
