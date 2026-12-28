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
const OPENSEA = 'https://api.opensea.io/api/v2'
const ADDRESS = `0x${'11'.repeat(20)}`
const SIGNATURE = '0xsigned'

async function load() {
  const [auth, siwe] = await Promise.all([
    import('../server/auth.ts'),
    import('../server/siwe.ts'),
  ])
  return { ...auth, ...siwe }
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

function jsonResponse(body, options = {}) {
  return new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    statusText: options.statusText,
    headers: { 'content-type': 'application/json' },
  })
}

function cookieResponse(body, cookies) {
  const headers = new Headers({ 'content-type': 'application/json' })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(JSON.stringify(body), { status: 200, headers })
}

function textResponse(body, options = {}) {
  return new Response(body, {
    status: options.status ?? 200,
    statusText: options.statusText,
  })
}

function post(path, body) {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function stubFetch(handler) {
  const calls = []
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url
    const record = {
      url,
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(record)
    return handler(record, calls.length)
  }
  return calls
}

function validMessage(siwe) {
  return siwe.buildSiweMessage({
    address: ADDRESS,
    chainId: 1,
    nonce: 'nonce-abc',
    issuedAt: '2026-01-01T00:00:00.000Z',
  })
}

test('a SIWE message round-trips every field', { skip }, () =>
  guarded(async () => {
    const { buildSiweMessage, parseSiweMessage } = await load()

    const built = buildSiweMessage({
      address: ADDRESS,
      chainId: 1,
      nonce: 'nonce-round-trip',
      issuedAt: '2026-01-02T03:04:05.000Z',
    })

    assert.deepEqual(parseSiweMessage(built), {
      domain: 'opensea.io',
      address: ADDRESS,
      statement:
        'Click to sign in and accept the Platform Terms of Service (https://opensea.io/tos) and Privacy Policy (https://opensea.io/privacy).',
      uri: 'https://opensea.io',
      version: '1',
      chainId: '1',
      nonce: 'nonce-round-trip',
      issuedAt: '2026-01-02T03:04:05.000Z',
      accountType: 'Ethereum',
    })
  }),
)

test('an invalid SIWE layout parses to null', { skip }, () =>
  guarded(async () => {
    const { buildSiweMessage, parseSiweMessage } = await load()
    const built = buildSiweMessage({
      address: ADDRESS,
      chainId: 1,
      nonce: 'nonce-abc',
      issuedAt: '2026-01-01T00:00:00.000Z',
    })
    const lines = built.split('\n')
    const replaceLine = (index, value) =>
      lines.map((line, at) => (at === index ? value : line)).join('\n')

    const invalid = [
      ['too few lines', lines.slice(0, 9).join('\n')],
      ['too many lines', [...lines, 'extra'].join('\n')],
      ['wrong header', replaceLine(0, 'other.io wants you to sign in with your Ethereum account:')],
      ['empty address', replaceLine(1, '')],
      ['separator after address not empty', replaceLine(2, 'x')],
      ['wrong statement', replaceLine(3, 'Some other statement')],
      ['separator after statement not empty', replaceLine(4, 'x')],
      ['wrong URI', replaceLine(5, 'URI: https://evil.example')],
      ['wrong version', replaceLine(6, 'Version: 2')],
      ['missing Chain ID prefix', replaceLine(7, 'Chain: 1')],
      ['empty Chain ID', replaceLine(7, 'Chain ID: ')],
      ['missing Nonce prefix', replaceLine(8, 'Nonce nonce-abc')],
      ['empty Nonce', replaceLine(8, 'Nonce: ')],
      ['missing Issued At prefix', replaceLine(9, 'Made At: 2026-01-01T00:00:00.000Z')],
      ['empty Issued At', replaceLine(9, 'Issued At: ')],
    ]

    for (const [name, message] of invalid) {
      assert.equal(parseSiweMessage(message), null, name)
    }
  }),
)

test('an unknown auth path answers 404', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()

    const response = await handleAuth(post('/api/auth/unknown', {}))

    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), { error: 'not found' })
  }),
)

