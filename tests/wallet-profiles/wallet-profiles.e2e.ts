import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { walletFolder, walletRow } from '../support/data'
import { mockRpc } from '../support/rpc'
import { seedVelox } from '../support/seed'
import { countVeloxRows } from '../support/db'

const PUBLIC_RPC = /ethereum-rpc\.publicnode\.com/
const ONE_ETH = '0xde0b6b3a7640000'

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
