import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { mintWallets, walletFolder } from '../support/data'
import {
  SCATTER_CONTRACT,
  checkCollection,
  mockMintRpc,
  mockScatterNetwork,
  oneWallet,
  pinMintGas,
  seedMintPage,
} from '../support/mint'
import {
  SLUG,
  openExecutionLog,
  SCATTER_CHAIN_ID,
  RECORDED_ALLOWANCE,
  RECORDED_TOKEN,
  RECORDED_LIST_PAYMENTS,
  allowanceReads,
  APPROVE_SELECTOR,
  sendsOf,
  RECORDED_TOKEN_ADDRESS,
  RECORDED_AMOUNT,
  COVERING_BALANCE,
  SECOND_TOKEN_ADDRESS,
  shortAllowance,
  seedTokenList,
} from '../support/scatter'

test('an ERC-20 priced Scatter list marks the row eligible after reading balance and allowance', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Token Price')
  const wallet = oneWallet(folder)
  const calls = await mockScatterNetwork({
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

  // The build names the token and the wallet covers both reads, so Start is offered.
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()
  // Check sends nothing; the only chain traffic is the two view reads.
  expect(allowanceReads(rpc.calls)).toHaveLength(2)
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)

  // The Cost panel prices the task in the build's token, not the stage's ETH.
  await expect(screen.getByText('20 Basecat')).toHaveCount(2)
  await expect(screen.getByText(/ETH/)).toHaveCount(0)

  // One free build per wallet at quantity 1.
  expect(calls.mintBodies).toHaveLength(1)
  expect(calls.mintBodies[0]?.lists).toEqual([{ id: 'basecat', quantity: 1 }])
})

test('a build allowance answer marks that row Needs approval and logs what it needs, before any wallet signs', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Batch Allowance')
  const wallets = mintWallets(3, folder.id)
  const [first, second] = wallets
  if (!first || !second) throw new Error('mintWallets(3) returned too few')
  // The list states the native currency, so only a build can tell that this mint is
  // priced in a token, and only the second wallet's build does.
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    mint: (body) =>
      body.minterAddress?.toLowerCase() === second.address.toLowerCase()
        ? {
            erc20s: [RECORDED_ALLOWANCE],
            listPayments: RECORDED_LIST_PAYMENTS,
          }
        : {},
  })
  const rpc = await mockMintRpc({
    browser,
    wallets,
    tokenBalances: [
      { token: RECORDED_TOKEN, owner: second.address, balance: '25000000000000000000' },
    ],
    tokenAllowances: [
      {
        token: RECORDED_TOKEN,
        owner: second.address,
        spender: SCATTER_CONTRACT,
        allowance: '0',
      },
    ],
  })

  await seedMintPage(app, browser, folder, wallets)
  await checkCollection(
    browser,
    screen,
    folder,
    `https://scatter.art/c/${SLUG}`
  )

  const firstRow = screen.getByRole('row').filter({ hasText: first.address })
  const approvalRow = screen.getByRole('row').filter({ hasText: second.address })
  await expect(firstRow.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  await expect(
    approvalRow.getByText('Needs approval', { exact: true })
  ).toBeVisible()

  // The log names the token, its amount, the spender, the balance and the allowance.
  const log = await openExecutionLog(screen, second.address)
  await expect(log).toContainText('20 Basecat')
  await expect(log).toContainText('20000000000000000000 base units')
  await expect(log).toContainText('Basecat')
  await expect(log).toContainText('decimals 18')
  await expect(log).toContainText(`Spender ${SCATTER_CONTRACT}`)
  await expect(log).toContainText('Wallet balance 25000000000000000000')
  await expect(log).toContainText('wallet allowance 0')
  await expect(log).toContainText('short by')
  await browser.keyboard.press('Escape')

  // One build per wallet was read, so the verdict stays on the row that caused it.
  expect(calls.mintBodies).toHaveLength(3)
  // The approval is the run's job, so the verdict alone no longer refuses the start.
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeEnabled()
  expect(rpc.events.filter((event) => event.kind === 'send')).toHaveLength(0)
})

