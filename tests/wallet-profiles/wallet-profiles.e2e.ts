import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { FIXED_NOW, walletFolder, walletRow } from '../support/data'
import { mockRpc } from '../support/rpc'
import { seedVelox } from '../support/seed'
import { countVeloxRows } from '../support/db'

const PUBLIC_RPC = /ethereum-rpc\.publicnode\.com/
const INK_RPC = /rpc-gel\.inkonchain\.com/
const ONE_ETH = '0xde0b6b3a7640000'
const TWO_ETH = '0x1bc16d674ec80000'

test('one address in two folders counts once in the page totals', async ({
  app,
  browser,
}) => {
  const privateKey = generatePrivateKey()
  const left = walletFolder('Shared Left')
  const right = walletFolder('Shared Right')
  const wallets = [
    walletRow({ label: 'shared-left', privateKey, folderId: left.id }),
    walletRow({ label: 'shared-right', privateKey, folderId: right.id }),
  ]

  // The default chain is Ethereum, and the seeded providers have no endpoint,
  // so the balances come from the public node.
  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [left, right], wallets })
  await app.open('/wallet-profiles')

  const totalWallets = browser.locator('dt:has-text("Total wallets") + dd')
  await expect(totalWallets).toHaveText('1')
  const totalBalance = browser.locator('dt:has-text("Total balance") + dd')
  await expect(totalBalance).toHaveText('1.0000 ETH')
})

test('importing a key already stored under a checksummed address skips it', async ({
  app,
  browser,
  screen,
}) => {
  const privateKey = generatePrivateKey()
  const folder = walletFolder('Duplicate Keys')
  const checksummed = privateKeyToAccount(privateKey).address
  const existing = walletRow({
    label: 'existing',
    privateKey,
    folderId: folder.id,
    // The seed carries the mixed-case form a restored backup can hold.
    address: `0x${checksummed.slice(2).toUpperCase()}`,
  })

  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [folder], wallets: [existing] })
  await app.open('/wallet-profiles')

  await screen.getByLabel('Import wallets').fill(`duplicate,${privateKey}`)
  await screen.getByRole('button', { name: 'Import', exact: true }).click()

  await expect(screen.getByText('1 already present')).toBeVisible()
  const rows = await browser.evaluate(countVeloxRows, 'wallets')
  expect(rows).toBe(1)
})

test('the chain selector offers Ink', async ({ app, browser, screen }) => {
  const folder = walletFolder('Ink Folder')
  const wallet = walletRow({
    label: 'ink-wallet',
    privateKey: generatePrivateKey(),
    folderId: folder.id,
  })

  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [folder], wallets: [wallet] })
  await app.open('/wallet-profiles')

  await screen.getByRole('combobox', { name: 'Chain' }).click()
  await expect(screen.getByRole('option', { name: 'Ink' })).toBeVisible()
})

test('a transient IndexedDB lock at launch retries instead of failing', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Retry Folder')
  const wallet = walletRow({
    label: 'retry-wallet',
    privateKey: generatePrivateKey(),
    folderId: folder.id,
  })

  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [folder], wallets: [wallet] })

  // WebKitGTK reports this while the previous app process still holds the
  // database after an updater relaunch; the first open fails and the next one
  // is allowed through.
  await browser.addInitScript(() => {
    const original = indexedDB.open.bind(indexedDB)
    let locked = true
    const factory = indexedDB as unknown as {
      open: (name: string, version?: number) => IDBOpenDBRequest
    }
    factory.open = (name, version) => {
      if (locked) {
        locked = false
        const request = {} as IDBOpenDBRequest
        Object.defineProperty(request, 'error', {
          configurable: true,
          value: new DOMException(
            'Unable to establish IDB database file',
            'UnknownError'
          ),
        })
        setTimeout(() => request.onerror?.(new Event('error')), 0)
        return request
      }
      return original(name, version)
    }
  })

  await app.open('/wallet-profiles')

  await expect(screen.getByText('retry-wallet')).toBeVisible()
  await expect(screen.getByText(/Wallet storage error/)).toHaveCount(0)
})

test('creating a folder adds it to the list', async ({ app, screen }) => {
  await app.open('/wallet-profiles')

  await screen.getByLabel('Folder name').fill('Created Folder')
  await screen.getByRole('button', { name: 'Create' }).click()

  await expect(
    screen.getByRole('heading', { name: 'Created Folder' }),
  ).toBeVisible()
})

test('deleting a folder removes it and its store row', async ({
  app,
  browser,
  screen,
}) => {
  await app.open('/wallet-profiles')
  await screen.getByLabel('Folder name').fill('Deleted Folder')
  await screen.getByRole('button', { name: 'Create' }).click()
  await expect(
    screen.getByRole('heading', { name: 'Deleted Folder' }),
  ).toBeVisible()

  await screen
    .getByRole('button', { name: 'Delete folder Deleted Folder' })
    .click()
  await screen.getByRole('button', { name: 'Delete folder' }).click()

  await expect(screen.getByText('No folders yet')).toBeVisible()
  expect(await browser.evaluate(countVeloxRows, 'folders')).toBe(0)
})

