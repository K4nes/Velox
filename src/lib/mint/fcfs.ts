// No runtime `@/` import: `npm run test:release` loads this file with node type
// stripping. A type-only import is erased, so the alias never resolves at runtime.

export type FcfsRoute = 'auto' | 'public' | 'private'

export type FcfsOrdering =
  | 'builder-market'
  | 'priority-snapshot'
  | 'arrival-fcfs'
  | 'priority-fee'

export type FcfsConfig = {
  tipBoostPct: number
  maxFeeBlocks: number
  bumpPct: number
  maxReplacements: number
  route: FcfsRoute
  privateRpcUrl: string
  maxTotalSpendEth: string
}

export type FeePlan = {
  maxFeePerGas: bigint
  maxPriorityFeePerGas: bigint
}

export const DEFAULT_SEADROP_PUBLIC_GAS_LIMIT = 220_000n
export const MIN_REPLACEMENT_BUMP_PCT = 10
export const FCFS_WALLET_CONCURRENCY = 8

export function defaultFcfsConfig(
  ordering: FcfsOrdering = 'priority-snapshot'
): FcfsConfig {
  if (ordering === 'arrival-fcfs') {
    return {
      tipBoostPct: 0,
      maxFeeBlocks: 2,
      bumpPct: 15,
      maxReplacements: 2,
      route: 'auto',
      privateRpcUrl: '',
      maxTotalSpendEth: '',
    }
  }
  if (ordering === 'builder-market') {
    return {
      tipBoostPct: 25,
      maxFeeBlocks: 4,
      bumpPct: 15,
      maxReplacements: 3,
      route: 'auto',
      privateRpcUrl: '',
      maxTotalSpendEth: '',
    }
  }
  return {
    tipBoostPct: 20,
    maxFeeBlocks: 3,
    bumpPct: 15,
    maxReplacements: 2,
    route: 'auto',
    privateRpcUrl: '',
    maxTotalSpendEth: '',
  }
}

// Ceiling of ×1.125 per block, capped at the EIP-1559 twelve-block window.
export function computeNextBaseFee(
  parentBaseFee: bigint,
  blocksAhead: number
): bigint {
  const blocks = Math.max(0, Math.min(12, Math.floor(blocksAhead)))
  let fee = parentBaseFee
  for (let index = 0; index < blocks; index += 1) {
    fee = (fee * 1125n + 999n) / 1000n
  }
  return fee
}

export function planFcfsFees(input: {
  baseFeePerGas: bigint
  observedPriorityFee?: bigint
  ordering: FcfsOrdering
  config: Pick<FcfsConfig, 'tipBoostPct' | 'maxFeeBlocks'>
  overrideMaxFee?: bigint
  overridePriorityFee?: bigint
}): FeePlan {
  const { baseFeePerGas, observedPriorityFee, ordering, config } = input
  const fallbackTip = ordering === 'arrival-fcfs' ? 100_000_000n : 1_500_000_000n
  const observed = observedPriorityFee ?? fallbackTip
  let priority = observed
  // An arrival-ordered chain gives nothing for a higher tip; raising one only
  // burns balance. Only an explicit override may raise it there.
  if (ordering !== 'arrival-fcfs') {
    const pct = Math.max(0, Math.round(config.tipBoostPct))
    priority = (observed * BigInt(100 + pct)) / 100n
  }
  if (input.overridePriorityFee !== undefined) {
    priority = input.overridePriorityFee
  }
  if (priority < 0n) priority = 0n

  const projectedBaseFee = computeNextBaseFee(baseFeePerGas, config.maxFeeBlocks)
  let maxFeePerGas = input.overrideMaxFee ?? projectedBaseFee + priority
  if (priority > maxFeePerGas) maxFeePerGas = priority
  return { maxFeePerGas, maxPriorityFeePerGas: priority }
}

export function bumpReplacementFees(
  prev: FeePlan,
  bumpPct: number,
  minBumpPct = MIN_REPLACEMENT_BUMP_PCT
): FeePlan {
  const rounded = Number.isFinite(bumpPct) ? Math.round(bumpPct) : 0
  const pct = Math.max(minBumpPct, MIN_REPLACEMENT_BUMP_PCT, rounded)
  const bump = (value: bigint): bigint => {
    if (value <= 0n) return 1_000_000_000n
    const scaled = (value * BigInt(100 + pct) + 99n) / 100n
    return scaled > value ? scaled : value + 1n
  }
  const maxPriorityFeePerGas = bump(prev.maxPriorityFeePerGas)
  let maxFeePerGas = bump(prev.maxFeePerGas)
  if (maxPriorityFeePerGas > maxFeePerGas) maxFeePerGas = maxPriorityFeePerGas
  return { maxFeePerGas, maxPriorityFeePerGas }
}

export function checkBalanceReservation(input: {
  balanceWei: bigint
  valueWei: bigint
  gasLimit: bigint
  maxFeePerGas: bigint
}): { ok: boolean; requiredWei: bigint; shortfallWei: bigint } {
  const requiredWei =
    input.valueWei + input.gasLimit * input.maxFeePerGas
  const shortfallWei =
    requiredWei > input.balanceWei ? requiredWei - input.balanceWei : 0n
  return { ok: shortfallWei === 0n, requiredWei, shortfallWei }
}

export function validateFcfsOverrides(input: {
  maxFee?: bigint
  priorityFee?: bigint
  gasLimit?: bigint
  bumpPct?: number
}): string | null {
  if (input.maxFee !== undefined && input.maxFee <= 0n) {
    return 'Max fee must be greater than zero.'
  }
  if (input.priorityFee !== undefined && input.priorityFee < 0n) {
    return 'Priority fee must not be negative.'
  }
  if (
    input.maxFee !== undefined &&
    input.priorityFee !== undefined &&
    input.priorityFee > input.maxFee
  ) {
    return 'Priority fee cannot exceed max fee.'
  }
  if (input.gasLimit !== undefined && input.gasLimit <= 0n) {
    return 'Gas limit must be greater than zero.'
  }
  if (input.bumpPct !== undefined) {
    if (!Number.isFinite(input.bumpPct)) {
      return 'Replacement bump must be a number.'
    }
    if (input.bumpPct < MIN_REPLACEMENT_BUMP_PCT) {
      return `Replacement bump must be at least ${MIN_REPLACEMENT_BUMP_PCT}%.`
    }
  }
  return null
}
