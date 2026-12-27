import assert from 'node:assert/strict'
import { test } from 'node:test'

// Type stripping is unflagged from Node 22.18 and 23.6. Older releases in the
// repo's supported range cannot load the .ts module, so the case is skipped
// there instead of turning the suite red.
const [major, minor] = process.versions.node.split('.').map(Number)
const stripsTypes =
  major >= 24 || (major === 22 && minor >= 18) || (major === 23 && minor >= 6)
const skip = stripsTypes ? false : 'needs Node >= 22.18 for type stripping'

const originalFetch = globalThis.fetch
const originalNow = Date.now

async function load() {
  return import('../server/price.ts')
}

function restoreGlobals() {
  globalThis.fetch = originalFetch
  Date.now = originalNow
}

async function guarded(body) {
  try {
    return await body()
  } finally {
    restoreGlobals()
  }
}

function quoteBody(price = 3000.25, updatedAt = '2026-01-01T00:00:00.000Z') {
  return { data: { quote: { USDT: { price, last_updated: updatedAt } } } }
}

function jsonResponse(body, options = {}) {
  return new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    statusText: options.statusText,
    headers: { 'content-type': 'application/json' },
  })
}

function request({ key, method = 'GET', url = 'http://localhost/api/price/eth-usdt' } = {}) {
  const headers = new Headers()
  if (key !== undefined) headers.set('x-cmc-api-key', key)
  return new Request(url, { method, headers })
}

function requestWithRawKey(value) {
  return {
    method: 'GET',
    url: 'http://localhost/api/price/eth-usdt',
    headers: {
      get: (name) => (name.toLowerCase() === 'x-cmc-api-key' ? value : null),
    },
  }
}

function stubFetch(responder) {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    return responder(String(url), init, calls.length)
  }
  return calls
}

test('a non-GET request is rejected with 405', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()

    const response = await handlePrice(
      new Request('http://localhost/api/price/eth-usdt', { method: 'POST' }),
      'env-key-method',
    )

    assert.equal(response.status, 405)
    assert.deepEqual(await response.json(), { error: 'method not allowed' })
  }),
)

test('a header key longer than the line limit is rejected', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()

    const response = await handlePrice(request({ key: 'k'.repeat(129) }), 'env-key-long')

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: 'invalid x-cmc-api-key header' })
  }),
)

test('a header key with a control character is rejected', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()

    for (const value of ['abc\x01def', 'abc\x7fdef']) {
      const response = await handlePrice(requestWithRawKey(value), 'env-key-control')
      assert.equal(response.status, 400, JSON.stringify(value))
      assert.deepEqual(await response.json(), { error: 'invalid x-cmc-api-key header' })
    }
  }),
)

test('a header key is trimmed before it is forwarded', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    const calls = stubFetch(() => jsonResponse(quoteBody()))

    const response = await handlePrice(requestWithRawKey('  trimmed-key-123  '), 'env-key-trim')

    assert.equal(response.status, 200)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].init.headers['X-CMC_PRO_API_KEY'], 'trimmed-key-123')
  }),
)

test('a header key outranks the environment key', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    const calls = stubFetch(() => jsonResponse(quoteBody()))

    const response = await handlePrice(
      request({ key: 'header-key-precedence' }),
      'env-key-precedence',
    )

    assert.equal(response.status, 200)
    assert.equal(calls[0].init.headers['X-CMC_PRO_API_KEY'], 'header-key-precedence')
  }),
)

test('an absent header key falls back to the environment key', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    const calls = stubFetch(() => jsonResponse(quoteBody()))

    const response = await handlePrice(request(), 'env-key-fallback')

    assert.equal(response.status, 200)
    assert.equal(calls[0].init.headers['X-CMC_PRO_API_KEY'], 'env-key-fallback')
  }),
)

test('an empty header and environment key answer 503', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    let fetched = false
    globalThis.fetch = async () => {
      fetched = true
      return jsonResponse(quoteBody())
    }

    const response = await handlePrice(request(), '')

    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), { error: 'CMC_API_KEY is not set' })
    assert.equal(fetched, false)
  }),
)

test('a second request inside the quote window reuses the cached quote', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    const calls = stubFetch(() => jsonResponse(quoteBody(3000.25)))

    const first = await handlePrice(request({ key: 'cache-window-key' }), '')
    const second = await handlePrice(request({ key: 'cache-window-key' }), '')

    assert.equal(first.status, 200)
    assert.equal(second.status, 200)
    assert.deepEqual(await first.json(), await second.json())
    assert.equal(calls.length, 1)
  }),
)

