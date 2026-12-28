import type { Browser } from '@e2e-dev/web'
import type { JsonValue } from 'e2e'

/** One unclaimed request the host guard aborted. */
export type UnclaimedRequest = { method: string; url: string }

export type OpenSeaGuard = { readonly unclaimed: readonly UnclaimedRequest[] }

export type RecordedQuery = {
  maker: string | null
  collection: string | null
  limit: string | null
  next: string | null
}

export type RecordedRequest = {
  method: string
  url: string
  apiKey: string | null
  query: RecordedQuery
}

/**
 * What one mocked route saw. The counters are live: a test reads them after
 * the UI has settled, and `urls` keeps arrival order for diagnosis.
 */
export type RequestCounter = {
  readonly count: number
  readonly urls: readonly string[]
  readonly requests: readonly RecordedRequest[]
}

export type AuthCounter = RequestCounter & {
  readonly bodies: readonly unknown[]
}

export type EligibilityCounter = RequestCounter & {
  readonly unauthorizedCount: number
  readonly unauthorizedRequests: readonly RecordedRequest[]
}

export type PaginatedBody =
  | JsonValue
  | readonly JsonValue[]
  | ((context: { next: string | null; request: RecordedRequest }) => JsonValue)

export type PaginatedSource =
  | { body: PaginatedBody }
  | { pages: Readonly<Record<string, JsonValue>> }

type MutableCounter = {
  count: number
  urls: string[]
  requests: RecordedRequest[]
}

type MutableEligibilityCounter = MutableCounter & {
  unauthorizedCount: number
  unauthorizedRequests: RecordedRequest[]
}

type MutableAuthCounter = MutableCounter & { bodies: unknown[] }

type Route = Parameters<Parameters<Browser['route']>[1]>[0]

function newCounter(): MutableCounter {
  return { count: 0, urls: [], requests: [] }
}

function newAuthCounter(): MutableAuthCounter {
  return { ...newCounter(), bodies: [] }
}

function newEligibilityCounter(): MutableEligibilityCounter {
  return { ...newCounter(), unauthorizedCount: 0, unauthorizedRequests: [] }
}

function apiKeyOf(headers: Record<string, string | undefined>): string | null {
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === 'x-api-key') return value ?? null
  }
  return null
}

function recordedOf(route: Route): RecordedRequest {
  const url = new URL(route.request.url)
  return {
    method: route.request.method,
    url: route.request.url,
    apiKey: apiKeyOf(route.request.headers),
    query: {
      maker: url.searchParams.get('maker'),
      collection: url.searchParams.get('collection'),
      limit: url.searchParams.get('limit'),
      next: url.searchParams.get('next'),
    },
  }
}

