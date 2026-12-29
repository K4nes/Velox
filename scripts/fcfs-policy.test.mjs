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
      policy: await import('../src/lib/chain/chain-policy.ts'),
      math: await import('../src/lib/chain/clock-math.ts'),
      clock: await import('../src/lib/chain/clock.ts'),
      arm: await import('../src/lib/mint/arm-schedule.ts'),
      chains: await import('../src/config/chains.ts'),
    }
  : null

const {
  CHAIN_POLICIES,
  chainSendPolicy,
  allowEarlyFire,
} = modules?.policy ?? {}
const {
  ETHEREUM_GENESIS_MS,
  ETHEREUM_SLOT_MS,
  firstValidSlotMs,
  computeFireTargetMs,
  shouldFireAtChainTime,
  medianOffsetMs,
  parseHttpDateMs,
} = modules?.math ?? {}
const { ChainClock } = modules?.clock ?? {}
const {
  ARM_PREPARE_MS,
  ARM_TIGHTEN_MS,
  ARM_TICK_MS,
  ARM_MAX_SLEEP_MS,
  FCFS_TIGHT_TICK_MS,
  armWait,
  fcfsTickMsFor,
} = modules?.arm ?? {}
const { chains } = modules?.chains ?? {}

const ETH = CHAIN_POLICIES?.ethereum
const L2_SLUGS = ['base', 'robinhood', 'ape_chain', 'ink']

test('every configured chain has a matching send policy', { skip }, () => {
  for (const chain of chains) {
    const policy = CHAIN_POLICIES[chain.slug]
    assert.ok(policy, `missing policy for ${chain.slug}`)
    assert.equal(policy.slug, chain.slug)
    assert.equal(policy.blockTimeMs, chain.blockTimeMs)
    assert.equal(chainSendPolicy(chain.slug), policy)
  }
})

test('base is configured and policed at 200 ms blocks', { skip }, () => {
  const base = chains.find((chain) => chain.slug === 'base')
  assert.equal(base.blockTimeMs, 200)
  assert.equal(base.sequencerUrl, 'https://mainnet-sequencer.base.org')
  assert.equal(CHAIN_POLICIES.base.blockTimeMs, 200)
  assert.equal(CHAIN_POLICIES.base.ordering, 'priority-snapshot')
})

test('robinhood and ink record their feed endpoints', { skip }, () => {
  const robinhood = chains.find((chain) => chain.slug === 'robinhood')
  assert.equal(robinhood.sequencerUrl, 'https://sequencer.mainnet.chain.robinhood.com')
  assert.equal(robinhood.feedUrl, 'wss://feed.mainnet.chain.robinhood.com')
  assert.equal(CHAIN_POLICIES.robinhood.directSendOnly, true)
  const ink = chains.find((chain) => chain.slug === 'ink')
  assert.equal(ink.feedUrl, 'wss://subblocks.inkonchain.com/ws')
})

test('an unknown chain falls back to a conservative policy', { skip }, () => {
  const policy = chainSendPolicy('unknown-chain')
  assert.equal(policy.ordering, 'priority-fee')
  assert.equal(policy.blockTimeMs, 2_000)
  assert.equal(policy.fireLeadMs, 0)
  assert.equal(policy.supportsPrivateRelay, false)
  assert.equal(policy.supportsBundles, false)
  assert.equal(policy.feeBumpBothFields, true)
  assert.equal(policy.minReplacementBumpPct, 10)
  assert.equal(policy.directSendOnly, false)
  assert.equal(policy.clockSource, 'block-timestamp')
  assert.equal(allowEarlyFire(policy), false)
})

test('firstValidSlotMs rounds up to the next slot boundary', { skip }, () => {
  assert.equal(ETHEREUM_GENESIS_MS, 1_606_824_023_000)
  assert.equal(ETHEREUM_SLOT_MS, 12_000)
  // Before or at genesis the first valid slot is genesis itself.
  assert.equal(firstValidSlotMs(ETHEREUM_GENESIS_MS - 1), ETHEREUM_GENESIS_MS)
  assert.equal(firstValidSlotMs(ETHEREUM_GENESIS_MS), ETHEREUM_GENESIS_MS)
  // A boundary is already valid.
  const slot2 = ETHEREUM_GENESIS_MS + 24_000
  assert.equal(firstValidSlotMs(slot2), slot2)
  // One millisecond past a boundary waits for the next one.
  const slot3 = ETHEREUM_GENESIS_MS + 36_000
  assert.equal(firstValidSlotMs(slot2 + 1), slot3)
  assert.equal(firstValidSlotMs(ETHEREUM_GENESIS_MS + 1_000), ETHEREUM_GENESIS_MS + 12_000)
})

