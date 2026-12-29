import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { mintWallets, pinWalletChain, walletFolder } from '../support/data'
import {
  SCATTER_CONTRACT,
  SCATTER_NO_LIMIT,
  SCATTER_OPEN_END,
  checkCollection,
  mockMintRpc,
  mockScatterNetwork,
  oneWallet,
  pinMintGas,
  seedMintPage,
  selectFolder,
} from '../support/mint'
import {
  SLUG,
  URL_LABEL,
  SCATTER_CHAIN_ID,
  countOpenSeaAuth,
} from '../support/scatter'

test('the chain pin stores the slug the caller names', async ({ app, browser }) => {
  // The live ERC-20 lane signs on the collection's chain, and the app reads its chain
  // from storage before the first render, so the pin has to carry the slug it is given.
  await pinWalletChain(browser, 'base')
  await app.open('/mint/tasks')
  expect(
    await browser.evaluate(() => window.localStorage.getItem('wallet-chain'))
  ).toBe('base')
})

test('a Scatter collection fills the picker and prices each list in its own currency', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Lists')
  const wallet = oneWallet(folder)
  const now = Date.now()

  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [
      {
        id: 'friends',
        name: 'Friends Discount',
        price: '0.5',
        currencySymbol: 'USDC',
        decimals: 6,
        startTime: new Date(now - 120_000).toISOString(),
        endTime: SCATTER_OPEN_END,
        walletLimit: SCATTER_NO_LIMIT,
      },
      {
        id: 'public',
        name: 'Public',
        price: '0.01',
        currencySymbol: 'ETH',
        decimals: 18,
        startTime: new Date(now - 60_000).toISOString(),
        endTime: new Date(now + 3_600_000).toISOString(),
        walletLimit: 5,
        unitSize: 5,
      },
    ],
  })
  // Selecting the second live list reads the chain clock before probing it.
  await mockMintRpc({ browser, wallets: [wallet], nowMs: now })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The picker defaults to the live list and names it as the list is named.
  await expect(screen.getByLabel('Stage')).toHaveText('Friends Discount')
  // The no-limit sentinel is not a quantity: the row names the absence.
  await expect(row.getByRole('cell').nth(1)).toHaveText('No cap')
  await expect(screen.getByText('9007199254740991')).toHaveCount(0)
  // The no-limit sentinel reads as no cap and never pre-fills the field.
  await expect(screen.getByText('No stated cap')).toBeVisible()
  await expect(screen.getByLabel('Quantity')).toHaveValue('1')
  // The price and the cost are read with the list's own symbol and decimals, not as
  // 18-decimal ETH.
  await expect(screen.getByText('0.5000 USDC')).toHaveCount(2)
  // The open-ended sentinel is not a date anywhere on the page.
  await expect(screen.getByText(/2106/)).toHaveCount(0)

  // Every list is offered under its own name, and the price follows the selection.
  await screen.getByLabel('Stage').click()
  await expect(
    screen.getByRole('option', { name: 'Friends Discount' }),
  ).toBeVisible()
  await screen.getByRole('option', { name: 'Public' }).click()
  await expect(screen.getByLabel('Stage')).toHaveText('Public')
  await expect(screen.getByText('0.0100 ETH').first()).toBeVisible()
  // 0.01 per unit × 5 units over one wallet.
  await expect(screen.getByText('0.0500 ETH')).toBeVisible()
  await expect(screen.getByLabel('Quantity')).toHaveValue('5')
  await expect(
    screen.getByText('Max 5 per wallet, 5 NFTs per unit')
  ).toBeVisible()

  expect(calls.collections).toEqual([SLUG])
  // One read lists the collection's stages; the other is the wallet's eligibility.
  expect(calls.lists).toHaveLength(2)
  expect(calls.lists[0]?.minter).toBeNull()
  expect(calls.lists[1]?.minter?.toLowerCase()).toBe(wallet.address.toLowerCase())
})

test('a price below the printed precision never reads as free', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Tiny Price')
  const wallet = oneWallet(folder)
  const now = Date.now()

  await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [
      {
        id: 'tiny',
        name: 'Tiny Price',
        price: '0.00003',
        currencySymbol: 'ETH',
        decimals: 18,
        startTime: new Date(now - 60_000).toISOString(),
        endTime: SCATTER_OPEN_END,
        walletLimit: 1,
      },
    ],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // 0.00003 ETH rounds to four places as 0.0000, which would read as a free mint.
  await expect(screen.getByText('<0.0001 ETH').first()).toBeVisible()
  await expect(screen.getByText('0.0000 ETH')).toHaveCount(0)
})

