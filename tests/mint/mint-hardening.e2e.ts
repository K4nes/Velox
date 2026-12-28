import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { Screen } from 'e2e'
import { walletFolder } from '../support/data'
import {
  MINT_TEST_CONTRACT,
  checkCollection,
  mockMintNetwork,
  mockMintRpc,
  mockScatterNetwork,
  oneWallet,
  pinMintGas,
  seedMintPage,
  selectFolder,
} from '../support/mint'
import type { MintEvent } from '../support/mint'

const SLUG = 'hardening-drop'
const CHAIN_ID = 4663
const URL_LABEL = 'Collection URL or slug (OpenSea / Scatter)'

const sendsOf = (events: MintEvent[]) =>
  events.filter((event) => event.kind === 'send')

async function openExecutionLog(screen: Screen, walletAddress: string) {
  await screen
    .getByRole('button', { name: `Show execution log for ${walletAddress}` })
    .click()
  const log = screen.getByRole('dialog', { name: `Execution log for ${walletAddress}` })
  await expect(log.getByText('Execution log')).toBeVisible()
  return log
}

test('a paid native Scatter mint signs its value, fees and nonce and waits out a pending receipt', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Hardening Paid Native')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: CHAIN_ID,
    lists: [
      { id: 'public', name: 'Public', price: '0.05', walletLimit: 1 },
    ],
    mint: { value: '50000000000000000' },
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    pendingReceiptPolls: 1,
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

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  const sends = sendsOf(rpc.events)
  const send = sends[0]
  if (send === undefined) throw new Error('the run sent no mint')
  expect({
    value: send.value,
    chainId: send.chainId,
    maxFeePerGas: send.maxFeePerGas,
    maxPriorityFeePerGas: send.maxPriorityFeePerGas,
    nonce: send.nonce,
  }).toEqual({
    value: '50000000000000000',
    chainId: CHAIN_ID,
    maxFeePerGas: '1000000000',
    maxPriorityFeePerGas: '100000000',
    nonce: 0,
  })
  expect(sends).toHaveLength(1)
  // A pending receipt answered null and had to be read again before the row settled.
  expect(
    rpc.events.filter((event) => event.kind === 'receipt').length
  ).toBeGreaterThan(1)
})

test('Cancel disarms a scheduled Scatter mint so it sends nothing at the open', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Hardening Cancel')
  const wallet = oneWallet(folder)
  const now = Date.now()
  let chainNow = now
  const startTime = new Date(now + 8_000).toISOString()

  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: CHAIN_ID,
    lists: [
      {
        id: 'public',
        name: 'Public',
        walletLimit: 1,
        startTime,
      },
    ],
    mint: {},
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    // The arm fires on chain time, which the test advances after cancelling.
    blockTime: () => chainNow,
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

  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Public' }).click()
  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(screen.getByText('Mint opens in')).toBeVisible({
    timeout: 10_000,
  })
  await screen.getByRole('button', { name: 'Cancel' }).click()
  await expect(screen.getByText('Mint opens in')).toHaveCount(0)

  chainNow = now + 20_000
  await new Promise((resolve) => setTimeout(resolve, 2_000))
  expect(sendsOf(rpc.events)).toHaveLength(0)
  await expect(screen.getByText('Mint opens in')).toHaveCount(0)
})

test('a nested Scatter refusal code blocks the row with the provider message', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Hardening Nested Refusal')
  const wallet = oneWallet(folder)
  const message = 'Edition required for this drop'

  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    refuseMint: () => ({
      status: 422,
      body: { error: { code: 'MISSING_TOKEN_ID', message } },
    }),
  })
  const rpc = await mockMintRpc({ browser, wallets: [wallet] })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Blocked', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(message)
  await browser.keyboard.press('Escape')
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeDisabled()

  expect(calls.mintBodies).toHaveLength(1)
  expect(sendsOf(rpc.events)).toHaveLength(0)
})

test('an eth_estimateGas failure fails the row, and a retry after Check mints', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Hardening Estimate')
  const wallet = oneWallet(folder)
  const estimateError = 'gas estimate unavailable'
  let failEstimate = true

  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: CHAIN_ID,
    lists: [
      { id: 'public', name: 'Public', price: '0.01', walletLimit: 1 },
    ],
    mint: {},
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    estimateGasError: () => (failEstimate ? estimateError : null),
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

  // Fee fields are pinned, but the gas limit is left empty so the run estimates.
  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(estimateError)
  await browser.keyboard.press('Escape')
  expect(sendsOf(rpc.events)).toHaveLength(0)

  failEstimate = false
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  expect(sendsOf(rpc.events)).toHaveLength(1)
})

test('a live stage change before Start refuses with the stage-changed toast', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Mint Hardening Stage Change')
  const wallet = oneWallet(folder)
  const now = Date.now()
  const stageA = {
    uuid: 'parallel-stage',
    stage_type: 'public',
    label: 'Public',
    price: '0',
    max_per_wallet: '1',
    start_time: new Date(now - 60_000).toISOString(),
    end_time: new Date(now + 3_600_000).toISOString(),
  }
  const stageB = {
    ...stageA,
    uuid: 'stage-b',
    start_time: new Date(now - 30_000).toISOString(),
  }

  const rpc = await mockMintNetwork({
    browser,
    slug: SLUG,
    wallets: [{ address: wallet.address }],
  })
  let stageChanged = false
  await browser.route(/\/api\/v2\/drops\/[^/]+$/, async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        collection_slug: SLUG,
        collection_name: 'Parallel Drop',
        chain: 'robinhood',
        contract_address: MINT_TEST_CONTRACT,
        drop_type: 'seadrop_v1_erc721',
        is_minting: true,
        max_supply: '100',
        total_supply: '0',
        active_stage: stageChanged ? stageB : stageA,
        stages: [stageA, stageB],
      },
    })
  })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://opensea.io/collection/${SLUG}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  stageChanged = true
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(
    browser
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'The live stage changed. Check the collection again.' })
  ).toBeVisible({ timeout: 30_000 })
  expect(sendsOf(rpc.events)).toHaveLength(0)
})
