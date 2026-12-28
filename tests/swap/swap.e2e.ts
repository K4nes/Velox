import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { JsonValue } from 'e2e'
import { keccak256 } from 'viem'
import { generatePrivateKey } from 'viem/accounts'
import { relayCurrency } from '@/config/swap-assets'
import { testRpc, mintWallets, walletFolder, walletRow } from '../support/data'
import {
  guardRelayHost,
  relaySingleQuoteFixture,
} from '../support/fixtures/relay'
import { mockRpc, word } from '../support/rpc'
import { seedVelox } from '../support/seed'

const RPC_URL = 'http://127.0.0.1:8545'
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
const BALANCE = 10n ** 18n

test('a funded wallet gets a quote and an enabled swap', async ({
  app,
  browser,
  screen,
}) => {
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545(?:\/.*)?$/,
    chainId: '0x1',
    ethCall: { '0x70a08231': word(BALANCE) },
  })

  await guardRelayHost(browser)
  let quoteBody: Record<string, JsonValue> | null = null
  await browser.route('**/api.relay.link/quote/v2', async (route) => {
    quoteBody = JSON.parse(route.request.postData ?? '{}') as Record<
      string,
      JsonValue
    >
    await route.fulfill({
      status: 200,
      json: {
        requestId: 'e2e-swap-quote',
        details: {
          operation: 'wrap',
          currencyOut: {
            amount: '100000000000000000',
            minimumAmount: '99000000000000000',
          },
        },
        steps: [
          {
            kind: 'transaction',
            id: 'deposit',
            items: [
              {
                data: { to: WETH, data: '0x1234', value: '0', chainId: 1 },
                check: {},
              },
            ],
          },
        ],
      },
    })
  })

  const folder = walletFolder('Swap')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  await app.open('/swap')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [testRpc('ethereum', RPC_URL)],
  })
  await app.open('/swap')

  await expect(screen.getByText('WETH → ETH')).toBeVisible()
  await expect(
    screen.getByRole('button', { name: 'Select wallets to swap' })
  ).toBeDisabled()

  await screen
    .getByRole('button', { name: /Select wallets \(\d+ selected\)/ })
    .click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')
  await screen.getByLabel(`Amount for ${wallet.label}`).fill('0.1')

  await expect(screen.getByText(/^≈ 0\.1 ETH$/)).toBeVisible()
  await expect(
    screen.getByRole('button', { name: 'Swap 1 wallet' })
  ).toBeEnabled()
  expect(quoteBody, 'the quote request carries the default spec').toEqual({
    user: wallet.address,
    recipient: wallet.address,
    refundTo: wallet.address,
    originChainId: 1,
    destinationChainId: 1,
    originCurrency: WETH,
    destinationCurrency: relayCurrency({ kind: 'native' }),
    amount: '100000000000000000',
    tradeType: 'EXACT_INPUT',
  })
  expect(rpc.count('eth_sendRawTransaction'), 'the preview must not write').toBe(
    0
  )
})

