export type ChainEntry = {
  slug: string
  chainId: number
  name: string
  currency: { name: string; symbol: string; decimals: number }
  // Receipt polling follows the chain's block time: viem halves it and clamps
  // the result, and without it every receipt polls at the ETH mainnet rate.
  blockTimeMs: number
  rpcUrl: string
  // Direct sequencer HTTP endpoint, when the chain publishes one.
  sequencerUrl?: string
  // Block or subblock websocket feed, when the chain publishes one.
  feedUrl?: string
  // Public JSON-RPC websocket endpoint, when the chain publishes one.
  wsUrl?: string
  explorerApi: string
  explorerUrl: string
  wrappedNative: string
}

export const chains = [
  {
    slug: 'ethereum',
    chainId: 1,
    name: 'Ethereum',
    currency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockTimeMs: 12_000,
    rpcUrl: 'https://ethereum-rpc.publicnode.com',
    wsUrl: 'wss://ethereum-rpc.publicnode.com',
    explorerApi: '',
    explorerUrl: 'https://etherscan.io',
    wrappedNative: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  },
  {
    slug: 'robinhood',
    chainId: 4663,
    name: 'Robinhood Chain',
    currency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockTimeMs: 100,
    rpcUrl: 'https://rpc.mainnet.chain.robinhood.com',
    sequencerUrl: 'https://sequencer.mainnet.chain.robinhood.com',
    feedUrl: 'wss://feed.mainnet.chain.robinhood.com',
    explorerApi: 'https://robinhoodchain.blockscout.com/api/v2',
    explorerUrl: 'https://robinhoodchain.blockscout.com',
    wrappedNative: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
  },
  {
    slug: 'base',
    chainId: 8453,
    name: 'Base',
    currency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockTimeMs: 200,
    rpcUrl: 'https://mainnet.base.org',
    wsUrl: 'wss://base-rpc.publicnode.com',
    sequencerUrl: 'https://mainnet-sequencer.base.org',
    explorerApi: '',
    explorerUrl: 'https://basescan.org',
    wrappedNative: '0x4200000000000000000000000000000000000006',
  },
  {
    slug: 'ape_chain',
    chainId: 33139,
    name: 'ApeChain',
    currency: { name: 'ApeCoin', symbol: 'APE', decimals: 18 },
    blockTimeMs: 250,
    rpcUrl: 'https://rpc.apechain.com/http',
    wsUrl: 'wss://rpc.apechain.com/ws',
    explorerApi: '',
    explorerUrl: 'https://apescan.io',
    wrappedNative: '',
  },
  {
    slug: 'ink',
    chainId: 57073,
    name: 'Ink',
    currency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    blockTimeMs: 1_000,
    rpcUrl: 'https://rpc-gel.inkonchain.com',
    feedUrl: 'wss://subblocks.inkonchain.com/ws',
    // The explorer's /api/v2 answers a Cloudflare challenge to a bare fetch,
    // so PnL cannot read Ink's transfers; the chain stays signable without it.
    explorerApi: '',
    explorerUrl: 'https://explorer.inkonchain.com',
    wrappedNative: '0x4200000000000000000000000000000000000006',
  },
] as const satisfies readonly ChainEntry[]

export type ChainSlug = (typeof chains)[number]['slug']

export function chainBySlug(slug: string): ChainEntry | undefined {
  return chains.find((chain) => chain.slug === slug)
}

// A hash from a chain this app cannot link answers null instead of a dead URL.
export function txUrl(slug: string, txHash: string): string | null {
  const base = chainBySlug(slug)?.explorerUrl
  if (!base) return null
  return `${base}/tx/${txHash}`
}

// Relay reports numeric ids in step calldata; this is the only way back to a slug.
export function chainByChainId(chainId: number): ChainEntry | undefined {
  return chains.find((chain) => chain.chainId === chainId)
}
