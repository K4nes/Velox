import type { Browser } from '@e2e-dev/web'
import type { JsonValue } from 'e2e'

/** One token transfer as the test supplies it, before the raw shape. */
export type ExplorerTransfer = {
  hash: string
  blockNumber: number
  from: string
  to: string
  token: string
  standard: 'ERC-20' | 'ERC-721' | 'ERC-1155'
  tokenId?: string
  /** Base units for an ERC-20, the quantity for an ERC-1155. */
  units?: number | bigint
  decimals?: number
}

/** One transaction and the token legs inside it. */
export type ExplorerTransaction = {
  hash: string
  from: string
  to: string
  value?: bigint
  internals?: { from: string; to: string; value: bigint }[]
  transfers?: ExplorerTransfer[]
}

export type BlockscoutMock = {
  readonly urls: readonly string[]
}

const DEFAULT_EXPLORER_API = 'https://robinhoodchain.blockscout.com/api/v2'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function transferJson(entry: ExplorerTransfer): Record<string, JsonValue> {
  let total: Record<string, JsonValue>
  if (entry.standard === 'ERC-721') {
    total = { token_id: entry.tokenId ?? null }
  } else if (entry.standard === 'ERC-1155') {
    total = {
      token_id: entry.tokenId ?? null,
      value: String(entry.units ?? 1),
      decimals: '0',
    }
  } else {
    total = { value: String(entry.units ?? 0), decimals: String(entry.decimals ?? 18) }
  }

  return {
    transaction_hash: entry.hash,
    block_number: entry.blockNumber,
    from: { hash: entry.from },
    to: { hash: entry.to },
    total,
    token: {
      address_hash: entry.token,
      decimals: String(entry.decimals ?? 18),
    },
    token_type: entry.standard,
  }
}

function page(
  items: Record<string, JsonValue>[],
  url: URL,
  pageSize: number | undefined,
): JsonValue {
  if (pageSize === undefined) return { items, next_page_params: null }

  const raw = url.searchParams.get('page')
  const parsed = raw === null ? 1 : Number(raw)
  const current = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1
  const start = (current - 1) * pageSize
  const next =
    start + pageSize < items.length ? { page: current + 1 } : null

  return { items: items.slice(start, start + pageSize), next_page_params: next }
}

/**
 * Answers the Blockscout routes the PnL card reads: the address transfer list
 * filtered by standard, then each transaction's root, internals and token legs.
 * A path no test supplied is a 404, so a fixture gap fails the read instead of
 * reaching the network. The address list is served newest first, as the
 * explorer does. `pageSize` slices every list with `next_page_params` pages,
 * and leaving it out keeps each route a single page.
 */
export async function mockBlockscout(
  browser: Browser,
  options: {
    transfers: Record<string, ExplorerTransfer[]>
    transactions: Record<string, ExplorerTransaction>
    explorerApi?: string
    pageSize?: number
  },
): Promise<BlockscoutMock> {
  const urls: string[] = []
  const base = (options.explorerApi ?? DEFAULT_EXPLORER_API).replace(/\/+$/, '')
  const pattern = new RegExp(`^${escapeRegExp(base)}/`)
  const pageSize = options.pageSize

  await browser.route(pattern, async (route) => {
    const url = new URL(route.request.url)
    urls.push(url.toString())
    const segments = url.pathname.split('/').filter(Boolean)
    const kind = segments[2]
    const id = segments[3]?.toLowerCase()
    const leaf = segments[4]

    if (kind === 'addresses' && id !== undefined && leaf === 'token-transfers') {
      const types = url.searchParams.get('type')?.split(',') ?? []
      const token = url.searchParams.get('token')?.toLowerCase()
      const items = (options.transfers[id] ?? []).filter(
        (entry) =>
          (types.length === 0 || types.includes(entry.standard)) &&
          (token === undefined || entry.token.toLowerCase() === token),
      )
      await route.fulfill({
        status: 200,
        json: page(items.map(transferJson), url, pageSize),
      })
      return
    }

    if (kind === 'transactions' && id !== undefined) {
      const transaction = options.transactions[id]
      if (transaction === undefined) {
        await route.fulfill({ status: 404, json: { message: 'unmocked transaction' } })
        return
      }

      if (leaf === 'internal-transactions') {
        const items = (transaction.internals ?? []).map((entry) => ({
          from: { hash: entry.from },
          to: { hash: entry.to },
          value: entry.value.toString(),
        }))
        await route.fulfill({
          status: 200,
          json: page(items, url, pageSize),
        })
        return
      }

      if (leaf === 'token-transfers') {
        const items = (transaction.transfers ?? []).map(transferJson)
        await route.fulfill({
          status: 200,
          json: page(items, url, pageSize),
        })
        return
      }

      if (leaf === undefined) {
        await route.fulfill({
          status: 200,
          json: {
            from: { hash: transaction.from },
            to: { hash: transaction.to },
            value: (transaction.value ?? 0n).toString(),
          },
        })
        return
      }
    }

    await route.fulfill({ status: 404, json: { message: 'unmocked route' } })
  })

  return {
    get urls() {
      return urls
    },
  }
}
