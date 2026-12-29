import assert from 'node:assert/strict'
import { test } from 'node:test'

// Type stripping is unflagged from Node 22.18 and 23.6. Older releases in the
// repo's supported range cannot load the .ts modules, so the values stay
// unchecked there instead of turning the suite red.
const [major, minor] = process.versions.node.split('.').map(Number)
const stripsTypes =
  major >= 24 || (major === 22 && minor >= 18) || (major === 23 && minor >= 6)
const skip = stripsTypes ? false : 'needs Node >= 22.18 for type stripping'

const modules = stripsTypes
  ? {
      model: await import('../src/lib/chain/connection-model.ts'),
      chains: await import('../src/config/chains.ts'),
    }
  : null

const { wsEndpointTemplate, pickWsUrls, pickRpcEntries, pickRpcUrls } =
  modules?.model ?? {}
const { chains, chainBySlug } = modules?.chains ?? {}

function rpcRow({ id, name, provider, order, keys = [], chain, url }) {
  return {
    kind: 'rpc',
    id,
    name,
    provider,
    order,
    autoFallback: true,
    credentials: keys.map((value, index) => ({
      id: `${id}-key-${index}`,
      value,
    })),
    endpoints: [{ id: `${id}-${chain}`, chain, url, probe: null }],
    updatedAt: 0,
  }
}

test('provider websocket templates name each provider host', { skip }, () => {
  assert.equal(
    wsEndpointTemplate('alchemy', 'robinhood'),
    'wss://robinhood-mainnet.g.alchemy.com/v2/{key}'
  )
  assert.equal(
    wsEndpointTemplate('ankr', 'base'),
    'wss://rpc.ankr.com/base/ws/{key}'
  )
  assert.equal(
    wsEndpointTemplate('alchemy', 'ethereum'),
    'wss://eth-mainnet.g.alchemy.com/v2/{key}'
  )
  assert.equal(wsEndpointTemplate('ankr', 'ink'), '')
})

test('configured chains publish a default websocket endpoint', { skip }, () => {
  assert.equal(
    chainBySlug('ethereum').wsUrl,
    'wss://ethereum-rpc.publicnode.com'
  )
  assert.equal(chainBySlug('base').wsUrl, 'wss://base-rpc.publicnode.com')
  assert.equal(chainBySlug('ape_chain').wsUrl, 'wss://rpc.apechain.com/ws')
  assert.equal(
    chainBySlug('robinhood').feedUrl,
    'wss://feed.mainnet.chain.robinhood.com'
  )
  assert.equal(chainBySlug('ink').feedUrl, 'wss://subblocks.inkonchain.com/ws')
  assert.ok(chains.length > 0)
})

test('pickWsUrls follows the connection order and expands keys', { skip }, () => {
  const alchemy = rpcRow({
    id: 'rpc:alchemy',
    name: 'Alchemy',
    provider: 'alchemy',
    order: 2,
    keys: ['alch-key'],
    chain: 'base',
    url: 'https://base-mainnet.g.alchemy.com/v2/{key}',
  })
  const ankr = rpcRow({
    id: 'rpc:ankr',
    name: 'Ankr',
    provider: 'ankr',
    order: 3,
    keys: ['ankr-key'],
    chain: 'base',
    url: 'https://rpc.ankr.com/base/{key}',
  })

  assert.deepEqual(pickWsUrls([ankr, alchemy], 'base'), [
    { url: 'wss://base-mainnet.g.alchemy.com/v2/alch-key', label: 'Alchemy' },
    { url: 'wss://rpc.ankr.com/base/ws/ankr-key', label: 'Ankr' },
  ])

  const ankrFirst = { ...ankr, order: 1 }
  assert.deepEqual(pickWsUrls([alchemy, ankrFirst], 'base'), [
    { url: 'wss://rpc.ankr.com/base/ws/ankr-key', label: 'Ankr' },
    { url: 'wss://base-mainnet.g.alchemy.com/v2/alch-key', label: 'Alchemy' },
  ])
})

test('pickRpcEntries pairs each http url with its provider ws url', { skip }, () => {
  const alchemy = rpcRow({
    id: 'rpc:alchemy',
    name: 'Alchemy',
    provider: 'alchemy',
    order: 2,
    keys: ['first', 'second'],
    chain: 'robinhood',
    url: 'https://robinhood-mainnet.g.alchemy.com/v2/{key}',
  })
  const ankr = rpcRow({
    id: 'rpc:ankr',
    name: 'Ankr',
    provider: 'ankr',
    order: 3,
    keys: ['ankr-key'],
    chain: 'robinhood',
    url: 'https://rpc.ankr.com/robinhood_mainnet/{key}',
  })

  assert.deepEqual(pickRpcEntries([alchemy, ankr], 'robinhood'), [
    {
      label: 'Alchemy',
      provider: 'alchemy',
      url: 'https://robinhood-mainnet.g.alchemy.com/v2/first',
      wsUrl: 'wss://robinhood-mainnet.g.alchemy.com/v2/first',
    },
    {
      label: 'Alchemy',
      provider: 'alchemy',
      url: 'https://robinhood-mainnet.g.alchemy.com/v2/second',
      wsUrl: 'wss://robinhood-mainnet.g.alchemy.com/v2/second',
    },
    {
      label: 'Ankr',
      provider: 'ankr',
      url: 'https://rpc.ankr.com/robinhood_mainnet/ankr-key',
      wsUrl: 'wss://rpc.ankr.com/robinhood_mainnet/ws/ankr-key',
    },
  ])
  assert.deepEqual(
    pickRpcUrls([alchemy, ankr], 'robinhood'),
    pickRpcEntries([alchemy, ankr], 'robinhood').map((entry) => entry.url)
  )
})

test('a keyless provider row yields no socket', { skip }, () => {
  const alchemy = rpcRow({
    id: 'rpc:alchemy',
    name: 'Alchemy',
    provider: 'alchemy',
    order: 2,
    keys: [],
    chain: 'base',
    url: 'https://base-mainnet.g.alchemy.com/v2/{key}',
  })
  assert.deepEqual(pickWsUrls([alchemy], 'base'), [])
  assert.deepEqual(pickRpcEntries([alchemy], 'base'), [])
})
