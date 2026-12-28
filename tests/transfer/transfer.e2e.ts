import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import {
  mintWallets,
  openseaConnection,
  walletFolder,
  robinhoodRpc,
} from '../support/data'
import { holdingsSpread } from '../support/fixtures/holdings'
import {
  expectHeldInventoryHeader,
  expectInventoryClamps,
  filterHeldInventory,
  INVENTORY_FILTER_LABEL,
} from '../support/inventory'
import { collectionFixture } from '../support/fixtures/collection'
import { guardOpenSeaHost, mockCollection, mockHoldings } from '../support/opensea'
import { mockRpc, word } from '../support/rpc'
import { READ_COLLECTION_LABEL, scanCollection } from '../support/scan'
import { seedVelox } from '../support/seed'

const SLUG = 'mock-transfer'
const CONTRACT = '0x00000000000000000000000000000000000000aa'
const RPC_URL = 'http://127.0.0.1:8545'
const DESTINATION = '0x0000000000000000000000000000000000000001'
const SUPPORTS_INTERFACE = '0x01ffc9a7'
const SCATTER_SLUG = 'scatter-transfer'
const SCATTER_REFUSAL =
  'Scatter is mint-only in Velox — mint it from the Mint page.'

test('a pasted destination arms the transfer', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Transfer')
  const [wallet] = mintWallets(1, folder.id)

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Transfer',
      contract: CONTRACT,
    }),
  })
  await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })
  // The scan probes ERC-165 before a row is selectable; a 32-byte word with the
  // low byte `01` decodes as `true`, so the probe resolves to ERC-721.
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [SUPPORTS_INTERFACE]: word(1) },
  })

  await app.open('/transfer')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/transfer')

  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
    collection: SLUG,
    folder: folder.name,
  })

  await expect(
    screen.getByRole('button', { name: 'Hold to transfer' })
  ).toBeDisabled()

  const token = screen.getByRole('checkbox', { name: 'Select token #1' })
  await expect(token).toBeEnabled()
  await token.check()

  const button = screen.getByRole('button', {
    name: 'Hold to transfer 1 NFT',
  })
  await expect(button).toBeDisabled()

  await screen.getByLabel('Or paste an address').fill(DESTINATION)
  await screen.getByLabel('Or paste an address').press('Tab')

  await expect(screen.getByText('Sends to 0x0000…0001')).toBeVisible()
  await expect(button).toBeEnabled()
  expect(rpc.count('eth_sendRawTransaction')).toBe(0)

  await expectHeldInventoryHeader(screen, 16)
  await expectInventoryClamps(browser)
  await filterHeldInventory(screen, '#7')
})

test('page state survives a round trip through another page', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Transfer Keep')
  const [wallet] = mintWallets(1, folder.id)

  await guardOpenSeaHost(browser)
  await mockCollection(browser, {
    slug: SLUG,
    body: collectionFixture({
      slug: SLUG,
      name: 'Mock Transfer',
      contract: CONTRACT,
    }),
  })
  const holdings = await mockHoldings(browser, {
    chain: 'robinhood',
    address: wallet.address,
    body: holdingsSpread(CONTRACT, 16),
  })
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545\/?$/,
    ethCall: { [SUPPORTS_INTERFACE]: word(1) },
  })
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

  await app.open('/transfer')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/transfer')

  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
    collection: SLUG,
    folder: folder.name,
  })
  await expect(screen.getByText('Scanning collection…')).toBeVisible()

  await screen.getByRole('link', { name: 'Settings' }).click()
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveCount(0)
  await screen.getByRole('link', { name: 'Transfer' }).click()
  await expect(screen.getByText('Scanning collection…')).toBeVisible()

  holdingsReleased.resolve()
  await expect(screen.getByRole('row')).toHaveCount(17)
  await filterHeldInventory(screen, '#7')

  const token = screen.getByRole('checkbox', { name: 'Select token #7' })
  await expect(token).toBeEnabled()
  await token.check()
  await screen.getByLabel('Or paste an address').fill(DESTINATION)
  await screen.getByLabel('Or paste an address').press('Tab')
  await expect(screen.getByText('Sends to 0x0000…0001')).toBeVisible()

  await screen.getByRole('link', { name: 'Settings' }).click()
  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveCount(0)
  await screen.getByRole('link', { name: 'Transfer' }).click()

  await expect(
    screen.getByLabel(READ_COLLECTION_LABEL, { exact: true }),
  ).toHaveValue(SLUG)
  await expect(
    screen.getByRole('button', { name: /Select wallets/ }),
  ).toHaveText('Select wallets (1 selected)')
  await expect(screen.getByLabel(INVENTORY_FILTER_LABEL)).toHaveValue('#7')
  await expect(screen.getByRole('row')).toHaveCount(2)
  await expect(
    screen.getByRole('checkbox', { name: 'Select token #7' }),
  ).toBeChecked()
  await expect(screen.getByLabel('Or paste an address')).toHaveValue(DESTINATION)
  await expect(screen.getByText('Sends to 0x0000…0001')).toBeVisible()
  await expect(
    screen.getByRole('button', { name: 'Hold to transfer 1 NFT' }),
  ).toBeEnabled()

  expect(rpc.count('eth_sendRawTransaction')).toBe(0)
  expect(holdings.count).toBe(1)
})

test('a Scatter collection URL is refused without a provider request', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Transfer Scatter')
  const [wallet] = mintWallets(1, folder.id)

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

  await app.open('/transfer')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [robinhoodRpc(RPC_URL), openseaConnection('deterministic-key')],
  })
  await app.open('/transfer')

  // The header's live region repeats the sentence for a screen reader, so the
  // message the operator reads is queried on its own element.
  const refusal = browser.locator('p').filter({ hasText: SCATTER_REFUSAL })

  await scanCollection({
    browser,
    screen,
    feature: 'transfer',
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