test('a non-POST auth request answers 405', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()

    const response = await handleAuth(
      new Request('http://localhost/api/auth/nonce', { method: 'GET' }),
    )

    assert.equal(response.status, 405)
    assert.deepEqual(await response.json(), { error: 'method not allowed' })
  }),
)

test('a nonce request without an address answers 400', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    let fetched = false
    globalThis.fetch = async () => {
      fetched = true
      return jsonResponse({})
    }

    for (const body of [{}, { address: '' }]) {
      const response = await handleAuth(post('/api/auth/nonce', body))
      assert.equal(response.status, 400, JSON.stringify(body))
      assert.deepEqual(await response.json(), { error: 'address is required' })
    }
    assert.equal(fetched, false)
  }),
)

test('a nonce request builds the SIWE message from the upstream nonce', { skip }, () =>
  guarded(async () => {
    const { handleAuth, parseSiweMessage, buildSiweMessage } = await load()
    const calls = stubFetch(({ url }) => {
      if (url === `${OPENSEA}/auth/siwe/nonce`) {
        return jsonResponse({ nonce: 'nonce-upstream-1' })
      }
      throw new Error(`unexpected ${url}`)
    })

    const response = await handleAuth(post('/api/auth/nonce', { address: ADDRESS }))

    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, `${OPENSEA}/auth/siwe/nonce`)
    assert.deepEqual(calls[0].body, { address: ADDRESS })
    const parsed = parseSiweMessage(body.message)
    assert.ok(parsed !== null, 'response carries a SIWE message')
    assert.equal(
      body.message,
      buildSiweMessage({
        address: ADDRESS,
        chainId: 1,
        nonce: 'nonce-upstream-1',
        issuedAt: parsed.issuedAt,
      }),
    )
    assert.match(parsed.issuedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  }),
)

test('a nonce response with no nonce answers 502', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    stubFetch(() => jsonResponse({}))

    const response = await handleAuth(post('/api/auth/nonce', { address: ADDRESS }))

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), {
      error: 'unexpected response from /auth/siwe/nonce',
    })
  }),
)

test('a token request without message and signature answers 400', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    let fetched = false
    globalThis.fetch = async () => {
      fetched = true
      return jsonResponse({})
    }

    for (const body of [{}, { message: 'x' }, { signature: SIGNATURE }]) {
      const response = await handleAuth(post('/api/auth/token', body))
      assert.equal(response.status, 400, JSON.stringify(body))
      assert.deepEqual(await response.json(), {
        error: 'message and signature are required',
      })
    }
    assert.equal(fetched, false)
  }),
)

test('a token request with an invalid SIWE layout answers 400', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    let fetched = false
    globalThis.fetch = async () => {
      fetched = true
      return jsonResponse({})
    }

    const response = await handleAuth(
      post('/api/auth/token', { message: 'not a siwe message', signature: SIGNATURE }),
    )

    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), {
      error: 'message does not match the OpenSea sign-in layout',
    })
    assert.equal(fetched, false)
  }),
)

