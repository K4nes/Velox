import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { walletFolder } from '../support/data'
import {
  SCATTER_CONTRACT,
  SCATTER_NO_LIMIT,
  SCATTER_OPEN_END,
  checkCollection,
  mockMintNetwork,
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
  TOKEN_ADDRESS,
  openExecutionLog,
  SCATTER_CHAIN_ID,
  RECORDED_ALLOWANCE,
  RECORDED_TOKEN,
  RECORDED_LIST_PAYMENTS,
  allowanceReads,
  sendsOf,
  RECORDED_TOKEN_ADDRESS,
  shortAllowance,
  seedTokenList,
} from '../support/scatter'

test('a Needs approval row starts and reaches Confirmed', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Approval Start')
  const wallet = oneWallet(folder)
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    allowances: [shortAllowance(wallet.address)],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The approval is the run's job, so the verdict no longer refuses the start.
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  expect(sendsOf(rpc.events)).toHaveLength(2)
})

test('a native list reads neither balance nor allowance', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Native Reads')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    mint: {},
  })
  const rpc = await mockMintRpc({ browser, wallets: [wallet] })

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
  // The native path keeps its old shape: no allowance read, no send.
  expect(allowanceReads(rpc.calls)).toHaveLength(0)
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The run pays the native price and grants nothing, so it reads neither value and
  // sends nothing to the token an ERC-20 build would name.
  expect(allowanceReads(rpc.calls)).toHaveLength(0)
  expect(
    sendsOf(rpc.events).filter((event) => event.to === RECORDED_TOKEN_ADDRESS)
  ).toHaveLength(0)
})

test('a native stage whose build is token-priced shows the build token in the cost panel', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Native Stage Token Build')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', price: '0.01', walletLimit: 1 }],
    mint: {
      erc20s: [RECORDED_ALLOWANCE],
      listPayments: RECORDED_LIST_PAYMENTS,
    },
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    tokenBalances: [
      { token: RECORDED_TOKEN, owner: wallet.address, balance: '25000000000000000000' },
    ],
    tokenAllowances: [
      {
        token: RECORDED_TOKEN,
        owner: wallet.address,
        spender: SCATTER_CONTRACT,
        allowance: '20000000000000000000',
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
  // The build's own payment metadata outranks the stage's native price.
  await expect(screen.getByText('20 Basecat')).toHaveCount(2)
  await expect(screen.getByText('0.0100 ETH')).toHaveCount(0)
  expect(allowanceReads(rpc.calls)).toHaveLength(2)
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)
})

test('a quantity above the checked quantity disables Start until Check runs again', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Quantity Verdict')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [
      {
        id: 'basecat',
        name: 'Basecat List',
        price: '20',
        currencySymbol: 'Basecat',
        currencyAddress: RECORDED_TOKEN,
        decimals: 18,
        walletLimit: SCATTER_NO_LIMIT,
      },
    ],
    mint: {
      erc20s: [RECORDED_ALLOWANCE],
      listPayments: RECORDED_LIST_PAYMENTS,
    },
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    tokenBalances: [
      { token: RECORDED_TOKEN, owner: wallet.address, balance: '50000000000000000000' },
    ],
    tokenAllowances: [
      {
        token: RECORDED_TOKEN,
        owner: wallet.address,
        spender: SCATTER_CONTRACT,
        allowance: '40000000000000000000',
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
  const start = screen.getByRole('button', { name: 'Start mint' })
  await expect(start).toBeEnabled()

  // The check priced quantity 1, so a larger task quantity is no longer covered.
  await screen.getByLabel('Quantity', { exact: true }).fill('3')
  await expect(start).toBeDisabled()
  await expect(start).toHaveAttribute('title', /Check again/)
  await expect(screen.getByText('60 Basecat', { exact: true })).toBeVisible()

  // Check again prices the new quantity and finds the balance short.
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(row.getByText('Blocked', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('short by 10 Basecat')
  await browser.keyboard.press('Escape')

  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeDisabled()
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)
})

test('a failed allowance read marks the row Failed and refuses Start', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Allowance Read Failure')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [
      {
        id: 'basecat',
        name: 'Basecat List',
        price: '20',
        currencySymbol: 'Basecat',
        currencyAddress: RECORDED_TOKEN,
        decimals: 18,
        walletLimit: 1,
      },
    ],
    mint: {
      erc20s: [RECORDED_ALLOWANCE],
      listPayments: RECORDED_LIST_PAYMENTS,
    },
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    callError: 'execution reverted',
  })

  await seedMintPage(app, browser, folder, [wallet])
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('execution reverted')
  await browser.keyboard.press('Escape')

  // The token position is unknown, so neither Start nor arming may proceed.
  const start = screen.getByRole('button', { name: 'Start mint' })
  await expect(start).toBeDisabled()
  await expect(start).toHaveAttribute('title', /could not be checked/)
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)
})

