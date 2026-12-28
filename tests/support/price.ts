import type { Browser } from '@e2e-dev/web'
import type { JsonValue } from 'e2e'

export type PriceMock = {
  readonly count: number
  readonly keys: readonly (string | null)[]
  readonly paths: readonly string[]
  readonly methods: readonly string[]
}

type Tally = {
  count: number
  keys: (string | null)[]
  paths: string[]
  methods: string[]
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Answers `GET /api/price/eth-usdt`, with or without `?probe=1`, so the card
 * and the settings probe share one mock. The pattern pins the whole pathname
 * and the local app origin, so a client that drifts to another path or a
 * remote host does not stay green. A request that carried no key records
 * `null`, which is what the page sends when the server's own key would
 * answer; `paths` records the pathname plus query it asked for.
 */
export async function mockPrice(
  browser: Browser,
  options: {
    origin?: string
    price?: number
    updatedAt?: string
    status?: number | ((key: string | null) => number)
    body?: JsonValue | ((key: string | null) => JsonValue)
  } = {},
): Promise<PriceMock> {
  const tally: Tally = { count: 0, keys: [], paths: [], methods: [] }
  const pattern =
    options.origin !== undefined
      ? new RegExp(
          `^${escapeRegExp(new URL(options.origin).origin)}/api/price/eth-usdt(?:\\?probe=1)?$`,
        )
      : /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/api\/price\/eth-usdt(?:\?probe=1)?$/

  await browser.route(pattern, async (route) => {
    tally.count += 1
    const url = new URL(route.request.url)
    tally.paths.push(`${url.pathname}${url.search}`)
    tally.methods.push(route.request.method)
    const key = route.request.headers['x-cmc-api-key'] ?? null
    tally.keys.push(key)
    const status =
      typeof options.status === 'function' ? options.status(key) : options.status ?? 200
    const body =
      typeof options.body === 'function'
        ? options.body(key)
        : options.body ?? {
            price: options.price ?? 2_000,
            updatedAt: options.updatedAt ?? '2026-01-01T00:00:00.000Z',
          }
    await route.fulfill({ status, json: body })
  })

  return {
    get count() {
      return tally.count
    },
    get keys() {
      return tally.keys
    },
    get paths() {
      return tally.paths
    },
    get methods() {
      return tally.methods
    },
  }
}