test('a different key does not reuse another key cache entry', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    const calls = stubFetch((_url, init) =>
      jsonResponse(
        init.headers['X-CMC_PRO_API_KEY'] === 'cache-key-one'
          ? quoteBody(1000.5)
          : quoteBody(2000.75),
      ),
    )

    const first = await handlePrice(request({ key: 'cache-key-one' }), '')
    const second = await handlePrice(request({ key: 'cache-key-two' }), '')

    assert.equal(calls.length, 2)
    assert.deepEqual(await first.json(), {
      price: 1000.5,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.deepEqual(await second.json(), {
      price: 2000.75,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
  }),
)

test('an elapsed quote window fetches a fresh quote', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    const { QUOTE_WINDOW_MS } = await import('../src/lib/chain/price-window.ts')
    const start = 1_800_000_000_000
    Date.now = () => start
    const calls = stubFetch((_url, _init, count) =>
      jsonResponse(quoteBody(count === 1 ? 111.11 : 222.22)),
    )

    const first = await handlePrice(request({ key: 'cache-expiry-key' }), '')
    Date.now = () => start + QUOTE_WINDOW_MS
    const second = await handlePrice(request({ key: 'cache-expiry-key' }), '')

    assert.equal(calls.length, 2)
    assert.equal((await first.json()).price, 111.11)
    assert.equal((await second.json()).price, 222.22)
  }),
)

test('a probe request bypasses an active cache entry', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    const calls = stubFetch((_url, _init, count) =>
      jsonResponse(quoteBody(count === 1 ? 100 : 200)),
    )

    await handlePrice(request({ key: 'cache-probe-key' }), '')
    const probe = await handlePrice(
      request({
        key: 'cache-probe-key',
        url: 'http://localhost/api/price/eth-usdt?probe=1',
      }),
      '',
    )

    assert.equal(calls.length, 2)
    assert.equal((await probe.json()).price, 200)
  }),
)

test('concurrent requests for one key share a single upstream call', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    let fetchCalls = 0
    globalThis.fetch = async () => {
      fetchCalls += 1
      await gate
      return jsonResponse(quoteBody(4321.5))
    }

    const first = handlePrice(request({ key: 'dedupe-key' }), '')
    const second = handlePrice(request({ key: 'dedupe-key' }), '')
    release()
    const [firstResponse, secondResponse] = await Promise.all([first, second])

    assert.equal(fetchCalls, 1)
    assert.equal(firstResponse.status, 200)
    assert.equal(secondResponse.status, 200)
    assert.deepEqual(await firstResponse.json(), await secondResponse.json())
  }),
)

test('upstream 401 and 403 answer a fixed 401 without the key', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()

    for (const status of [401, 403]) {
      const key = `rejected-key-${status}`
      stubFetch(() =>
        jsonResponse(
          { status: { error_message: `invalid key ${key}` } },
          { status },
        ),
      )
      const response = await handlePrice(request({ key }), '')
      assert.equal(response.status, 401, String(status))
      const body = await response.json()
      assert.deepEqual(body, { error: 'CoinMarketCap rejected the key' })
      assert.equal(JSON.stringify(body).includes(key), false)
    }
  }),
)

test('upstream 429 answers a fixed rate-limit error', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    stubFetch(() =>
      jsonResponse({ status: { error_message: 'rate limit' } }, { status: 429 }),
    )

    const response = await handlePrice(request({ key: 'rate-limit-key' }), '')

    assert.equal(response.status, 429)
    assert.deepEqual(await response.json(), {
      error: 'CoinMarketCap rate limit reached',
    })
  }),
)

test('an upstream 500 or 502 message has the key redacted', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()

    for (const status of [500, 502]) {
      const key = `echoed-key-${status}`
      stubFetch(() =>
        jsonResponse(
          { status: { error_message: `bad key ${key} rejected` } },
          { status },
        ),
      )
      const response = await handlePrice(request({ key }), '')
      assert.equal(response.status, 502, String(status))
      assert.deepEqual(await response.json(), {
        error: 'bad key [redacted] rejected',
      })
    }
  }),
)

test('a malformed quote body answers the fallback message', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    stubFetch(() => jsonResponse({ data: { quote: {} } }))

    const response = await handlePrice(request({ key: 'malformed-quote-key' }), '')

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'CoinMarketCap request failed' })
  }),
)

test('a network failure answers the fallback message', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    globalThis.fetch = async () => {
      throw new Error('offline')
    }

    const response = await handlePrice(request({ key: 'network-error-key' }), '')

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'CoinMarketCap request failed' })
  }),
)

test('a timeout answers the fallback message', { skip }, () =>
  guarded(async () => {
    const { handlePrice } = await load()
    globalThis.fetch = async () => {
      throw new DOMException('timed out', 'TimeoutError')
    }

    const response = await handlePrice(request({ key: 'timeout-error-key' }), '')

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'CoinMarketCap request failed' })
  }),
)
