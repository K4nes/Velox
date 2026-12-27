import { test } from '@e2e-dev/web'
import type { Browser } from '@e2e-dev/web'
import { expect } from 'e2e'
import { liveWallet, openseaConnection } from '../../support/data'
import { requireEnv } from '../../support/env'
import { scanCollection } from '../../support/scan'
import { seedVelox } from '../../support/seed'

const slug = process.env.E2E_PORTFOLIO_SLUG ?? ''
const privateKey = process.env.E2E_WALLET_KEY ?? ''
const label = process.env.E2E_WALLET_LABEL ?? ''
const folderName = process.env.E2E_WALLET_FOLDER ?? ''
const chain = process.env.E2E_PORTFOLIO_CHAIN ?? ''
const apiUrl = process.env.E2E_OPENSEA_API_URL ?? ''

const ready = Boolean(
  slug &&
    privateKey &&
    label &&
    folderName &&
    chain &&
    apiUrl &&
    process.env.E2E_OPEN_SEA_KEY,
)

function shortenAddress(address: string): string {
  return address.length > 10
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : address
}

async function readCollection(): Promise<{
  name: string
  chain: string
  contract: string
  totalSupply: number | null
}> {
  const baseUrl = apiUrl.replace(/\/$/, '')
  const response = await fetch(
    `${baseUrl}/api/v2/collections/${encodeURIComponent(slug)}`,
    { headers: { 'x-api-key': requireEnv('E2E_OPEN_SEA_KEY') } },
  )
  expect(response.status, 'the collection lookup').toBe(200)
  const body = (await response.json()) as {
    name?: string
    total_supply?: number
    contracts?: { address?: string; chain?: string }[]
  }
  const totalSupply = body.total_supply
  return {
    name: body.name ?? '',
    chain: body.contracts?.[0]?.chain ?? '',
    contract: body.contracts?.[0]?.address ?? '',
    totalSupply:
      typeof totalSupply === 'number' && Number.isFinite(totalSupply)
        ? totalSupply
        : null,
  }
}

function readRenderedPortfolio(browser: Browser) {
  return browser.evaluate(() => {
    const tiles: Record<string, string> = {}
    for (const label of document.querySelectorAll('dl dt')) {
      const cell = label.nextElementSibling
      tiles[label.textContent?.trim() ?? ''] =
        cell?.querySelector('span')?.textContent?.trim() ?? ''
    }
    const inventoryHeading = [...document.querySelectorAll('h2')].find(
      (element) => element.textContent?.trim() === 'Held NFT Inventory',
    )
    const inventoryBadge =
      inventoryHeading?.parentElement
        ?.querySelector('[data-slot="badge"]')
        ?.textContent?.trim() ?? ''
    const badges = [...document.querySelectorAll('[data-slot="badge"]')].map(
      (badge) => badge.textContent?.trim() ?? '',
    )
    const paragraphs = [...document.querySelectorAll('p')].map(
      (paragraph) => paragraph.textContent?.trim() ?? '',
    )
    const rows = [...document.querySelectorAll('table tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map(
        (cell) => cell.textContent?.trim() ?? '',
      ),
    )
    return { tiles, inventoryBadge, badges, paragraphs, rows }
  })
}

test(
  'the configured wallet scans the collection into the portfolio',
  {
    skip: ready
      ? false
      : 'set E2E_PORTFOLIO_SLUG, E2E_WALLET_KEY, E2E_WALLET_LABEL, E2E_WALLET_FOLDER, E2E_PORTFOLIO_CHAIN, E2E_OPENSEA_API_URL and E2E_OPEN_SEA_KEY',
  },
  async ({ app, browser, screen }) => {
    const { folder, wallet } = liveWallet({
      privateKey,
      label,
      folder: folderName,
    })
    const collection = await readCollection()
    test.skip(
      collection.chain !== chain,
      `portfolio scan needs a ${chain} collection; ${collection.name} is on ${collection.chain}`,
    )

    await app.open('/portfolio')
    await seedVelox(browser, {
      folders: [folder],
      wallets: [wallet],
      connections: [openseaConnection(requireEnv('E2E_OPEN_SEA_KEY'))],
    })
    await app.open('/portfolio')

    await scanCollection({
      browser,
      screen,
      feature: 'portfolio',
      collection: slug,
      folder: folder.name,
    })

    // The live region switches to this only once every wallet and rarity read
    // has settled, so the assertions below read the finished scan.
    await expect(screen.getByText('Scan complete', { exact: true })).toBeVisible({
      timeout: 180_000,
    })

    const heading = collection.name || slug
    await expect(
      screen.getByRole('heading', { name: heading, exact: true }),
    ).toBeVisible()

    const rendered = await readRenderedPortfolio(browser)
    expect(
      rendered.badges.includes(collection.chain),
      `chain badge for ${collection.chain}; badges: ${JSON.stringify(rendered.badges)}`,
    ).toBe(true)

    if (collection.contract !== '') {
      const contractLabel = shortenAddress(collection.contract)
      expect(
        rendered.paragraphs.some((text) =>
          text.includes(`Contract ${contractLabel},`),
        ),
        `contract label ${contractLabel}; paragraphs: ${JSON.stringify(rendered.paragraphs)}`,
      ).toBe(true)
    }

    const totalOwnedRaw = (rendered.tiles['Total owned'] ?? '').replaceAll(
      ',',
      '',
    )
    const totalOwned = Number(totalOwnedRaw)
    expect(
      Number.isFinite(totalOwned) && totalOwned > 0,
      `Total owned: ${rendered.tiles['Total owned']}; tiles: ${JSON.stringify(rendered.tiles)}`,
    ).toBe(true)

    const badge = /^(\d+) items?$/.exec(rendered.inventoryBadge)
    const heldCount = badge ? Number(badge[1]) : NaN
    expect(
      Number.isInteger(heldCount) && heldCount >= 1,
      `inventory badge: ${JSON.stringify(rendered.inventoryBadge)}`,
    ).toBe(true)

    const ranked = /^(\d+)\/(\d+)$/.exec(rendered.tiles['Ranked'] ?? '')
    const rankedTotal = ranked ? Number(ranked[2]) : NaN
    expect(
      totalOwned >= heldCount && rankedTotal === heldCount,
      `Total owned ${totalOwned}, held rows ${heldCount}, Ranked ${rendered.tiles['Ranked']}; tiles: ${JSON.stringify(rendered.tiles)}`,
    ).toBe(true)

    expect(
      rendered.tiles['Wallets holding'],
      `Wallets holding tile; tiles: ${JSON.stringify(rendered.tiles)}`,
    ).toBe('1')

    if (collection.totalSupply !== null) {
      const expectedSupply = collection.totalSupply.toLocaleString('en-US')
      expect(
        rendered.tiles['Collection supply'],
        `Collection supply tile; expected ${expectedSupply}; tiles: ${JSON.stringify(rendered.tiles)}`,
      ).toBe(expectedSupply)
    }

    const walletShort = shortenAddress(wallet.address)
    const matchingRow = rendered.rows.find(
      (cells) =>
        (cells[1] ?? '').includes(wallet.label) &&
        (cells[1] ?? '').includes(walletShort) &&
        (cells[0] ?? '').length > 0 &&
        (cells[2] ?? '').length > 0,
    )
    expect(
      matchingRow !== undefined,
      `a data row for ${wallet.label} ${walletShort} with token and rarity cells; rows: ${JSON.stringify(rendered.rows)}`,
    ).toBe(true)

    await expect(screen.getByText(/could not be ranked/)).toHaveCount(0)
  },
)