test('page state survives a round trip through another page', async ({
  app,
  browser,
  screen,
}) => {
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545(?:\/.*)?$/,
    chainId: '0x1',
    ethCall: { '0x70a08231': word(BALANCE) },
    allowWrites: true,
  })

  // The quote answers only when the test releases it, so the run is still quoting
  // while the operator visits another page.
  const released = Promise.withResolvers<void>()
  let holdQuote = false
  const quoteBodies: Record<string, JsonValue>[] = []

  await guardRelayHost(browser)
  await browser.route('**/api.relay.link/quote/v2', async (route) => {
    quoteBodies.push(
      JSON.parse(route.request.postData ?? '{}') as Record<string, JsonValue>
    )
    if (holdQuote) await released.promise
    await route.fulfill({
      status: 200,
      json: {
        requestId: 'e2e-swap-keep',
        details: {
          operation: 'wrap',
          currencyOut: {
            amount: '100000000000000000',
            minimumAmount: '99000000000000000',
          },
        },
        steps: [
          {
            kind: 'transaction',
            id: 'deposit',
            items: [
              {
                data: { to: WETH, data: '0x1234', value: '0', chainId: 1 },
              },
            ],
          },
        ],
      },
    })
  })
  const indexer: { calls: number; body: Record<string, JsonValue> | null } = {
    calls: 0,
    body: null,
  }
  await browser.route('**/api.relay.link/transactions/index', async (route) => {
    indexer.calls += 1
    indexer.body = JSON.parse(route.request.postData ?? '{}') as Record<
      string,
      JsonValue
    >
    await route.fulfill({ status: 200, json: {} })
  })

  const folder = walletFolder('Swap Keep')
  const [wallet] = mintWallets(1, folder.id)
  if (wallet === undefined) throw new Error('mintWallets(1) returned no wallet')

  await app.open('/swap')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [testRpc('ethereum', RPC_URL)],
  })
  await app.open('/swap')

  await screen
    .getByRole('button', { name: /Select wallets \(\d+ selected\)/ })
    .click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')

  const destination = screen.getByRole('combobox', {
    name: 'Destination chain',
  })
  await destination.click()
  await screen.getByRole('option', { name: 'Base' }).click()
  await screen.getByRole('button', { name: '1%' }).click()
  await screen.getByLabel(`Amount for ${wallet.label}`).fill('0.1')

  await expect(
    screen.getByText('WETH → ETH · Ethereum → Base'),
  ).toBeVisible()
  await expect(screen.getByText(/^≈ 0\.1 ETH$/)).toBeVisible()
  await expect(
    screen.getByRole('button', { name: 'Swap 1 wallet' }),
  ).toBeEnabled()

  await screen.getByRole('link', { name: 'Settings' }).click()
  await expect(
    screen.getByRole('combobox', { name: 'Origin chain' }),
  ).toHaveCount(0)
  await screen.getByRole('link', { name: 'Swap' }).click()

  await expect(
    screen.getByRole('button', { name: /Select wallets/ }),
  ).toHaveText('Select wallets (1 selected)')
  await expect(
    screen.getByRole('combobox', { name: 'Origin chain' }),
  ).toHaveText('Ethereum')
  await expect(destination).toHaveText('Base')
  await expect(
    screen.getByRole('combobox', { name: 'Sell asset' }),
  ).toHaveText('WETH · Wrapped Ether')
  await expect(screen.getByRole('combobox', { name: 'Buy asset' })).toHaveText(
    'ETH · Ether',
  )
  await expect(
    screen.getByRole('button', { name: '1%' }),
  ).toHaveAttribute('aria-pressed', 'true')
  const amount = screen.getByLabel(`Amount for ${wallet.label}`)
  await expect(amount).toHaveValue('0.1')
  await expect(screen.getByText(/^≈ 0\.1 ETH$/)).toBeVisible()

  const row = screen.getByRole('row').filter({ hasText: wallet.label })
  holdQuote = true
  await screen.getByRole('button', { name: 'Swap 1 wallet' }).click()
  await expect(row).toContainText('Quoting')

  await screen.getByRole('link', { name: 'Settings' }).click()
  await expect(
    screen.getByRole('combobox', { name: 'Origin chain' }),
  ).toHaveCount(0)
  await screen.getByRole('link', { name: 'Swap' }).click()
  await expect(row).toContainText('Quoting')

  released.resolve()
  await expect(row).toContainText('Done')
  await expect(screen.getByText('1 of 1 done')).toBeVisible()
  expect(rpc.count('eth_sendRawTransaction')).toBe(1)
  expect(quoteBodies.at(-1), 'the quote carries the chosen slippage').toEqual({
    user: wallet.address,
    recipient: wallet.address,
    refundTo: wallet.address,
    originChainId: 1,
    destinationChainId: 8453,
    originCurrency: WETH,
    destinationCurrency: relayCurrency({ kind: 'native' }),
    amount: '100000000000000000',
    tradeType: 'EXACT_INPUT',
    slippageTolerance: '100',
  })
  const raw = rpc.calls.find(
    (call) => call.method === 'eth_sendRawTransaction'
  )?.params[0]
  if (typeof raw !== 'string') throw new Error('no raw transaction was sent')
  const txHash = keccak256(raw as `0x${string}`)
  expect(indexer.calls, 'the deposit is indexed once').toBe(1)
  expect(indexer.body, 'the deposit index payload').toEqual({
    txHash,
    chainId: 1,
  })
})

test('Ink routes a swap quote through Relay', async ({
  app,
  browser,
  screen,
}) => {
  await mockRpc(browser, {
    url: /rpc-gel\.inkonchain\.com/,
    chainId: '0xdef1',
    balance: `0x${BALANCE.toString(16)}`,
  })

  let quoted: Record<string, JsonValue> | null = null
  await guardRelayHost(browser)
  await browser.route('**/api.relay.link/quote/v2', async (route) => {
    quoted = JSON.parse(route.request.postData ?? '{}') as Record<
      string,
      JsonValue
    >
    await route.fulfill({
      status: 200,
      json: {
        requestId: 'e2e-swap-ink',
        details: {
          operation: 'swap',
          currencyOut: {
            amount: '100000000000000000',
            minimumAmount: '99000000000000000',
          },
        },
        steps: [
          {
            kind: 'transaction',
            id: 'deposit',
            items: [
              {
                data: {
                  to: '0x4cd00e387622c35bddb9b4c962c136462338bc31',
                  data: '0x1234',
                  value: '0',
                  chainId: 57073,
                },
                check: {},
              },
            ],
          },
        ],
      },
    })
  })

  const folder = walletFolder('Ink Swap')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  await app.open('/swap')
  await seedVelox(browser, { folders: [folder], wallets: [wallet] })
  await app.open('/swap')

  await screen.getByRole('combobox', { name: 'Origin chain' }).click()
  await screen.getByRole('option', { name: 'Ink' }).click()
  await screen.getByRole('combobox', { name: 'Destination chain' }).click()
  await screen.getByRole('option', { name: 'Base' }).click()

  await screen
    .getByRole('button', { name: /Select wallets \(\d+ selected\)/ })
    .click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')
  await screen.getByLabel(`Amount for ${wallet.label}`).fill('0.1')

  await expect(screen.getByText('ETH → ETH · Ink → Base')).toBeVisible()
  await expect(screen.getByText(/^≈ 0\.1 ETH$/)).toBeVisible()
  expect(quoted, 'Ink quote request body').toEqual({
    user: wallet.address,
    recipient: wallet.address,
    refundTo: wallet.address,
    originChainId: 57073,
    destinationChainId: 8453,
    originCurrency: relayCurrency({ kind: 'native' }),
    destinationCurrency: relayCurrency({ kind: 'native' }),
    amount: '100000000000000000',
    tradeType: 'EXACT_INPUT',
  })
})

