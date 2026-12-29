import { test } from '@e2e-dev/web'
import type { Browser } from '@e2e-dev/web'
import { expect } from 'e2e'
import { guardOpenSeaHost } from '../support/opensea'

async function prepareSettings(browser: Browser): Promise<void> {
  // Provider marks load from Iconify; a failed image hides itself, so an empty
  // 200 keeps the request off the network.
  await browser.route('**/api.iconify.design/**', async (route) => {
    await route.fulfill({ status: 200, body: '' })
  })
  await guardOpenSeaHost(browser)
}

test('settings offers only the built-in RPC providers', async ({
  app,
  browser,
  screen,
}) => {
  // Provider marks load from Iconify; a failed image hides itself, so an empty
  // 200 keeps the request off the network.
  await browser.route('**/api.iconify.design/**', async (route) => {
    await route.fulfill({ status: 200, body: '' })
  })

  await app.open('/settings')

  await expect(screen.getByRole('button', { name: /Alchemy/ })).toBeVisible()
  await expect(screen.getByRole('button', { name: /Ankr/ })).toBeVisible()
  // The custom-provider popover and the editable name field are gone; adding a
  // chain only means adding one of the provider's own endpoints.
  await expect(
    screen.getByRole('button', { name: 'Add provider' })
  ).toHaveCount(0)
  await expect(screen.getByLabel('Provider name')).toHaveCount(0)
})

test('only Alchemy offers an Ink endpoint', async ({
  app,
  browser,
  screen,
}) => {
  await browser.route('**/api.iconify.design/**', async (route) => {
    await route.fulfill({ status: 200, body: '' })
  })

  await app.open('/settings')

  await screen.getByRole('button', { name: /Alchemy/ }).click()
  await screen.getByRole('button', { name: 'Add endpoint' }).click()
  await expect(screen.getByRole('button', { name: 'Ink' })).toBeVisible()
  await browser.keyboard.press('Escape')

  await screen.getByRole('button', { name: /Ankr/ }).click()
  await screen.getByRole('button', { name: 'Add endpoint' }).click()
  await expect(screen.getByRole('button', { name: 'Ink' })).toHaveCount(0)
})

test('an accepted OpenSea key probe shows its latency', async ({
  app,
  browser,
  screen,
}) => {
  await prepareSettings(browser)
  await app.open('/settings')
  await screen.getByRole('button', { name: 'Add key' }).click()
  await screen.getByLabel('Key 1 value').fill('probe-key-200')
  await browser.route(
    /^https:\/\/api\.opensea\.io\/api\/v2\/collections\?limit=1$/,
    async (route) => {
      await route.fulfill({ status: 200, json: { collections: [] } })
    },
  )

  await screen.getByRole('button', { name: 'Test Key 1' }).click()

  // The header RPC latency also reads "<n> ms"; the probe badge sits in the
  // key row.
  await expect(
    browser
      .locator('span[data-slot="badge"]')
      .filter({ hasText: /^\d+ ms$/ }),
  ).toHaveText(/^\d+ ms$/)
})

test('a rejected OpenSea key probe shows Rejected', async ({
  app,
  browser,
  screen,
}) => {
  await prepareSettings(browser)
  await app.open('/settings')
  await screen.getByRole('button', { name: 'Add key' }).click()
  await screen.getByLabel('Key 1 value').fill('probe-key-401')
  await browser.route(
    /^https:\/\/api\.opensea\.io\/api\/v2\/collections\?limit=1$/,
    async (route) => {
      await route.fulfill({ status: 401, json: { errors: ['invalid key'] } })
    },
  )

  await screen.getByRole('button', { name: 'Test Key 1' }).click()

  await expect(screen.getByText('Rejected · 401')).toBeVisible()
})

test('a rate-limited OpenSea key probe shows Rate limited', async ({
  app,
  browser,
  screen,
}) => {
  await prepareSettings(browser)
  await app.open('/settings')
  await screen.getByRole('button', { name: 'Add key' }).click()
  await screen.getByLabel('Key 1 value').fill('probe-key-429')
  await browser.route(
    /^https:\/\/api\.opensea\.io\/api\/v2\/collections\?limit=1$/,
    async (route) => {
      await route.fulfill({ status: 429, json: { errors: ['rate limit'] } })
    },
  )

  await screen.getByRole('button', { name: 'Test Key 1' }).click()

  await expect(screen.getByText('Rate limited')).toBeVisible()
})