test('a wallet short of the token is Blocked and names the shortfall', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Token Shortfall')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    mint: {
      erc20s: [RECORDED_ALLOWANCE],
      listPayments: RECORDED_LIST_PAYMENTS,
    },
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: [wallet],
    tokenBalances: [
      { token: RECORDED_TOKEN, owner: wallet.address, balance: '5000000000000000000' },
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
  await expect(row.getByText('Blocked', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  // A balance below the token amount outranks the allowance question.
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('short by')
  await expect(log).toContainText('15 Basecat')
  await browser.keyboard.press('Escape')

  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeDisabled()
  expect(rpc.events).toHaveLength(0)
})

test('an allowance whose token cannot be resolved blocks without a chain read', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Token Unresolved')
  const wallet = oneWallet(folder)
  await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [{ id: 'public', name: 'Public', walletLimit: 1 }],
    mint: { erc20s: [{ address: '', amount: '1' }] },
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
  await expect(row.getByText('Blocked', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  // An unreadable requirement is a task block, so nothing is read from the chain.
  expect(allowanceReads(rpc.calls)).toHaveLength(0)
  await expect(screen.getByRole('button', { name: 'Start mint' })).toBeDisabled()
  expect(rpc.events).toHaveLength(0)
})

test('a covering allowance sends only the mint', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Covered')
  const wallet = oneWallet(folder)
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The run re-read the allowance, found it covers the amount, and signed the mint alone.
  const sends = sendsOf(rpc.events)
  expect(sends.map((event) => event.to)).toEqual([SCATTER_CONTRACT])

  const mint = sends[0]
  if (mint === undefined) throw new Error('the run sent no mint')
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(`Mint ${mint.txHash}.`)
  await expect(log).not.toContainText('Approval 0x')
})

test('a stale allowance is re-read at run time before the mint is sent', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Stale Allowance')
  const wallet = oneWallet(folder)
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // Check read a covering allowance. The wallet then spends it on another list, so a
  // run that trusted the check would sign the mint alone and revert on chain.
  rpc.setAllowance({
    token: RECORDED_TOKEN,
    owner: wallet.address,
    spender: SCATTER_CONTRACT,
    allowance: '0',
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  const sends = sendsOf(rpc.events)
  expect(sends.map((event) => event.to)).toEqual([
    RECORDED_TOKEN_ADDRESS,
    SCATTER_CONTRACT,
  ])

  const approval = sends[0]
  const mint = sends[1]
  if (approval === undefined || mint === undefined) {
    throw new Error('the run did not send the approval and the mint')
  }
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(`Approval ${approval.txHash}`)
  await expect(log).toContainText(`Mint ${mint.txHash}.`)
})

test('a pinned gas limit applies to the approval and the mint', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Approval Gas')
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

  // The same fee fields a native mint reads, including the pinned limit.
  await screen.getByRole('button', { name: 'Advanced Gas' }).click()
  await screen.getByLabel('Gas Limit').fill('300000')
  await screen.getByLabel('Max Fee (Gwei)').fill('1')
  await screen.getByLabel('Priority Fee (Gwei)').fill('0.1')
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // Both transactions are signed with the operator's limit, not an estimate.
  const sends = sendsOf(rpc.events)
  expect(sends.map((event) => event.gas)).toEqual(['300000', '300000'])
})

test('a short allowance approves the exact amount and then mints', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Granted')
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

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The approval goes first, to the token, and the mint behind it to the collection.
  const sends = sendsOf(rpc.events)
  expect(
    sends.map((event) => `${event.to} ${event.data.slice(0, 10)}`)
  ).toEqual([
    `${RECORDED_TOKEN_ADDRESS} ${APPROVE_SELECTOR}`,
    `${SCATTER_CONTRACT} 0x4a21a2df`,
  ])

  const approval = sends[0]
  if (approval === undefined) throw new Error('the run sent no approval')
  // The approval names the collection as spender and the build's exact base-unit amount.
  expect([
    `0x${approval.data.slice(34, 74)}`,
    BigInt(`0x${approval.data.slice(74, 138)}`),
  ]).toEqual([SCATTER_CONTRACT, RECORDED_AMOUNT])

  const mint = sends[1]
  if (mint === undefined) throw new Error('the run sent no mint')
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(`Approval ${approval.txHash}`)
  await expect(log).toContainText(`Mint ${mint.txHash}.`)
})