test('a wrap step notifies Relay through /transactions/single', async ({
  app,
  browser,
  screen,
}) => {
  const rpc = await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545(?:\/.*)?$/,
    chainId: '0x1',
    ethCall: { '0x70a08231': word(BALANCE) },
    allowWrites: true,
  })

  await guardRelayHost(browser)
  await browser.route('**/api.relay.link/quote/v2', async (route) => {
    await route.fulfill({
      status: 200,
      json: relaySingleQuoteFixture({
        requestId: 'e2e-relay-single',
        operation: 'wrap',
        to: WETH,
        data: '0x1234',
      }),
    })
  })

  const single: { calls: number; body: Record<string, JsonValue> | null } = {
    calls: 0,
    body: null,
  }
  await browser.route(
    '**/api.relay.link/transactions/single',
    async (route) => {
      single.calls += 1
      single.body = JSON.parse(route.request.postData ?? '{}') as Record<
        string,
        JsonValue
      >
      await route.fulfill({ status: 200, json: {} })
    }
  )

  const folder = walletFolder('Single Index')
  const [wallet] = mintWallets(1, folder.id)
  if (!wallet) throw new Error('mintWallets(1) returned no wallet')

  await app.open('/swap')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [wallet],
    connections: [testRpc('ethereum', RPC_URL)],
  })
  await app.open('/swap')

  await screen
    .getByRole('button', { name: /Select wallets \(\d+ selected\)/ })
    .click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${folder.name}` })
    .click()
  await browser.keyboard.press('Escape')
  await screen.getByLabel(`Amount for ${wallet.label}`).fill('0.1')

  await expect(screen.getByText(/^≈ 0\.1 ETH$/)).toBeVisible()
  await screen.getByRole('button', { name: 'Swap 1 wallet' }).click()

  const row = screen.getByRole('row').filter({ hasText: wallet.label })
  await expect(row).toContainText('Done')

  const raw = rpc.calls.find(
    (call) => call.method === 'eth_sendRawTransaction'
  )?.params[0]
  if (typeof raw !== 'string') throw new Error('no raw transaction was sent')
  const txHash = keccak256(raw as `0x${string}`)

  expect(single.calls, 'single indexing is called once').toBe(1)
  expect(single.body, 'the single index payload').toEqual({
    tx: expect.any(String),
    chainId: '1',
    requestId: 'e2e-relay-single',
  })
  expect(
    JSON.parse(String(single.body?.tx)),
    'the single index payload carries the broadcast transaction'
  ).toEqual({
    from: wallet.address,
    to: WETH,
    data: '0x1234',
    value: '0',
    chainId: 1,
    txHash,
  })
})

test('Remove duplicates keeps one row per address', async ({
  app,
  browser,
  screen,
}) => {
  await mockRpc(browser, {
    url: /^http:\/\/127\.0\.0\.1:8545(?:\/.*)?$/,
    chainId: '0x1',
    ethCall: { '0x70a08231': word(BALANCE) },
  })

  const privateKey = generatePrivateKey()
  const first = walletFolder('Duplicate A')
  const second = walletFolder('Duplicate B')
  const a = walletRow({ label: 'dup-a', privateKey, folderId: first.id })
  const b = walletRow({ label: 'dup-b', privateKey, folderId: second.id })

  await app.open('/swap')
  await seedVelox(browser, {
    folders: [first, second],
    wallets: [a, b],
    connections: [testRpc('ethereum', RPC_URL)],
  })
  await app.open('/swap')

  await screen
    .getByRole('button', { name: /Select wallets \(\d+ selected\)/ })
    .click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${first.name}` })
    .click()
  await screen
    .getByRole('checkbox', { name: `Select all in ${second.name}` })
    .click()
  await browser.keyboard.press('Escape')

  await screen.getByRole('button', { name: 'Remove duplicates' }).click()

  await expect(screen.getByRole('row')).toHaveCount(2)
})
