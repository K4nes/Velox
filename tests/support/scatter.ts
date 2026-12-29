import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, WebApp } from '@e2e-dev/web'
import { expect } from 'e2e'
import type { Screen } from 'e2e'
import {
  SCATTER_CONTRACT,
  checkCollection,
  mockMintRpc,
  mockScatterNetwork,
  seedMintPage,
} from '../support/mint'
import type {
  MintEvent,
  ScatterMintAnswer,
  ScatterMintBody,
} from '../support/mint'
import type { FolderRow, WalletRow } from '../support/seed'

export const SLUG = 'scatter-drop'
export const URL_LABEL = 'Collection URL or slug (OpenSea / Scatter)'
export const TOKEN_ADDRESS = '0x1111111111111111111111111111111111111111'

export async function openExecutionLog(screen: Screen, walletAddress: string) {
  await screen
    .getByRole('button', { name: `Show execution log for ${walletAddress}` })
    .click()
  const log = screen.getByRole('dialog', { name: `Execution log for ${walletAddress}` })
  await expect(log.getByText('Execution log')).toBeVisible()
  return log
}


// Every Scatter collection in this suite is on Velox's Robinhood Chain, because the
// chain the drop carries is the one the mint request must state.
export const SCATTER_CHAIN_ID = 4663

export type RecordedMintBuild = {
  body: {
    erc20s?: { address: string; amount: string }[]
    listPayments?: {
      currencyAddress: string
      currencySymbol: string
      currencyDecimals: number
      unitPaymentValue: string
    }[]
  }
}

// The allowance a real ERC-20 build answered with, shared by every allowance test.
export const recordedMintBuild: RecordedMintBuild = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', 'contract', 'scatterMintErc20.json'),
    'utf8'
  )
)

export function recordedAllowance() {
  const allowance = recordedMintBuild.body.erc20s?.[0]
  if (allowance === undefined) {
    throw new Error('the recorded ERC-20 build has no allowance')
  }
  return allowance
}

// The module constant must be narrowed at the source: a top-level guard does not carry
// into the closures that read it.
export const RECORDED_ALLOWANCE = recordedAllowance()
export const RECORDED_TOKEN = RECORDED_ALLOWANCE.address
// The build's own display metadata: the only source for the token's symbol and decimals.
export const RECORDED_LIST_PAYMENTS = recordedMintBuild.body.listPayments ?? []

// The recorded build's allowance as the probe carries it, for verdict tests.
export const RECORDED_METADATA = RECORDED_LIST_PAYMENTS[0]
export const recordedAllowanceModel = {
  token: RECORDED_TOKEN as `0x${string}`,
  amount: BigInt(RECORDED_ALLOWANCE.amount),
  spender: SCATTER_CONTRACT as `0x${string}`,
  ...(RECORDED_METADATA
    ? {
        symbol: RECORDED_METADATA.currencySymbol,
        decimals: RECORDED_METADATA.currencyDecimals,
      }
    : {}),
}

// The two `eth_call` selectors Check may read: ERC-20 balanceOf and allowance.
export const allowanceReads = (calls: { selector: string }[]) =>
  calls.filter(
    (call) => call.selector === '0x70a08231' || call.selector === '0xdd62ed3e'
  )

/** The `approve(address,uint256)` selector a granted allowance carries. */
export const APPROVE_SELECTOR = '0x095ea7b3'

export type SendEvent = Extract<MintEvent, { kind: 'send' }>

/** Every transaction the mocked chain broadcast, in send order. */
export const sendsOf = (events: MintEvent[]) =>
  events.filter((event): event is SendEvent => event.kind === 'send')

// The mock decodes a serialized transaction's target in lower case, so the token a test
// compares against is the same address in that case.
export const RECORDED_TOKEN_ADDRESS = RECORDED_TOKEN.toLowerCase()
// The recorded build's base-unit amount, and a balance that covers it.
export const RECORDED_AMOUNT = BigInt(RECORDED_ALLOWANCE.amount)
export const COVERING_BALANCE = ((RECORDED_AMOUNT * 5n) / 4n).toString()

// A second real ERC-20, so a two-token build names a token the recorded build does not.
export const SECOND_TOKEN_ADDRESS = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

/** A wallet that holds the recorded token and has granted none of it. */
export const shortAllowance = (owner: string, token = RECORDED_TOKEN) => ({
  token,
  owner,
  spender: SCATTER_CONTRACT,
  allowance: '0',
})

export type TokenListOptions = {
  app: WebApp
  browser: Browser
  screen: Screen
  folder: FolderRow
  wallets: WalletRow[]
  /** The build's answer. The recorded allowance by default. */
  mint?: ScatterMintAnswer | ((body: ScatterMintBody) => ScatterMintAnswer)
  balances?: { token: string; owner: string; balance: string }[]
  allowances?: { token: string; owner: string; spender: string; allowance: string }[]
  /** Fails the receipt of a send to one of these targets, and leaves the rest alone. */
  revertTo?: string[]
  /** Holds a wallet's broadcast response open, so a stop can arrive mid-send. */
  sendDelayMs?: number
  /** Holds every build response open, so a stop can arrive mid-build. */
  mintDelayMs?: number
  /** Tokens whose balance and allowance reads answer an RPC error. */
  failCalls?: string[]
}

/**
 * Seeds one ERC-20-priced Scatter list and checks it. The build asks for the recorded
 * allowance and the wallet holds and has granted it, so a test starts from an `Eligible`
 * row and overrides only the part its subject turns on.
 */
export async function seedTokenList(options: TokenListOptions) {
  const { app, browser, screen, folder, wallets } = options
  // The stage price states the token so the Cost panel reads in it; the build's own
  // listPayments is what names the symbol and decimals.
  const calls = await mockScatterNetwork({
    browser,
    slug: SLUG,
    chainId: SCATTER_CHAIN_ID,
    lists: [
      {
        id: 'public',
        name: 'Public',
        price: '20',
        currencySymbol: 'Basecat',
        currencyAddress: RECORDED_TOKEN,
        decimals: 18,
        walletLimit: 1,
      },
    ],
    mint: options.mint ?? {
      erc20s: [RECORDED_ALLOWANCE],
      listPayments: RECORDED_LIST_PAYMENTS,
    },
    mintDelayMs: options.mintDelayMs,
  })
  const rpc = await mockMintRpc({
    browser,
    wallets: wallets.map((wallet) => ({
      address: wallet.address,
      sendDelayMs: options.sendDelayMs,
    })),
    revertTo: options.revertTo,
    failCalls: options.failCalls,
    tokenBalances:
      options.balances ??
      wallets.map((wallet) => ({
        token: RECORDED_TOKEN,
        owner: wallet.address,
        balance: COVERING_BALANCE,
      })),
    tokenAllowances:
      options.allowances ??
      wallets.map((wallet) => ({
        token: RECORDED_TOKEN,
        owner: wallet.address,
        spender: SCATTER_CONTRACT,
        allowance: RECORDED_ALLOWANCE.amount,
      })),
  })

  await seedMintPage(app, browser, folder, wallets)
  await checkCollection(browser, screen, folder, `https://scatter.art/c/${SLUG}`)

  return { calls, rpc }
}

/** Counts the OpenSea sign-in requests a task makes; a Scatter task must make none. */
export async function countOpenSeaAuth(browser: Browser): Promise<{ calls: number }> {
  const calls = { calls: 0 }
  await browser.route('**/api/auth/**', async (route) => {
    calls.calls += 1
    await route.fulfill({
      status: 500,
      json: { error: 'a Scatter task has no OpenSea credential to warm' },
    })
  })
  return calls
}

