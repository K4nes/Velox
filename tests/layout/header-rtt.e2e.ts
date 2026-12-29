import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { JsonValue, Screen } from 'e2e'
import type { Browser, WebApp } from '@e2e-dev/web'
import { FIXED_NOW, pinWalletChain } from '../support/data'
import { seedVelox } from '../support/seed'

const API_KEY = 'secret-key-do-not-leak'
const ALCHEMY_HOST = 'robinhood-mainnet.g.alchemy.com'
const RPC_TEMPLATE = `https://${ALCHEMY_HOST}/v2/{key}`
const CHAIN_ID = '0x1237'
const ALCHEMY_ROUTE = /robinhood-mainnet\.g\.alchemy\.com/
const SEQUENCER_ROUTE = /sequencer\.mainnet\.chain\.robinhood\.com/
const DEFAULT_RPC_ROUTE = /rpc\.mainnet\.chain\.robinhood\.com/

type TestInput = { app: WebApp; browser: Browser; screen: Screen }

function alchemyRobinhood() {
  return {
    kind: 'rpc',
    id: 'rpc:alchemy',
    name: 'Alchemy',
    provider: 'alchemy',
    order: 0,
    autoFallback: true,
    credentials: [{ id: 'alchemy-key', value: API_KEY }],
    endpoints: [
      { id: 'robinhood-alchemy', chain: 'robinhood', url: RPC_TEMPLATE, probe: null },
    ],
    updatedAt: FIXED_NOW,
  }
}

async function answerChainId(browser: Browser, url: RegExp): Promise<void> {
  await browser.route(url, async (route) => {
    const posted = JSON.parse(route.request.postData ?? '{}') as {
      id?: JsonValue
      method?: string
    }
    if (posted.method === 'eth_chainId') {
      await route.fulfill({
        status: 200,
        json: { jsonrpc: '2.0', id: posted.id ?? null, result: CHAIN_ID },
      })
      return
    }
    await route.fulfill({
      status: 200,
      json: {
        jsonrpc: '2.0',
        id: posted.id ?? null,
        error: { code: -32601, message: 'unmocked method' },
      },
    })
  })
}

async function openWithAlchemyRpc(input: TestInput): Promise<void> {
  await pinWalletChain(input.browser, 'robinhood')
  await answerChainId(input.browser, ALCHEMY_ROUTE)
  await answerChainId(input.browser, SEQUENCER_ROUTE)
  // The first open has no seeded connection yet and probes the chain default.
  await answerChainId(input.browser, DEFAULT_RPC_ROUTE)

  await input.app.open('/mint/tasks')
  await seedVelox(
    input.browser,
    { connections: [alchemyRobinhood()] },
    { clear: ['connections'] }
  )
  await input.app.open('/mint/tasks')
}

async function openRttBreakdown(input: TestInput): Promise<void> {
  await input.screen.getByLabel('RPC latency').click()
  await expect(input.screen.getByRole('dialog')).toBeVisible()
  // The probe settles once Re-ping is enabled, so rows are on screen.
  await expect(
    input.screen.getByRole('button', { name: 'Re-ping' })
  ).toBeEnabled()
}

test('the header RTT pill shows the active chain and its measured latency', async ({
  app,
  browser,
  screen,
}) => {
  await openWithAlchemyRpc({ app, browser, screen })

  await expect(screen.getByLabel('RPC latency')).toContainText(
    /Robinhood.*\d+\s*ms/
  )
})

test('clicking the RTT pill lists the endpoint host in the breakdown', async ({
  app,
  browser,
  screen,
}) => {
  await openWithAlchemyRpc({ app, browser, screen })
  await openRttBreakdown({ app, browser, screen })

  await expect(screen.getByText(ALCHEMY_HOST)).toBeVisible()
})

test('the RTT breakdown offers Re-ping', async ({
  app,
  browser,
  screen,
}) => {
  await openWithAlchemyRpc({ app, browser, screen })
  await openRttBreakdown({ app, browser, screen })

  await expect(screen.getByRole('button', { name: 'Re-ping' })).toBeVisible()
})

test('the RTT breakdown never exposes the RPC API key in the DOM', async ({
  app,
  browser,
  screen,
}) => {
  await openWithAlchemyRpc({ app, browser, screen })
  await openRttBreakdown({ app, browser, screen })

  await expect(browser.locator('body')).not.toContainText(API_KEY)
})