test('a token request verifies, mints, exchanges, and revokes the PAT', { skip }, () =>
  guarded(async () => {
    const { handleAuth, parseSiweMessage } = await load()
    const now = 1_700_000_000_000
    Date.now = () => now
    const message = validMessage(await load())
    const fields = parseSiweMessage(message)
    const calls = stubFetch((call) => {
      if (call.url === `${OPENSEA}/auth/siwe/verify`) {
        return cookieResponse({ verified: true }, [
          'session=a; Path=/; HttpOnly',
          'other=b; Path=/',
        ])
      }
      if (call.url === `${OPENSEA}/auth/tokens` && call.method === 'POST') {
        return jsonResponse({ id: 'tok/1', token: 'pat-abc' })
      }
      if (call.url === `${OPENSEA}/auth/tokens/exchange`) {
        return jsonResponse({ accessToken: 'access-token-1', expiresIn: 120 })
      }
      if (call.url === `${OPENSEA}/auth/tokens/tok%2F1` && call.method === 'DELETE') {
        return jsonResponse({})
      }
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })

    const response = await handleAuth(
      post('/api/auth/token', { message, signature: SIGNATURE }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      token: 'access-token-1',
      expiresAt: now + 120_000,
    })

    const verify = calls.find((call) => call.url === `${OPENSEA}/auth/siwe/verify`)
    assert.ok(verify, 'verify was called')
    assert.deepEqual(verify.body, {
      message: fields,
      signature: SIGNATURE,
      chainArch: 'EVM',
    })

    const tokenCalls = calls.filter((call) => call.url === `${OPENSEA}/auth/tokens`)
    assert.equal(tokenCalls.length, 1)
    assert.equal(tokenCalls[0].headers.cookie, 'session=a; other=b')
    assert.deepEqual(tokenCalls[0].body, {
      label: 'velox',
      scopes: ['read:eligibility'],
      expiresInDays: 1,
    })

    const exchange = calls.find((call) => call.url === `${OPENSEA}/auth/tokens/exchange`)
    assert.ok(exchange, 'exchange was called')
    assert.deepEqual(exchange.body, { subjectToken: 'pat-abc' })

    const revoke = calls.find((call) => call.method === 'DELETE')
    assert.ok(revoke, 'the minted PAT was revoked')
    assert.equal(revoke.url, `${OPENSEA}/auth/tokens/tok%2F1`)
    assert.equal(revoke.headers.cookie, 'session=a; other=b')
  }),
)

test('a token response with no expiresIn defaults to one hour', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    const now = 1_700_000_100_000
    Date.now = () => now
    const message = validMessage(await load())
    stubFetch((call) => {
      if (call.url === `${OPENSEA}/auth/siwe/verify`) {
        return cookieResponse({}, ['session=default-hour; Path=/'])
      }
      if (call.url === `${OPENSEA}/auth/tokens` && call.method === 'POST') {
        return jsonResponse({ id: 'tok-default', token: 'pat-default' })
      }
      if (call.url === `${OPENSEA}/auth/tokens/exchange`) {
        return jsonResponse({ accessToken: 'access-default' })
      }
      if (call.method === 'DELETE') {
        return jsonResponse({})
      }
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })

    const response = await handleAuth(
      post('/api/auth/token', { message, signature: SIGNATURE }),
    )

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      token: 'access-default',
      expiresAt: now + 3_600_000,
    })
  }),
)

test('an upstream timeout answers 504', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    globalThis.fetch = async () => {
      throw new DOMException('timed out', 'TimeoutError')
    }

    const response = await handleAuth(post('/api/auth/nonce', { address: ADDRESS }))

    assert.equal(response.status, 504)
    assert.deepEqual(await response.json(), {
      error: 'OpenSea did not respond in time',
    })
  }),
)

test('an upstream network failure answers 502', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    globalThis.fetch = async () => {
      throw new Error('offline')
    }

    const response = await handleAuth(post('/api/auth/nonce', { address: ADDRESS }))

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'OpenSea request failed' })
  }),
)

test('an upstream error status maps its message and falls back to status text', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    const cases = [
      ['errors[0]', () => jsonResponse({ errors: ['first error'] }, { status: 400 }), 'first error'],
      ['error', () => jsonResponse({ error: 'error field' }, { status: 400 }), 'error field'],
      ['message', () => jsonResponse({ message: 'message field' }, { status: 400 }), 'message field'],
      ['plain text', () => textResponse('plain text error', { status: 503 }), 'plain text error'],
      [
        'status text',
        () => textResponse('', { status: 503, statusText: 'Service Unavailable' }),
        '503 Service Unavailable',
      ],
    ]

    for (const [name, respond, expected] of cases) {
      globalThis.fetch = async () => respond()
      const response = await handleAuth(post('/api/auth/nonce', { address: ADDRESS }))
      assert.equal(response.status, 502, name)
      assert.deepEqual(await response.json(), { error: expected }, name)
    }
  }),
)

