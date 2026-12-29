import { test } from '@e2e-dev/web'
import type { Browser } from '@e2e-dev/web'
import { expect } from 'e2e'
import { mintWallets, walletFolder } from '../support/data'
import {
  SCATTER_OPEN_END,
  checkCollection,
  mockMintNetwork,
  mockScatterNetwork,
  oneWallet,
  seedMintPage,
  summaryBox,
  summaryLines,
  waitForEligible,
} from '../support/mint'
import type { ScatterList } from '../support/mint'

const OPENSEA_SLUG = 'summary-drop'
const SCATTER_SLUG = 'summary-scatter'
const PUBLIC_LIST: ScatterList = {
  id: 'public',
  name: 'Public',
  price: '0.01',
  currencySymbol: 'ETH',
  decimals: 18,
  startTime: new Date(Date.now() - 60_000).toISOString(),
  endTime: SCATTER_OPEN_END,
  walletLimit: 1,
  unitSize: 5,
}

async function expectSummary(
  browser: Browser,
  quantityPerWallet: string,
  totalLabel: string,
  unitPrice: string,
  totalNfts: string,
  estimatedCost: string,
): Promise<void> {
  await expect
    .poll(() => summaryLines(browser))
    .toEqual([
      `Quantity per Wallet: ${quantityPerWallet}`,
      `Unit Price: ${unitPrice}`,
      `${totalLabel}: ${totalNfts}`,
      `Estimated Cost: ${estimatedCost}`,
    ])
}

test('the OpenSea summary names every scope and closes at 20', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Summary OpenSea')
  // Four wallets with a cap of five keep the total at 20 without seeding
  // twenty rows the summary only counts.
  const wallets = mintWallets(4, folder.id)

  await mockMintNetwork({
    browser,
    slug: OPENSEA_SLUG,
    wallets,
    maxPerWallet: '5',
    priceWei: '10000000000000000',
  })

  await seedMintPage(app, browser, folder, wallets)
  await checkCollection(
    browser,
    screen,
    folder,
    `https://opensea.io/collection/${OPENSEA_SLUG}`
  )
  await waitForEligible(screen, 4)
  await expectSummary(
    browser,
    '5',
    'Total NFTs (4 Wallets)',
    '0.0100 ETH',
    '20',
    '0.2000 ETH'
  )
})

test('the Scatter summary names every scope and closes at 100', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Summary Scatter')
  const wallets = mintWallets(4, folder.id)

  await mockScatterNetwork({
    browser,
    slug: SCATTER_SLUG,
    // 25 NFTs per unit across four wallets keeps the total at 100, and the
    // higher unit price keeps the estimated cost at 0.2 ETH.
    lists: [{ ...PUBLIC_LIST, unitSize: 25, price: '0.05' }],
  })

  await seedMintPage(app, browser, folder, wallets)
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SCATTER_SLUG}`
  )
  await waitForEligible(screen, 4)
  await expectSummary(
    browser,
    '1',
    'Total NFTs (4 Wallets)',
    '0.0500 ETH',
    '100',
    '0.2000 ETH'
  )
})

test('a failed re-check clears the NFT total instead of pricing the old rows', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Summary Failed')
  const wallet = oneWallet(folder)

  await mockScatterNetwork({
    browser,
    slug: SCATTER_SLUG,
    lists: [PUBLIC_LIST],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SCATTER_SLUG}`
  )
  await waitForEligible(screen, 1)

  await browser.route(
    /api\.scatter\.art\/v1\/collection\/[^/?]+$/,
    async (route) => {
      await route.fulfill({
        status: 500,
        json: { error: 'Scatter collection read failed' },
      })
    }
  )
  await screen.getByRole('button', { name: 'Check' }).click()

  await expect(summaryBox(browser)).toContainText(
    /Total NFTs \(1 Wallet\)\s*—\s*Estimated Cost\s*—/
  )
})