function record(counter: MutableCounter, request: RecordedRequest): void {
  counter.count += 1
  counter.urls.push(request.url)
  counter.requests.push(request)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isPlainObject(
  value: JsonValue,
): value is { readonly [key: string]: JsonValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function resolveArrayPage(
  pages: readonly JsonValue[],
  next: string | null,
  sequence: number,
): JsonValue {
  if (pages.length === 0) throw new Error('pagination fixture has no pages')
  if (next === null) return pages[0] as JsonValue
  const hasCursors = pages.some(
    (page) => isPlainObject(page) && typeof page.next === 'string',
  )
  if (hasCursors) {
    const index = pages.findIndex(
      (page) => isPlainObject(page) && page.next === next,
    )
    if (index === -1 || index + 1 >= pages.length) {
      throw new Error(`unknown pagination cursor: ${next}`)
    }
    return pages[index + 1] as JsonValue
  }
  const numeric = Number(next)
  const index = Number.isInteger(numeric) && numeric >= 0 ? numeric : sequence
  const page = pages[index]
  if (page === undefined) throw new Error(`unknown pagination cursor: ${next}`)
  return page
}

function resolveBody(
  source: PaginatedSource,
  request: RecordedRequest,
  sequence: number,
): JsonValue {
  if ('pages' in source) {
    const key = request.query.next ?? ''
    if (!Object.hasOwn(source.pages, key)) {
      throw new Error(`unknown pagination cursor: ${key}`)
    }
    return source.pages[key] as JsonValue
  }
  const body = source.body
  if (typeof body === 'function') {
    return body({ next: request.query.next, request })
  }
  if (Array.isArray(body)) {
    return resolveArrayPage(body as readonly JsonValue[], request.query.next, sequence)
  }
  return body as JsonValue
}

async function answer(
  route: Route,
  counter: MutableCounter,
  body: JsonValue,
  status = 200,
): Promise<void> {
  const request = recordedOf(route)
  record(counter, request)
  await route.fulfill({ status, json: body })
}

async function servePage(
  route: Route,
  counter: MutableCounter,
  source: PaginatedSource,
  sequence: number,
): Promise<void> {
  const request = recordedOf(route)
  record(counter, request)
  const body = resolveBody(source, request, sequence)
  await route.fulfill({ status: 200, json: body })
}

function parseJsonPost(postData: string | undefined): unknown {
  try {
    return JSON.parse(postData ?? '')
  } catch {
    return undefined
  }
}

function readField(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)[key]
    : undefined
}

/**
 * Aborts every `api.opensea.io` request no later route claims. The newest
 * route wins, so register it before the specific OpenSea mocks; a path a test
 * did not anticipate then fails instead of reaching the network.
 */
export async function guardOpenSeaHost(
  browser: Browser,
): Promise<OpenSeaGuard> {
  const unclaimed: UnclaimedRequest[] = []
  await browser.route('**/api.opensea.io/**', async (route) => {
    unclaimed.push({
      method: route.request.method,
      url: route.request.url,
    })
    await route.abort()
  })
  return { unclaimed }
}

/**
 * Answers `GET /collections/{slug}` for one slug. The pattern is anchored at
 * the slug, so `/collections/{slug}/stats` is not swallowed.
 */
export async function mockCollection(
  browser: Browser,
  options: { slug: string; body: JsonValue },
): Promise<RequestCounter> {
  const counter = newCounter()
  const pattern = new RegExp(
    `/api/v2/collections/${escapeRegExp(options.slug)}$`,
  )
  await browser.route(pattern, async (route) => {
    await answer(route, counter, options.body)
  })
  return counter
}

/** Answers `GET /drops/{slug}`, the drop schedule the mint pages read. */
export async function mockDrop(
  browser: Browser,
  options: { slug: string; body: JsonValue },
): Promise<RequestCounter> {
  const counter = newCounter()
  const pattern = new RegExp(
    `/api/v2/drops/${escapeRegExp(options.slug)}$`,
  )
  await browser.route(pattern, async (route) => {
    await answer(route, counter, options.body)
  })
  return counter
}

/**
 * Answers `GET /drops/{slug}/eligibility`. When `token` is set, a request that
 * does not carry it as a bearer token gets a 401 and is not counted.
 */
export async function mockEligibility(
  browser: Browser,
  options: { slug: string; body: JsonValue; token?: string },
): Promise<EligibilityCounter> {
  const counter = newEligibilityCounter()
  const pattern = new RegExp(
    `/api/v2/drops/${escapeRegExp(options.slug)}/eligibility$`,
  )
  await browser.route(pattern, async (route) => {
    if (
      options.token !== undefined &&
      route.request.headers.authorization !== `Bearer ${options.token}`
    ) {
      counter.unauthorizedCount += 1
      counter.unauthorizedRequests.push(recordedOf(route))
      await route.fulfill({ status: 401, json: { errors: ['unauthorized'] } })
      return
    }
    await answer(route, counter, options.body)
  })
  return counter
}

/** Answers the account-NFT page the held-token scans paginate. */
export async function mockHoldings(
  browser: Browser,
  options: { chain: string; address: string } & PaginatedSource,
): Promise<RequestCounter> {
  const counter = newCounter()
  let sequence = 0
  const pattern = new RegExp(
    `/api/v2/chain/${escapeRegExp(options.chain)}/account/${escapeRegExp(
      options.address,
    )}/nfts(?:\\?.*)?$`,
    'i',
  )
  await browser.route(pattern, async (route) => {
    const current = sequence
    sequence += 1
    await servePage(route, counter, options, current)
  })
  return counter
}

/** Answers the rarity batch the portfolio scan ranks its holdings with. */
export async function mockRarityBatch(
  browser: Browser,
  options: { body: JsonValue },
): Promise<RequestCounter> {
  const counter = newCounter()
  await browser.route(/\/api\/v2\/nfts\/batch$/, async (route) => {
    await answer(route, counter, options.body)
  })
  return counter
}

/**
 * Answers the active-listing page the cancel tab reads. The same path takes the
 * listing POST, so a non-GET request falls through to whichever route claims it.
 */
export async function mockActiveListings(
  browser: Browser,
  options: { slug: string } & PaginatedSource,
): Promise<RequestCounter> {
  const counter = newCounter()
  let sequence = 0
  const pattern = new RegExp(
    `/api/v2/listings/collection/${escapeRegExp(options.slug)}/all(?:\\?.*)?$`,
  )
  await browser.route(pattern, async (route) => {
    if (route.request.method !== 'GET') {
      await route.fallback()
      return
    }
    const current = sequence
    sequence += 1
    await servePage(route, counter, options, current)
  })
  return counter
}

/** Answers the collection-offer page instant sell reads on scan. */
export async function mockCollectionOffers(
  browser: Browser,
  options: { slug: string } & PaginatedSource,
): Promise<RequestCounter> {
  const counter = newCounter()
  let sequence = 0
  const pattern = new RegExp(
    `/api/v2/offers/collection/${escapeRegExp(options.slug)}(?:\\?.*)?$`,
  )
  await browser.route(pattern, async (route) => {
    const current = sequence
    sequence += 1
    await servePage(route, counter, options, current)
  })
  return counter
}

/**
 * Answers the eligibility sign-in pair, which the dev server otherwise proxies
 * to OpenSea. Both counters are returned because a test may assert the sign-in
 * happened once rather than twice. Request method and body are validated like
 * `server/auth.ts` does, so a malformed sign-in fails here as it would there.
 */
export async function mockAuth(
  browser: Browser,
  options: {
    message?: string
    token?: string
    expiresAt?: number
  } = {},
): Promise<{ nonce: AuthCounter; token: AuthCounter }> {
  const nonce = newAuthCounter()
  const token = newAuthCounter()

  await browser.route(/\/api\/auth\/nonce$/, async (route) => {
    const recorded = recordedOf(route)
    record(nonce, recorded)
    const payload = parseJsonPost(route.request.postData)
    nonce.bodies.push(payload ?? null)
    if (route.request.method !== 'POST') {
      await route.fulfill({ status: 405, json: { error: 'method not allowed' } })
      return
    }
    const address = readField(payload, 'address')
    if (typeof address !== 'string' || address === '') {
      await route.fulfill({ status: 400, json: { error: 'address is required' } })
      return
    }
    await route.fulfill({
      status: 200,
      json: { message: options.message ?? 'velox deterministic sign-in' },
    })
  })
  await browser.route(/\/api\/auth\/token$/, async (route) => {
    const recorded = recordedOf(route)
    record(token, recorded)
    const payload = parseJsonPost(route.request.postData)
    token.bodies.push(payload ?? null)
    if (route.request.method !== 'POST') {
      await route.fulfill({ status: 405, json: { error: 'method not allowed' } })
      return
    }
    const message = readField(payload, 'message')
    const signature = readField(payload, 'signature')
    if (
      typeof message !== 'string' ||
      message === '' ||
      typeof signature !== 'string' ||
      signature === ''
    ) {
      await route.fulfill({
        status: 400,
        json: { error: 'message and signature are required' },
      })
      return
    }
    await route.fulfill({
      status: 200,
      json: {
        token: options.token ?? 'e2e-open-sea-token',
        expiresAt: options.expiresAt ?? Date.now() + 3_600_000,
      },
    })
  })

  return { nonce, token }
}