test('an Alchemy endpoint probe shows its latency', async ({
  app,
  browser,
  screen,
}) => {
  const key = 'alchemy-probe-key-1234'
  await prepareSettings(browser)
  await app.open('/settings')
  await screen.getByRole('button', { name: /Alchemy/ }).click()
  await screen.getByRole('button', { name: 'Add key' }).click()
  await screen.getByLabel('Key 1 value').fill(key)
  await screen.getByRole('button', { name: 'Add endpoint' }).click()
  await screen.getByRole('button', { name: 'Ethereum' }).click()
  await browser.route(
    `https://eth-mainnet.g.alchemy.com/v2/${key}`,
    async (route) => {
      await route.fulfill({
        status: 200,
        json: { jsonrpc: '2.0', id: 1, result: '0x10' },
      })
    },
  )

  await screen.getByRole('button', { name: 'Test endpoints' }).click()

  await expect(browser.locator('span[title^="Checked "]')).toHaveText(
    /^\d+ ms$/,
  )
})

test('a failing Alchemy endpoint probe shows Failed', async ({
  app,
  browser,
  screen,
}) => {
  const key = 'alchemy-fail-key-1234'
  await prepareSettings(browser)
  await app.open('/settings')
  await screen.getByRole('button', { name: /Alchemy/ }).click()
  await screen.getByRole('button', { name: 'Add key' }).click()
  await screen.getByLabel('Key 1 value').fill(key)
  await screen.getByRole('button', { name: 'Add endpoint' }).click()
  await screen.getByRole('button', { name: 'Ethereum' }).click()
  await browser.route(
    `https://eth-mainnet.g.alchemy.com/v2/${key}`,
    async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          jsonrpc: '2.0',
          id: 1,
          error: { code: -32000, message: 'boom' },
        },
      })
    },
  )

  await screen.getByRole('button', { name: 'Test endpoints' }).click()

  await expect(screen.getByText('Failed')).toBeVisible()
})

test('an added Alchemy endpoint persists after a reload', async ({
  app,
  browser,
  screen,
}) => {
  await prepareSettings(browser)
  await app.open('/settings')
  await screen.getByRole('button', { name: /Alchemy/ }).click()
  await screen.getByRole('button', { name: 'Add key' }).click()
  await screen.getByLabel('Key 1 value').fill('alchemy-save-key-1234')
  await screen.getByRole('button', { name: 'Add endpoint' }).click()
  await screen.getByRole('button', { name: 'Ethereum' }).click()
  await screen.getByRole('button', { name: 'Save' }).click()
  await expect(screen.getByText('Saved', { exact: true })).toBeVisible()

  await app.open('/settings')
  await screen.getByRole('button', { name: /Alchemy/ }).click()

  await expect(
    screen.getByRole('button', { name: 'Remove Ethereum endpoint' }),
  ).toBeVisible()
})

test('a removed Alchemy endpoint stays gone after a reload', async ({
  app,
  browser,
  screen,
}) => {
  await prepareSettings(browser)
  await app.open('/settings')
  await screen.getByRole('button', { name: /Alchemy/ }).click()
  await screen.getByRole('button', { name: 'Add key' }).click()
  await screen.getByLabel('Key 1 value').fill('alchemy-remove-key-1234')
  await screen.getByRole('button', { name: 'Add endpoint' }).click()
  await screen.getByRole('button', { name: 'Ethereum' }).click()
  await screen.getByRole('button', { name: 'Save' }).click()
  await expect(screen.getByText('Saved', { exact: true })).toBeVisible()

  await app.open('/settings')
  await screen.getByRole('button', { name: /Alchemy/ }).click()
  await screen
    .getByRole('button', { name: 'Remove Ethereum endpoint' })
    .click()
  await expect(screen.getByText('Unsaved')).toBeVisible()
  await screen.getByRole('button', { name: 'Save' }).click()
  await expect(screen.getByText('Unsaved')).not.toBeVisible()

  await app.open('/settings')
  await screen.getByRole('button', { name: /Alchemy/ }).click()

  await expect(
    screen.getByRole('button', { name: 'Remove Ethereum endpoint' }),
  ).toHaveCount(0)
})