test('a token with no build metadata reads its symbol and decimals on chain', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter On-Chain Metadata')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [
      { id: 'public', name: 'Public', price: '0.01', walletLimit: 1 },
    ],
    mint: { erc20s: [RECORDED_ALLOWANCE] },
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    tokenMetadata: [
      { token: RECORDED_TOKEN, symbol: 'Basecat', decimals: 18 },
    ],
    tokenBalances: [
      { token: RECORDED_TOKEN, owner: wallet.address, balance: '25000000000000000000' },
    ],
    tokenAllowances: [
      {
        token: RECORDED_TOKEN,
        owner: wallet.address,
        spender: SCATTER_CONTRACT,
        allowance: '0',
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
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('symbol Basecat, decimals 18')
  await browser.keyboard.press('Escape')

  // Without build metadata the panel still prices the token, not the stage's ETH. The
  // unit price and the total for one mintable wallet both read in the token.
  await expect(screen.getByText('20 Basecat', { exact: true })).toHaveCount(2)
  expect(
    rpc.calls.filter((call) => call.selector === '0x95d89b41')
  ).toHaveLength(1)
  expect(
    rpc.calls.filter((call) => call.selector === '0x313ce567')
  ).toHaveLength(1)
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)
})

test('a Needs approval row keeps arming enabled on an open list the provider did not mark active', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Arm Approval')
  const wallet = oneWallet(folder)
  const now = Date.now()
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [
      {
        id: 'first',
        name: 'First',
        price: '0.01',
        walletLimit: 1,
        startTime: new Date(now - 120_000).toISOString(),
        endTime: SCATTER_OPEN_END,
      },
      {
        id: 'second',
        name: 'Second',
        price: '0.01',
        walletLimit: 1,
        startTime: new Date(now - 60_000).toISOString(),
        endTime: SCATTER_OPEN_END,
      },
    ],
    mint: (body) =>
      body.lists?.[0]?.id === 'second'
        ? {
            erc20s: [RECORDED_ALLOWANCE],
            listPayments: RECORDED_LIST_PAYMENTS,
          }
        : {},
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    tokenBalances: [
      {
        token: RECORDED_TOKEN,
        owner: wallet.address,
        balance: '25000000000000000000',
      },
    ],
    tokenAllowances: [
      {
        token: RECORDED_TOKEN,
        owner: wallet.address,
        spender: SCATTER_CONTRACT,
        allowance: '0',
      },
    ],
    nowMs: now,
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
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()

  // The second list is open by its own window but is not the provider's active list,
  // so the same button arms instead of starting. The run grants the allowance, so the
  // verdict does not take the arm away.
  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Second' }).click()
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()
  await expect(screen.getByText('Mint opens in')).toHaveCount(0)
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)
})

test('a missing token ID refusal blocks the row with the provider wording', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Token ID')
  const wallet = oneWallet(folder)
  const callMessage = 'Token ID is required for this collection'
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    refuseMint: () => ({
      status: 422,
      body: { error: callMessage },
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
  // The log carries the provider's own wording, not a rewrite.
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(callMessage)
  await browser.keyboard.press('Escape')
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeDisabled()

  expect(calls.mintBodies).toHaveLength(1)
  expect(calls.mintBodies[0]?.lists).toEqual([{ id: 'public', quantity: 1 }])
  expect(rpc.events).toHaveLength(0)
})

test('any other build refusal marks the row failed with its message', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Build Failure')
  const wallet = oneWallet(folder)
  const message = 'Scatter build failed'
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    refuseMint: () => ({ status: 500, body: { error: message } }),
  })
  const rpc = await mockMintRpc({ browser, wallets: [wallet] })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(message)
  await browser.keyboard.press('Escape')
  // A failed build refuses the batch and the start until a new Check answers it.
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeDisabled()
  expect(rpc.events).toHaveLength(0)
})