test('ethereum fires fireLeadMs before the slot boundary', { skip }, () => {
  const midSlot = ETHEREUM_GENESIS_MS + 1_000
  const boundary = ETHEREUM_GENESIS_MS + 12_000
  assert.equal(computeFireTargetMs(midSlot, ETH), boundary - ETH.fireLeadMs)
  assert.equal(
    computeFireTargetMs(ETHEREUM_GENESIS_MS, ETH),
    ETHEREUM_GENESIS_MS - ETH.fireLeadMs,
  )
  assert.equal(allowEarlyFire(ETH), true)
  const target = computeFireTargetMs(midSlot, ETH)
  assert.equal(
    shouldFireAtChainTime({ startMs: midSlot, chainNowMs: target - 1, policy: ETH }),
    false,
  )
  assert.equal(
    shouldFireAtChainTime({ startMs: midSlot, chainNowMs: target, policy: ETH }),
    true,
  )
})

test('L2s never fire before the valid open', { skip }, () => {
  const startMs = ETHEREUM_GENESIS_MS + 1_000
  for (const slug of L2_SLUGS) {
    const policy = CHAIN_POLICIES[slug]
    assert.equal(policy.fireLeadMs, 0, `${slug} must not lead the open`)
    assert.equal(allowEarlyFire(policy), false, `${slug} must not fire early`)
    assert.equal(computeFireTargetMs(startMs, policy), startMs)
    assert.equal(
      shouldFireAtChainTime({ startMs, chainNowMs: startMs - 1, policy }),
      false,
      `${slug} fired before open`,
    )
    assert.equal(shouldFireAtChainTime({ startMs, chainNowMs: startMs, policy }), true)
  }
})

test('medianOffsetMs drops a single bad clock sample', { skip }, () => {
  assert.equal(medianOffsetMs([]), null)
  assert.equal(medianOffsetMs([Number.NaN, Infinity, -Infinity]), null)
  assert.equal(medianOffsetMs([250]), 250)
  assert.equal(medianOffsetMs([100, 300]), 200)
  // Two samples cannot be judged against each other, so the median stands.
  assert.equal(medianOffsetMs([0, 9_000]), 4_500)
  assert.equal(medianOffsetMs([0, 10, 4_000]), 5)
  assert.equal(medianOffsetMs([0, 10, 20, 9_000]), 10)
  // A sample inside the tolerance window still counts.
  assert.equal(medianOffsetMs([0, 10, 1_500]), 10)
  assert.equal(medianOffsetMs([100, 200, 300, 1_000]), 250)
})

test('parseHttpDateMs reads a header and rejects garbage', { skip }, () => {
  assert.equal(parseHttpDateMs(null), null)
  assert.equal(parseHttpDateMs(''), null)
  assert.equal(parseHttpDateMs('not a date'), null)
  assert.equal(parseHttpDateMs('Wed, 21 Oct 2015 07:28:00 GMT'), Date.UTC(2015, 9, 21, 7, 28, 0))
})

test('armWait keeps the 250 ms default tick for two-argument callers', { skip }, () => {
  assert.equal(ARM_PREPARE_MS, 30_000)
  assert.equal(ARM_TIGHTEN_MS, 5_000)
  assert.equal(ARM_TICK_MS, 250)
  assert.equal(ARM_MAX_SLEEP_MS, 60_000)
  // Far out: sleep in bounded steps until 30 s before the target.
  assert.deepEqual(armWait(1_000_000, 0), {
    delayMs: 60_000,
    tighten: false,
    prepare: false,
  })
  assert.deepEqual(armWait(100_000, 80_000), {
    delayMs: 15_000,
    tighten: false,
    prepare: true,
  })
  assert.deepEqual(armWait(100_000, 10_000), {
    delayMs: 60_000,
    tighten: false,
    prepare: false,
  })
  // Prepare window.
  assert.deepEqual(armWait(30_000, 0), {
    delayMs: 25_000,
    tighten: false,
    prepare: true,
  })
  // Tight window.
  assert.deepEqual(armWait(1_000, 0), { delayMs: 250, tighten: true, prepare: true })
  assert.deepEqual(armWait(1_000, 990), { delayMs: 10, tighten: true, prepare: true })
  assert.deepEqual(armWait(1_000, 2_000), { delayMs: 0, tighten: true, prepare: true })
})