test('importing a wallet adds it to the active folder', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Import Folder')
  const privateKey = generatePrivateKey()
  const label = 'imported-wallet'

  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [folder] })
  await app.open('/wallet-profiles')

  await screen.getByLabel('Import wallets').fill(`${label},${privateKey}`)
  await screen.getByRole('button', { name: 'Import', exact: true }).click()

  await expect(screen.getByRole('row').filter({ hasText: label })).toBeVisible()
})

test('removing a wallet deletes its row and store entry', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Remove Wallet Folder')
  const wallet = walletRow({
    label: 'removed-wallet',
    privateKey: generatePrivateKey(),
    folderId: folder.id,
  })

  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [folder], wallets: [wallet] })
  await app.open('/wallet-profiles')
  const row = screen.getByRole('row').filter({ hasText: wallet.label })
  await expect(row).toBeVisible()

  // The row actions stay hidden until the row is hovered.
  await row.hover()
  await screen
    .getByRole('button', { name: `Remove ${wallet.label}` })
    .click()
  await screen.getByRole('button', { name: 'Remove wallet' }).click()

  await expect(row).toHaveCount(0)
  expect(await browser.evaluate(countVeloxRows, 'wallets')).toBe(0)
})

test('selecting Ink reads the Ink balance and persists the chain', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Ink Balance Folder')
  const wallet = walletRow({
    label: 'ink-balance-wallet',
    privateKey: generatePrivateKey(),
    folderId: folder.id,
  })

  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await mockRpc(browser, { url: INK_RPC, balance: TWO_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [folder], wallets: [wallet] })
  await app.open('/wallet-profiles')

  await screen.getByRole('combobox', { name: 'Chain' }).click()
  await screen.getByRole('option', { name: 'Ink' }).click()

  const totalBalance = browser.locator('dt:has-text("Total balance") + dd')
  await expect(totalBalance).toHaveText('2.0000 ETH')
  const stored = await browser.evaluate(() =>
    window.localStorage.getItem('wallet-chain'),
  )
  expect(stored).toBe('ink')
})

test('the selected Ink chain survives a reload', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Ink Persist Folder')
  const wallet = walletRow({
    label: 'ink-persist-wallet',
    privateKey: generatePrivateKey(),
    folderId: folder.id,
  })

  await mockRpc(browser, { url: PUBLIC_RPC, balance: ONE_ETH })
  await mockRpc(browser, { url: INK_RPC, balance: TWO_ETH })
  await app.open('/wallet-profiles')
  await seedVelox(browser, { folders: [folder], wallets: [wallet] })
  await app.open('/wallet-profiles')

  await screen.getByRole('combobox', { name: 'Chain' }).click()
  await screen.getByRole('option', { name: 'Ink' }).click()
  await app.open('/wallet-profiles')

  await expect(screen.getByRole('combobox', { name: 'Chain' })).toHaveText('Ink')
})

test('a failed balance read leaves the other balance and marks the total unknown', async ({
  app,
  browser,
  screen,
}) => {
  const folder = walletFolder('Partial Balance Folder')
  const first = walletRow({
    label: 'first-wallet',
    privateKey: generatePrivateKey(),
    folderId: folder.id,
  })
  const second = {
    ...walletRow({
      label: 'second-wallet',
      privateKey: generatePrivateKey(),
      folderId: folder.id,
    }),
    createdAt: FIXED_NOW + 1,
  }

  await browser.route(PUBLIC_RPC, async (route) => {
    const request = JSON.parse(route.request.postData ?? '{}') as {
      id?: number | null
      method?: string
      params?: string[]
    }
    const id = request.id ?? null
    if (request.method === 'eth_getBalance') {
      const address = String(request.params?.[0] ?? '').toLowerCase()
      if (address === first.address.toLowerCase()) {
        await route.fulfill({
          status: 200,
          json: { jsonrpc: '2.0', id, result: ONE_ETH },
        })
      } else {
        await route.fulfill({
          status: 200,
          json: {
            jsonrpc: '2.0',
            id,
            error: { code: -32000, message: 'rate limited' },
          },
        })
      }
      return
    }
    await route.fulfill({
      status: 200,
      json: { jsonrpc: '2.0', id, result: '0x1' },
    })
  })
  await app.open('/wallet-profiles')
  await seedVelox(browser, {
    folders: [folder],
    wallets: [first, second],
  })
  await app.open('/wallet-profiles')

  const balances = browser.locator('tbody tr td:nth-child(3)')
  await expect(balances).toHaveText(['1.0000 ETH', '—'])
  await expect(screen.getByRole('alert')).toContainText(
    '1 balance could not be read.',
  )
  const totalBalance = browser.locator('dt:has-text("Total balance") + dd')
  await expect(totalBalance).toHaveText('—')
})