test('changing the Stage clears the verdict and probes the new list', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Stage Probe')
  const wallet = oneWallet(folder)
  const now = Date.now()
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [
      {
        id: 'first',
        name: 'First',
        price: '0.01',
        walletLimit: 1,
        startTime: new Date(now - 120_000).toISOString(),
        endTime: SCATTER_OPEN_END,
      },
      {
        id: 'second',
        name: 'Second',
        price: '0.01',
        walletLimit: 1,
        startTime: new Date(now - 60_000).toISOString(),
        endTime: SCATTER_OPEN_END,
      },
    ],
    // The picker change is asserted against the probe hold, so the hold has to outlast
    // the assertion that reads it.
    mintDelayMs: 1_500,
    mint: (body) =>
      body.lists?.[0]?.id === 'second'
        ? {
            erc20s: [RECORDED_ALLOWANCE],
            listPayments: RECORDED_LIST_PAYMENTS,
          }
        : {},
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    tokenBalances: [
      { token: RECORDED_TOKEN, owner: wallet.address, balance: '25000000000000000000' },
    ],
    tokenAllowances: [
      {
        token: RECORDED_TOKEN,
        owner: wallet.address,
        spender: SCATTER_CONTRACT,
        allowance: '0',
      },
    ],
  })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  expect(calls.mintBodies).toHaveLength(1)
  expect(calls.mintBodies[0]?.lists).toEqual([{ id: 'first', quantity: 1 }])
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()

  // A new list clears the old verdict and gets its own probe. Start waits for the
  // verdict instead of re-opening on the stale rows.
  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Second' }).click()
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeDisabled()
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  expect(calls.mintBodies).toHaveLength(2)
  expect(calls.mintBodies[1]?.lists).toEqual([{ id: 'second', quantity: 1 }])
  // The verdict landed, and the run grants the allowance, so Start opens again.
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()

  // Back to the first list: the second list's verdict must not stick.
  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'First' }).click()
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  expect(calls.mintBodies).toHaveLength(3)
  expect(calls.mintBodies[2]?.lists).toEqual([{ id: 'first', quantity: 1 }])
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()
  expect(rpc.events).toHaveLength(0)
})

test('a successful build lifts a failed list read', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Recovered Read')
  const wallet = oneWallet(folder)
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    failMinters: [wallet.address],
  })
  const rpc = await mockMintRpc({ browser, wallets: [wallet] })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  await expect(row.getByRole('cell').nth(1)).toHaveText('No cap')
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()
  await expect(
    screen.getByRole('button', {
      name: `Show execution log for ${wallet.address}`,
    })
  ).toHaveCount(0)
  expect(calls.mintBodies).toHaveLength(1)
  expect(rpc.events).toHaveLength(0)
})

test('a stage change during Check wins and releases the probe hold', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter During Check')
  const wallet = oneWallet(folder)
  const now = Date.now()
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [
      {
        id: 'first',
        name: 'First',
        price: '0.01',
        walletLimit: 1,
        startTime: new Date(now - 120_000).toISOString(),
        endTime: SCATTER_OPEN_END,
      },
      {
        id: 'second',
        name: 'Second',
        price: '0.01',
        walletLimit: 1,
        startTime: new Date(now - 60_000).toISOString(),
        endTime: SCATTER_OPEN_END,
      },
    ],
    mintDelayMs: 400,
  })
  await mockMintRpc({ browser, wallets: [wallet], nowMs: now })

  await seedMintPage(app, browser, folder, [wallet])
  await screen.getByLabel(URL_LABEL).fill(`https://scatter.art/c/${SLUG}`)
  await selectFolder(browser, screen, folder)
  await screen.getByRole('button', { name: 'Check' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  await expect(screen.getByLabel('Stage')).toHaveText('First')

  // Re-check, then move the picker before the second probe settles.
  await screen.getByRole('button', { name: 'Check' }).click()
  await screen.getByLabel('Stage').click()
  await screen.getByRole('option', { name: 'Second' }).click()

  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  await expect(screen.getByLabel('Stage')).toHaveText('Second')
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()
  expect(calls.mintBodies.at(-1)?.lists).toEqual([{ id: 'second', quantity: 1 }])
})

test('a bare slug and a contract address keep routing to OpenSea', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Route')
  const wallet = oneWallet(folder)
  const scatter = await mockScatterNetwork({
    browser,
    slug: SLUG,
    lists: [{ id: 'public', name: 'Public' }],
  })
  await mockMintNetwork({
    browser,
    slug: SLUG,
    wallets: [{ address: wallet.address }],
  })

  await seedMintPage(app, browser, folder, [wallet])
  const row = screen.getByRole('row').filter({ hasText: wallet.address })

  await checkCollection(browser, screen, folder, SLUG)
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  // The field belongs to Scatter only, so the OpenSea card gains no control.
  await expect(screen.getByLabel('Token ID')).toHaveCount(0)

  // A 40-hex address is a collection identifier, not a Scatter slug.
  await screen.getByLabel(URL_LABEL).fill(TOKEN_ADDRESS)
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  expect(scatter.collections).toHaveLength(0)
})
