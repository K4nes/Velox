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
const MAX_BODY = 1 << 20

async function load() {
  return import('../server/plugin.ts')
}

function restoreGlobals() {
  globalThis.fetch = originalFetch
}

async function guarded(body) {
  try {
    return await body()
  } finally {
    restoreGlobals()
  }
}

function middlewareFor(plugin, hook) {
  let captured
  plugin[hook]({
    middlewares: {
      use(middleware) {
        captured = middleware
      },
    },
  })
  return captured
}

async function invoke(
  middleware,
  { url = '/', method = 'GET', headers = {}, chunks = [] } = {},
) {
  let consumed = 0
  const req = {
    url,
    method,
    headers,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) {
        consumed += 1
        yield chunk
      }
    },
  }
  const state = {
    status: null,
    headers: null,
    body: '',
    headersSent: false,
    ended: false,
  }
  const res = {
    get headersSent() {
      return state.headersSent
    },
    writeHead(status, responseHeaders) {
      state.status = status
      state.headers = responseHeaders
      state.headersSent = true
    },
    end(chunk) {
      state.ended = true
      if (chunk === undefined || chunk === null) return
      state.body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
    },
  }
  let nextCalls = 0
  await middleware(req, res, () => {
    nextCalls += 1
  })
  return { state, consumed, nextCalls }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function quoteBody() {
  return {
    data: {
      quote: {
        USDT: { price: 3210.5, last_updated: '2026-01-01T00:00:00.000Z' },
      },
    },
  }
}

test('the plugin mounts middleware in dev and preview servers', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const plugin = apiPlugin({ cmcApiKey: undefined })

    const dev = middlewareFor(plugin, 'configureServer')
    const preview = middlewareFor(plugin, 'configurePreviewServer')

    assert.equal(typeof dev, 'function')
    assert.equal(typeof preview, 'function')
  }),
)

test('a non-API path calls next without touching the response', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: undefined }),
      'configureServer',
    )

    const result = await invoke(middleware, { url: '/', method: 'GET' })

    assert.equal(result.nextCalls, 1)
    assert.equal(result.state.status, null)
    assert.equal(result.state.ended, false)
  }),
)

test('a cross-site origin is refused with 403', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: undefined }),
      'configureServer',
    )

    const result = await invoke(middleware, {
      url: '/api/price/eth-usdt',
      method: 'GET',
      headers: { origin: 'https://evil.example', host: '127.0.0.1:5173' },
    })

    assert.equal(result.state.status, 403)
    assert.deepEqual(JSON.parse(result.state.body), { error: 'origin not allowed' })
    assert.equal(result.nextCalls, 0)
  }),
)

test('an absent origin with cross-site fetch metadata is refused with 403', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: undefined }),
      'configureServer',
    )

    const result = await invoke(middleware, {
      url: '/api/price/eth-usdt',
      method: 'GET',
      headers: { 'sec-fetch-site': 'cross-site', host: '127.0.0.1:5173' },
    })

    assert.equal(result.state.status, 403)
    assert.deepEqual(JSON.parse(result.state.body), { error: 'origin not allowed' })
  }),
)

test('local browser origins are allowed', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: undefined }),
      'configureServer',
    )

    for (const origin of [
      'http://localhost:5173',
      'http://127.0.0.1:4173',
      'http://[::1]:5173',
    ]) {
      const result = await invoke(middleware, {
        url: '/api/price/eth-usdt',
        method: 'POST',
        headers: { origin, host: '127.0.0.1:5173' },
      })
      assert.equal(result.state.status, 405, origin)
    }
  }),
)

test('an absent origin with same-origin fetch metadata is allowed', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: undefined }),
      'configureServer',
    )

    const result = await invoke(middleware, {
      url: '/api/price/eth-usdt',
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin', host: '127.0.0.1:5173' },
    })

    assert.equal(result.state.status, 405)
  }),
)

test('a body over one mebibyte is drained and refused with 413', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: undefined }),
      'configureServer',
    )
    const chunks = [
      Buffer.alloc(MAX_BODY / 2),
      Buffer.alloc(MAX_BODY / 2),
      Buffer.alloc(1),
    ]

    const result = await invoke(middleware, {
      url: '/api/price/eth-usdt',
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin', host: '127.0.0.1:5173' },
      chunks,
    })

    assert.equal(result.state.status, 413)
    assert.deepEqual(JSON.parse(result.state.body), { error: 'request body too large' })
    assert.equal(result.consumed, chunks.length)
  }),
)

test('the price route forwards the configured CMC key', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: 'plugin-env-key-123' }),
      'configureServer',
    )
    const calls = []
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), init })
      return jsonResponse(quoteBody())
    }

    const result = await invoke(middleware, {
      url: '/api/price/eth-usdt',
      method: 'GET',
      headers: { 'sec-fetch-site': 'same-origin', host: '127.0.0.1:5173' },
    })

    assert.equal(result.state.status, 200)
    assert.deepEqual(JSON.parse(result.state.body), {
      price: 3210.5,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].init.headers['X-CMC_PRO_API_KEY'], 'plugin-env-key-123')
  }),
)

test('the nonce route dispatches to the auth handler', { skip }, () =>
  guarded(async () => {
    const { apiPlugin } = await load()
    const middleware = middlewareFor(
      apiPlugin({ cmcApiKey: undefined }),
      'configureServer',
    )
    const address = `0x${'22'.repeat(20)}`
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/siwe/nonce')) {
        return jsonResponse({ nonce: 'nonce-from-plugin' })
      }
      throw new Error(`unexpected ${url}`)
    }

    const result = await invoke(middleware, {
      url: '/api/auth/nonce',
      method: 'POST',
      headers: {
        'sec-fetch-site': 'same-origin',
        host: '127.0.0.1:5173',
        'content-type': 'application/json',
      },
      chunks: [Buffer.from(JSON.stringify({ address }))],
    })

    assert.equal(result.state.status, 200)
    const body = JSON.parse(result.state.body)
    assert.equal(typeof body.message, 'string')
    assert.match(body.message, new RegExp(address))
    assert.match(body.message, /Nonce: nonce-from-plugin/)
  }),
)
