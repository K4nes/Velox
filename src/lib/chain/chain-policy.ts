// No runtime `@/` import: `npm run test:release` loads this file with node type
// stripping. A type-only import is erased, so the alias never resolves at runtime.

// How a chain orders transactions that reach it in the same block, and what
// that means for send timing and fee handling.
export type OrderingPolicy =
  | 'builder-market'
  | 'priority-snapshot'
  | 'arrival-fcfs'
  | 'priority-fee'

export type ClockSource = 'slot' | 'block-feed' | 'block-timestamp'

export type ChainSendPolicy = {
  slug: string
  ordering: OrderingPolicy
  blockTimeMs: number
  sequencerUrl?: string
  feedUrl?: string
  supportsPrivateRelay: boolean
  supportsBundles: boolean
  feeBumpBothFields: boolean
  minReplacementBumpPct: number
  // Lead time before the open slot to fire on; only a builder market can
  // absorb a pre-boundary send without landing before the valid open.
  fireLeadMs: number
  directSendOnly: boolean
  clockSource: ClockSource
  summary: string
  verifiedDate: string
}

export const CHAIN_POLICIES: Record<string, ChainSendPolicy> = {
  ethereum: {
    slug: 'ethereum',
    ordering: 'builder-market',
    blockTimeMs: 12_000,
    supportsPrivateRelay: true,
    supportsBundles: true,
    feeBumpBothFields: true,
    minReplacementBumpPct: 10,
    fireLeadMs: 350,
    directSendOnly: false,
    clockSource: 'slot',
    summary: 'Builder market: priority fee + multi-builder route; replacement bumps both fee fields.',
    verifiedDate: '2026-12-29',
  },
  base: {
    slug: 'base',
    ordering: 'priority-snapshot',
    blockTimeMs: 200,
    sequencerUrl: 'https://mainnet-sequencer.base.org',
    supportsPrivateRelay: false,
    supportsBundles: false,
    feeBumpBothFields: true,
    minReplacementBumpPct: 10,
    fireLeadMs: 0,
    directSendOnly: false,
    clockSource: 'block-feed',
    summary: '200 ms blocks: priority fee within block; must reach sequencer before snapshot.',
    verifiedDate: '2026-12-29',
  },
  robinhood: {
    slug: 'robinhood',
    ordering: 'arrival-fcfs',
    blockTimeMs: 100,
    sequencerUrl: 'https://sequencer.mainnet.chain.robinhood.com',
    feedUrl: 'wss://feed.mainnet.chain.robinhood.com',
    supportsPrivateRelay: false,
    supportsBundles: false,
    feeBumpBothFields: true,
    minReplacementBumpPct: 10,
    fireLeadMs: 0,
    directSendOnly: true,
    clockSource: 'block-feed',
    summary: 'FCFS arrival: extra fee does not reorder; direct sequencer send.',
    verifiedDate: '2026-12-29',
  },
  ape_chain: {
    slug: 'ape_chain',
    ordering: 'arrival-fcfs',
    blockTimeMs: 250,
    // Arbitrum Orbit FCFS ordering verified; `rpc.apechain.com/http` is the
    // only public endpoint, so no separate direct sequencer URL is recorded.
    supportsPrivateRelay: false,
    supportsBundles: false,
    feeBumpBothFields: true,
    minReplacementBumpPct: 10,
    fireLeadMs: 0,
    directSendOnly: false,
    clockSource: 'block-timestamp',
    summary: 'FCFS arrival (Arbitrum Orbit): extra fee does not reorder; lowest-latency RPC wins.',
    verifiedDate: '2026-12-29',
  },
  ink: {
    slug: 'ink',
    ordering: 'priority-fee',
    blockTimeMs: 1_000,
    feedUrl: 'wss://subblocks.inkonchain.com/ws',
    supportsPrivateRelay: false,
    supportsBundles: false,
    feeBumpBothFields: true,
    minReplacementBumpPct: 10,
    fireLeadMs: 0,
    directSendOnly: false,
    clockSource: 'block-feed',
    summary: '1 s blocks (200 ms subblocks): priority fee orders within block; L1 data fee applies.',
    verifiedDate: '2026-12-29',
  },
}

export function chainSendPolicy(slug: string): ChainSendPolicy {
  const known = CHAIN_POLICIES[slug]
  if (known) return known
  // An unlisted chain stays conservative: never fire early, assume an
  // unverifiable ordering and read the clock from block timestamps.
  return {
    slug,
    ordering: 'priority-fee',
    blockTimeMs: 2_000,
    supportsPrivateRelay: false,
    supportsBundles: false,
    feeBumpBothFields: true,
    minReplacementBumpPct: 10,
    fireLeadMs: 0,
    directSendOnly: false,
    clockSource: 'block-timestamp',
    summary: `No recorded send policy for "${slug}"; assuming priority-fee ordering with no early fire.`,
    verifiedDate: '',
  }
}

export function allowEarlyFire(policy: ChainSendPolicy): boolean {
  return policy.ordering === 'builder-market' && policy.fireLeadMs > 0
}