test('a Scatter price follows the next stage, and a future list is not probed', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Future')
  const wallet = oneWallet(folder)
  const now = Date.now()

  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [
      {
        id: 'future',
        name: 'Future',
        price: '0.5',
        currencySymbol: 'USDC',
        decimals: 6,
        startTime: new Date(now + 3_600_000).toISOString(),
        endTime: SCATTER_OPEN_END,
        walletLimit: 5,
      },
    ],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Scheduled', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  // There is no live list, so Check issues no build at all.
  expect(calls.mintBodies).toHaveLength(0)

  // No stage is selected, so the picker shows its placeholder and the price comes
  // from the next stage. It must still use that stage's currency and decimals.
  await expect(screen.getByLabel('Stage')).toHaveText('Select a stage')
  await expect(screen.getByText('0.5000 USDC').first()).toBeVisible()
  await expect(screen.getByText('0 USDC')).toBeVisible()
  await expect(screen.getByText('0.0000 ETH')).toHaveCount(0)

  // Selecting the future list still issues no build, and the row stays Scheduled.
  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Future' }).click()
  await expect(row.getByText('Scheduled', { exact: true })).toBeVisible()
  expect(calls.mintBodies).toHaveLength(0)
})

test('an unnamed Scatter token keeps its decimals instead of reading as ETH', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Unnamed')
  const wallet = oneWallet(folder)
  const now = Date.now()

  await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [
      {
        id: 'unnamed',
        name: 'Unnamed Token',
        price: '0.5',
        currencySymbol: '',
        currencyAddress: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
        decimals: 6,
        startTime: new Date(now - 60_000).toISOString(),
        endTime: SCATTER_OPEN_END,
        walletLimit: 1,
      },
    ],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // A 6-decimal token with no ticker is named by address. Reading its base units as
  // 18-decimal ETH would show 0.0000 ETH for a 0.5 price.
  await expect(screen.getByText('0.5000 0x8335…2913')).toHaveCount(2)
  await expect(screen.getByText('0.0000 ETH')).toHaveCount(0)
})

test('a Scatter token URL fills the Token ID field', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Token Fill')
  const wallet = oneWallet(folder)

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}/12`)

  await expect(screen.getByLabel('Token ID')).toHaveValue('12')
})

test('the URL token reaches the mint request body', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Token Body')
  const wallet = oneWallet(folder)
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [{ id: 'public', name: 'Public' }],
  })
  const rpc = await mockMintRpc({ browser, wallets: [wallet] })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}/12`
  )

  await expect(screen.getByLabel('Stage')).toHaveText('Public', {
    timeout: 60_000,
  })
  // Check already asked for one free build against this token.
  const probed = calls.mintBodies.length
  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(screen.getByText('Confirmed', { exact: true })).toHaveCount(1, {
    timeout: 60_000,
  })

  // The token the URL filled is the token the request names.
  expect(calls.mintBodies).toHaveLength(probed + 1)
  expect(calls.mintBodies.at(-1)?.lists).toEqual([
    { id: 'public', quantity: 1, tokenId: 12 },
  ])
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(1)
})