test('armWait takes the FCFS tight tick', { skip }, () => {
  assert.equal(FCFS_TIGHT_TICK_MS, 40)
  assert.deepEqual(armWait(1_000, 0, { tickMs: FCFS_TIGHT_TICK_MS }), {
    delayMs: 40,
    tighten: true,
    prepare: true,
  })
  assert.deepEqual(armWait(1_000, 980, { tickMs: FCFS_TIGHT_TICK_MS }), {
    delayMs: 20,
    tighten: true,
    prepare: true,
  })
  // The tick only governs the tight window.
  assert.deepEqual(armWait(30_000, 0, { tickMs: FCFS_TIGHT_TICK_MS }), {
    delayMs: 25_000,
    tighten: false,
    prepare: true,
  })
})

test('fcfsTickMsFor bounds the tick by block time', { skip }, () => {
  assert.equal(fcfsTickMsFor(100), 25)
  assert.equal(fcfsTickMsFor(200), 40)
  assert.equal(fcfsTickMsFor(250), 40)
  assert.equal(fcfsTickMsFor(1_000), 40)
  assert.equal(fcfsTickMsFor(12_000), 40)
  assert.equal(fcfsTickMsFor(40), 25)
  assert.equal(fcfsTickMsFor(0), FCFS_TIGHT_TICK_MS)
  assert.equal(fcfsTickMsFor(Number.NaN), FCFS_TIGHT_TICK_MS)
  assert.equal(fcfsTickMsFor(-5), FCFS_TIGHT_TICK_MS)
})

test('ChainClock anchors chain time to performance.now', { skip }, () => {
  const clock = new ChainClock('base')
  assert.equal(clock.hasSamples(), false)
  assert.equal(clock.offsetMs(), null)
  assert.equal(clock.nowMs(5_000, 1_000_500), 1_000_500)

  clock.recordBlockSample(1_000_000, 5_000, 1_000_500)
  assert.equal(clock.hasSamples(), true)
  assert.equal(clock.offsetMs(), -500)
  assert.equal(clock.nowMs(5_200, 1_000_700), 1_000_200)

  clock.reset()
  assert.equal(clock.hasSamples(), false)
  assert.equal(clock.nowMs(5_200, 1_000_700), 1_000_700)
})

test('ChainClock applies half the round trip to an HTTP Date sample', { skip }, () => {
  const clock = new ChainClock('ape_chain')
  clock.recordHttpDateSample(1_000_000, 100, 10, 1_000_000)
  assert.equal(clock.nowMs(10, 1_000_000), 1_000_050)
  assert.equal(clock.offsetMs(), 50)
})

test('ChainClock ignores an outlier read that arrived last', { skip }, () => {
  const clock = new ChainClock('base', { maxSamples: 8 })
  clock.recordBlockSample(1_000_000, 1_000, 1_000_000)
  clock.recordBlockSample(1_001_000, 2_000, 1_001_000)
  clock.recordBlockSample(1_002_000, 3_000, 1_012_000)
  assert.equal(clock.offsetMs(), 0)
  assert.equal(clock.nowMs(3_500, 1_012_500), 1_002_500)
})

test('ChainClock keeps only maxSamples samples', { skip }, () => {
  const clock = new ChainClock('base', { maxSamples: 2 })
  clock.recordBlockSample(1_000_000, 1_000, 1_000_000)
  clock.recordBlockSample(1_001_000, 2_000, 1_001_000)
  clock.recordBlockSample(1_002_000, 3_000, 1_002_000)
  // The oldest (offset 0) is gone; the last two also have offset 0.
  clock.recordBlockSample(1_007_000, 4_000, 1_003_000)
  // Only the newest two remain: offsets 0 and 4000.
  assert.equal(clock.offsetMs(), 2_000)
})