test('a run-time short balance fails the row before any transaction', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Run Shortfall')
  const wallet = oneWallet(folder)
  const balance = (RECORDED_AMOUNT / 4n).toString()
  // Check reads a small request against the same balance and passes, so the row starts.
  // The run reads the build's real amount and stops before it signs anything.
  let builds = 0
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    mint: () => {
      builds += 1
      return {
        erc20s: [
          builds === 1
            ? { address: RECORDED_TOKEN, amount: balance }
            : RECORDED_ALLOWANCE,
        ],
        listPayments: RECORDED_LIST_PAYMENTS,
      }
    },
    balances: [{ token: RECORDED_TOKEN, owner: wallet.address, balance }],
    allowances: [shortAllowance(wallet.address)],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The run's own balance read is what stopped it, and it stopped before signing.
  expect(sendsOf(rpc.events)).toHaveLength(0)
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('Balance check failed')
  await expect(log).toContainText('15 Basecat')
})

test('a short balance on the second token fails before any approval is sent', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Two Token Shortfall')
  const wallet = oneWallet(folder)
  const secondAmount = (RECORDED_AMOUNT / 4n).toString()
  // Check sees only the first token, so the row starts. The run's own build asks for
  // both, and the second token's balance is the one that fails.
  let builds = 0
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    mint: () => {
      builds += 1
      return builds === 1
        ? {
            erc20s: [RECORDED_ALLOWANCE],
            listPayments: RECORDED_LIST_PAYMENTS,
          }
        : {
            erc20s: [
              RECORDED_ALLOWANCE,
              { address: SECOND_TOKEN_ADDRESS, amount: secondAmount },
            ],
            listPayments: RECORDED_LIST_PAYMENTS,
          }
    },
    balances: [
      { token: RECORDED_TOKEN, owner: wallet.address, balance: COVERING_BALANCE },
      { token: SECOND_TOKEN_ADDRESS, owner: wallet.address, balance: '0' },
    ],
    allowances: [
      shortAllowance(wallet.address),
      shortAllowance(wallet.address, SECOND_TOKEN_ADDRESS),
    ],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // Every balance is read first, so the second token's shortfall costs no gas and the
  // first token is never approved for a mint that cannot run.
  expect(sendsOf(rpc.events)).toHaveLength(0)
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('Balance check failed')
  await expect(log).toContainText('base units of')
})

test('a failed allowance read fails the row before any transaction', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Read Failure')
  const wallet = oneWallet(folder)
  const secondAmount = (RECORDED_AMOUNT / 4n).toString()
  // Check sees the first token, so the row starts. The run's build asks for both, and
  // the second token's read answers an RPC error.
  let builds = 0
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    mint: () => {
      builds += 1
      return builds === 1
        ? {
            erc20s: [RECORDED_ALLOWANCE],
            listPayments: RECORDED_LIST_PAYMENTS,
          }
        : {
            erc20s: [
              RECORDED_ALLOWANCE,
              { address: SECOND_TOKEN_ADDRESS, amount: secondAmount },
            ],
            listPayments: RECORDED_LIST_PAYMENTS,
          }
    },
    failCalls: [SECOND_TOKEN_ADDRESS],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Eligible', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // A read the run cannot complete stops the wallet before it signs anything.
  expect(sendsOf(rpc.events)).toHaveLength(0)
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('Balance check failed')
  await expect(log).toContainText('execution reverted')
})

test('a reverted approval stops the mint', async ({ app, browser, screen }) => {
  const folder = walletFolder('Scatter Approval Revert')
  const wallet = oneWallet(folder)
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    allowances: [shortAllowance(wallet.address)],
    revertTo: [RECORDED_TOKEN],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The approval was the only send: the mint behind it was never signed.
  const sends = sendsOf(rpc.events)
  expect(sends.map((event) => event.to)).toEqual([RECORDED_TOKEN_ADDRESS])

  const approval = sends[0]
  if (approval === undefined) throw new Error('the run sent no approval')
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(`Approval ${approval.txHash}`)
  await expect(log).toContainText('Approval failed')
})

test('a mint revert after an approval keeps both hashes', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Mint Revert')
  const wallet = oneWallet(folder)
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    allowances: [shortAllowance(wallet.address)],
    revertTo: [SCATTER_CONTRACT],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // The approval landed and the mint after it reverted, so both hashes stay.
  const sends = sendsOf(rpc.events)
  expect(sends.map((event) => event.to)).toEqual([
    RECORDED_TOKEN_ADDRESS,
    SCATTER_CONTRACT,
  ])

  const [approval, mint] = sends
  if (approval === undefined || mint === undefined) {
    throw new Error('the run did not send the approval and the mint')
  }
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(`Approval ${approval.txHash}`)
  await expect(log).toContainText(`Mint ${mint.txHash}.`)
  await expect(log).toContainText('Mint failed: the transaction reverted.')
})