test('an entitlement refusal retries token creation once with the same cookie', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    const message = validMessage(await load())
    let tokenAttempts = 0
    const calls = stubFetch((call) => {
      if (call.url === `${OPENSEA}/auth/siwe/verify`) {
        return cookieResponse({}, ['session=retry; Path=/'])
      }
      if (call.url === `${OPENSEA}/auth/tokens`) {
        tokenAttempts += 1
        if (tokenAttempts === 1) {
          return jsonResponse(
            { error: 'Requested scopes exceed account entitlement' },
            { status: 400 },
          )
        }
        return jsonResponse({ id: 'tok-retry', token: 'pat-retry' })
      }
      if (call.url === `${OPENSEA}/auth/tokens/exchange`) {
        return jsonResponse({ accessToken: 'access-retry' })
      }
      if (call.method === 'DELETE') {
        return jsonResponse({})
      }
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })

    const response = await handleAuth(
      post('/api/auth/token', { message, signature: SIGNATURE }),
    )

    assert.equal(response.status, 200)
    const tokenCalls = calls.filter((call) => call.url === `${OPENSEA}/auth/tokens`)
    assert.equal(tokenCalls.length, 2)
    assert.equal(tokenCalls[0].headers.cookie, 'session=retry')
    assert.equal(tokenCalls[1].headers.cookie, 'session=retry')
    assert.equal(tokenAttempts, 2)
  }),
)

test('a different 400 refusal does not retry token creation', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    const message = validMessage(await load())
    const calls = stubFetch((call) => {
      if (call.url === `${OPENSEA}/auth/siwe/verify`) {
        return cookieResponse({}, ['session=no-retry; Path=/'])
      }
      if (call.url === `${OPENSEA}/auth/tokens`) {
        return jsonResponse({ error: 'invalid request' }, { status: 400 })
      }
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })

    const response = await handleAuth(
      post('/api/auth/token', { message, signature: SIGNATURE }),
    )

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'invalid request' })
    assert.equal(calls.filter((call) => call.url === `${OPENSEA}/auth/tokens`).length, 1)
    assert.equal(calls.some((call) => call.method === 'DELETE'), false)
  }),
)

test('the PAT is revoked when the exchange answers an error', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    const message = validMessage(await load())
    const calls = stubFetch((call) => {
      if (call.url === `${OPENSEA}/auth/siwe/verify`) {
        return cookieResponse({}, ['session=exchange-fail; Path=/'])
      }
      if (call.url === `${OPENSEA}/auth/tokens`) {
        return jsonResponse({ id: 'tok-fail', token: 'pat-fail' })
      }
      if (call.url === `${OPENSEA}/auth/tokens/exchange`) {
        return jsonResponse({ error: 'exchange failed' }, { status: 500 })
      }
      if (call.method === 'DELETE') {
        return jsonResponse({})
      }
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })

    const response = await handleAuth(
      post('/api/auth/token', { message, signature: SIGNATURE }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'exchange failed' })
    const revoke = calls.find((call) => call.method === 'DELETE')
    assert.ok(revoke, 'the minted PAT was revoked')
    assert.equal(revoke.url, `${OPENSEA}/auth/tokens/tok-fail`)
    assert.equal(revoke.headers.cookie, 'session=exchange-fail')
  }),
)

test('the PAT is revoked when the exchange returns no access token', { skip }, () =>
  guarded(async () => {
    const { handleAuth } = await load()
    const message = validMessage(await load())
    const calls = stubFetch((call) => {
      if (call.url === `${OPENSEA}/auth/siwe/verify`) {
        return cookieResponse({}, ['session=missing-token; Path=/'])
      }
      if (call.url === `${OPENSEA}/auth/tokens`) {
        return jsonResponse({ id: 'tok-missing', token: 'pat-missing' })
      }
      if (call.url === `${OPENSEA}/auth/tokens/exchange`) {
        return jsonResponse({})
      }
      if (call.method === 'DELETE') {
        return jsonResponse({})
      }
      throw new Error(`unexpected ${call.method} ${call.url}`)
    })

    const response = await handleAuth(
      post('/api/auth/token', { message, signature: SIGNATURE }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))

    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), {
      error: 'unexpected response from /auth/tokens/exchange',
    })
    const revoke = calls.find((call) => call.method === 'DELETE')
    assert.ok(revoke, 'the minted PAT was revoked')
    assert.equal(revoke.url, `${OPENSEA}/auth/tokens/tok-missing`)
    assert.equal(revoke.headers.cookie, 'session=missing-token')
  }),
)
