// No runtime `@/` import: `npm run test:release` loads this file with node type
// stripping. A type-only import is erased, so the alias never resolves at runtime.

import type { ChainSendPolicy } from './chain-policy.ts'

export const ETHEREUM_GENESIS_MS = 1_606_824_023_000
export const ETHEREUM_SLOT_MS = 12_000

// A sample this far from the median is a bad clock read, not a real offset.
export const CLOCK_OUTLIER_MS = 2_000

// The first slot boundary at or after `startMs`. A pre-boundary send only
// becomes valid once the slot that contains the open opens.
export function firstValidSlotMs(
  startMs: number,
  slotMs = ETHEREUM_SLOT_MS,
  genesisMs = ETHEREUM_GENESIS_MS,
): number {
  if (startMs <= genesisMs) return genesisMs
  return genesisMs + Math.ceil((startMs - genesisMs) / slotMs) * slotMs
}

type FireTargetPolicy = Pick<ChainSendPolicy, 'ordering' | 'fireLeadMs' | 'blockTimeMs'>

// Only a builder market can take a send before the slot boundary and hold it
// for the next slot. Every L2 sends at the open time, never before it.
export function computeFireTargetMs(startMs: number, policy: FireTargetPolicy): number {
  if (policy.ordering === 'builder-market' && policy.fireLeadMs > 0) {
    return firstValidSlotMs(startMs, policy.blockTimeMs) - policy.fireLeadMs
  }
  return startMs
}

export function shouldFireAtChainTime(input: {
  startMs: number
  chainNowMs: number
  policy: FireTargetPolicy
}): boolean {
  return input.chainNowMs >= computeFireTargetMs(input.startMs, input.policy)
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function medianOffsetMs(samples: readonly number[]): number | null {
  const finite = samples.filter((value) => Number.isFinite(value))
  if (finite.length === 0) return null
  const all = median(finite)
  if (finite.length < 3) return all
  const inliers = finite.filter((value) => Math.abs(value - all) <= CLOCK_OUTLIER_MS)
  return inliers.length === 0 ? all : median(inliers)
}

export function parseHttpDateMs(dateHeader: string | null): number | null {
  if (!dateHeader) return null
  const parsed = Date.parse(dateHeader)
  return Number.isFinite(parsed) ? parsed : null
}