test('a re-check keeps the approval hash of the failed run', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Record Kept')
  const wallet = oneWallet(folder)
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    allowances: [shortAllowance(wallet.address)],
    revertTo: [RECORDED_TOKEN],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const approval = sendsOf(rpc.events)[0]
  if (approval === undefined) throw new Error('the run sent no approval')

  // The next Check re-reads the wallet and restores the Needs approval verdict. The
  // approval already on chain stays in the log, so its hash is not lost.
  await screen.getByRole('button', { name: 'Check' }).click()
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(`Approval ${approval.txHash}`)
})

test('two allowance entries approve in sequence, then the mint', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Two Tokens')
  const wallet = oneWallet(folder)
  const secondToken = SECOND_TOKEN_ADDRESS
  const secondAmount = (RECORDED_AMOUNT / 4n).toString()
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    mint: {
      erc20s: [
        RECORDED_ALLOWANCE,
        { address: secondToken, amount: secondAmount },
      ],
      listPayments: RECORDED_LIST_PAYMENTS,
    },
    balances: [
      { token: RECORDED_TOKEN, owner: wallet.address, balance: COVERING_BALANCE },
      { token: secondToken, owner: wallet.address, balance: secondAmount },
    ],
    allowances: [
      shortAllowance(wallet.address),
      shortAllowance(wallet.address, secondToken),
    ],
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // Each allowance is granted before the next, and the mint spends both last.
  expect(sendsOf(rpc.events).map((event) => event.to)).toEqual([
    RECORDED_TOKEN_ADDRESS,
    secondToken.toLowerCase(),
    SCATTER_CONTRACT,
  ])
})

test('an abort after the approval is broadcast logs it and sends no mint', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Approval Stop')
  const wallet = oneWallet(folder)
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    allowances: [shortAllowance(wallet.address)],
    sendDelayMs: 1_500,
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  await expect(row.getByText('Approving', { exact: true })).toBeVisible({
    timeout: 30_000,
  })
  // Stop only once the approval reached the node: a stop before the broadcast sends
  // nothing and exercises a different branch.
  await expect
    .poll(() => sendsOf(rpc.events).length, { timeout: 30_000 })
    .toBe(1)

  await screen.getByRole('button', { name: 'Stop' }).click()
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 30_000,
  })

  const sends = sendsOf(rpc.events)
  expect(sends.map((event) => event.to)).toEqual([RECORDED_TOKEN_ADDRESS])

  const approval = sends[0]
  if (approval === undefined) throw new Error('the run sent no approval')
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText(`Approval ${approval.txHash}`)
  await expect(log).toContainText('Mint not sent')
})

test('a stop before anything is sent fails the row and leaves no run status', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Scatter Stop Before Send')
  const wallet = oneWallet(folder)
  // The run's build is held, so the stop lands before any transaction can be signed.
  const { rpc } = await seedTokenList({
    app,
    browser,
    screen,
    folder,
    wallets: [wallet],
    allowances: [shortAllowance(wallet.address)],
    mintDelayMs: 3_000,
  })

  const row = screen.getByRole('row').filter({ hasText: wallet.address })
  await expect(row.getByText('Needs approval', { exact: true })).toBeVisible({
    timeout: 60_000,
  })

  await pinMintGas(screen)
  await screen.getByRole('button', { name: 'Start mint' }).click()
  // The row marks the run before the held build resolves, so the stop lands mid-build
  // rather than before the run reached the batch.
  await expect(row.getByText('Minting', { exact: true })).toBeVisible({
    timeout: 10_000,
  })
  await screen.getByRole('button', { name: 'Stop' }).click()

  // The row records why the run ended instead of staying Minting forever.
  await expect(row.getByText('Failed', { exact: true })).toBeVisible({
    timeout: 30_000,
  })
  const log = await openExecutionLog(screen, wallet.address)
  await expect(log).toContainText('stopped before anything was sent')
  await browser.keyboard.press('Escape')
  expect(sendsOf(rpc.events)).toHaveLength(0)
})