test('a token page token does not follow the task to another collection', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Retarget')
  const wallet = oneWallet(folder)

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}/12`)
  await screen.getByLabel(URL_LABEL).fill('https://scatter.art/c/other-collection')
  await expect(screen.getByLabel('Token ID')).toHaveValue('')
})

test('a collection on a chain Velox cannot sign for is refused by name before any list read', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Chain')
  const wallet = oneWallet(folder)
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: 137,
    lists: [{ id: 'public', name: 'Public' }],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  await expect(
    browser.locator('[data-sonner-toast]').filter({ hasText: 'Polygon' }),
  ).toBeVisible({ timeout: 60_000 })
  expect(calls.lists).toHaveLength(0)
  await expect(screen.getByLabel('Stage')).toHaveText(
    'Check a collection first',
  )
})

test('an ERC-721 Scatter list mints across the selected wallets and every row reaches Confirmed', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Mint')
  const wallets = mintWallets(2, folder.id)
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', price: '0.01', walletLimit: 1 }],
  })
  const rpc = await mockMintRpc({ browser, wallets })
  const auth = await countOpenSeaAuth(browser)

  await seedMintPage(app, browser, folder, wallets)
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  const [first] = wallets
  if (first === undefined) throw new Error('mintWallets(2) returned no wallet')
  const row = screen.getByRole('row').filter({ hasText: first.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  // An ERC-721 task holds no token, and the field states that rather than guessing one.
  await expect(screen.getByLabel('Token ID')).toHaveValue('')

  // Check already asked for one free build per wallet, at quantity 1 and against the
  // selected list, before Start was pressed.
  expect(calls.mintBodies).toHaveLength(2)
  expect(
    calls.mintBodies.map((body) => body.minterAddress?.toLowerCase()).sort(),
  ).toEqual(wallets.map((wallet) => wallet.address.toLowerCase()).sort())
  for (const body of calls.mintBodies) {
    expect(body.lists).toEqual([{ id: 'public', quantity: 1 }])
  }
  const probed = calls.mintBodies.length

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()

  await expect(screen.getByText('Confirmed', { exact: true })).toHaveCount(2, {
    timeout: 60_000,
  })

  // The run builds one more per wallet, each naming the collection, the chain, the
  // minter, the list and the quantity. Scatter reads quantity inside the list entry,
  // not on top.
  expect(calls.mintBodies).toHaveLength(probed + 2)
  expect(
    calls.mintBodies
      .slice(probed)
      .map((body) => body.minterAddress?.toLowerCase())
      .sort(),
  ).toEqual(wallets.map((wallet) => wallet.address.toLowerCase()).sort())
  for (const body of calls.mintBodies) {
    expect(body.collectionAddress).toBe(SCATTER_CONTRACT)
    expect(body.chainId).toBe(SCATTER_CHAIN_ID)
    expect(body.lists).toEqual([{ id: 'public', quantity: 1 }])
  }

  // Every build was signed locally: one send per wallet, and no OpenSea credential was
  // asked for on the way.
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(2)
  expect(auth.calls).toBe(0)
})

test('a typed token survives a collection URL edit', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter URL Keep')
  const wallet = oneWallet(folder)

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}`)
  await screen.getByLabel('Token ID').fill('12')
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}/`)

  await expect(screen.getByLabel('Token ID')).toHaveValue('12')
})

test('a typed Scatter token ID mints the edition named in the request body', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Edition')
  const wallet = oneWallet(folder)
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'edition', name: 'Edition', price: '0.01', walletLimit: 1 }],
  })
  const rpc = await mockMintRpc({ browser, wallets: [wallet] })

  await seedMintPage(app, browser, folder, [wallet])
  // The collection URL states no token, so the typed field is the only source.
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}`)
  await screen.getByLabel('Token ID').fill('12')
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const probed = calls.mintBodies.length

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()

  await expect(screen.getByText('Confirmed', { exact: true })).toHaveCount(1, {
    timeout: 60_000,
  })

  // The typed ID reaches the list entry Scatter mints from, and the mint lands.
  expect(calls.mintBodies).toHaveLength(probed + 1)
  expect(calls.mintBodies.at(-1)?.lists).toEqual([
    { id: 'edition', quantity: 1, tokenId: 12 },
  ])
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(1)
})

test('changing the Token ID clears the previous verdict', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Retoken')
  const wallet = oneWallet(folder)
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}/12`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const probed = calls.mintBodies.length

  await screen.getByLabel('Token ID').fill('13')

  // The verdict named token 12, so it cannot survive the change; the task asks for a
  // fresh check instead of carrying that row to token 13.
  await expect(screen.getByText('Eligible', { exact: true })).toHaveCount(0)
  // Changing the token does not build; only the earlier Check did.
  expect(calls.mintBodies).toHaveLength(probed)
})

test('a token change keeps the stage the operator picked', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Stage Pick')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [
      { id: 'alpha', name: 'Alpha' },
      { id: 'beta', name: 'Beta' },
    ],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}/12`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // Alpha is the live default; the operator picks the other list.
  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Beta' }).click()
  await screen.getByLabel('Token ID').fill('13')
  await screen.getByRole('button', { name: 'Check' }).click()

  await expect(screen.getByLabel('Stage')).toHaveText('Beta', {
    timeout: 60_000,
  })
})

test('a confirmed landing keeps its hash after a token change', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Landing')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', price: '0.01', walletLimit: 1 }],
  })
  const rpc = await mockMintRpc({ browser, wallets: [wallet] })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}/12`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row).toContainText('Eligible')

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(screen.getByText('Confirmed', { exact: true })).toHaveCount(1, {
    timeout: 60_000,
  })

  await screen.getByLabel('Token ID').fill('13')

  // The transaction is a chain fact: changing the edition keeps its hash and the
  // stage it retired instead of hiding the landing.
  await expect(row.getByRole('link', { name: /Tx Hash/ })).toBeVisible()
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(1)
})

test('a reverted send does not retire the wallet for the new token', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Revert')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', price: '0.01', walletLimit: 1 }],
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    revert: true,
  })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}/12`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row).toContainText('Eligible')

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await screen.getByLabel('Token ID').fill('13')

  // A reverted send is not a landing, so it must not follow the task to token 13.
  await expect(screen.getByText('Failed', { exact: true })).toHaveCount(0)
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(1)
})
