import { CLOCK_OUTLIER_MS, medianOffsetMs } from './clock-math.ts'

export type ChainClockSample = {
  chainMs: number
  perfNow: number
  wallMs: number
  source: 'block' | 'feed' | 'http-date'
}

const DEFAULT_MAX_SAMPLES = 16

// Chain time from a few chain-clock reads: each sample pins chain time to a
// monotonic `performance.now()` reading, and the median wall offset rejects a
// single bad read without discarding the whole clock.
export class ChainClock {
  readonly chainSlug: string
  private readonly maxSamples: number
  private samples: ChainClockSample[] = []

  constructor(chainSlug: string, options?: { maxSamples?: number }) {
    this.chainSlug = chainSlug
    const max = options?.maxSamples
    this.maxSamples = max && max > 0 ? Math.floor(max) : DEFAULT_MAX_SAMPLES
  }

  recordBlockSample(chainMs: number, perfNow = performance.now(), wallMs = Date.now()): void {
    this.push({ chainMs, perfNow, wallMs, source: 'block' })
  }

  // An HTTP Date header is truncated to the second, so half the round trip is
  // the best correction available.
  recordHttpDateSample(
    serverMs: number,
    rttMs: number,
    perfNow = performance.now(),
    wallMs = Date.now(),
  ): void {
    this.push({ chainMs: serverMs + rttMs / 2, perfNow, wallMs, source: 'http-date' })
  }

  offsetMs(): number | null {
    return medianOffsetMs(this.samples.map((sample) => sample.chainMs - sample.wallMs))
  }

  nowMs(perfNow = performance.now(), wallMs = Date.now()): number {
    const offset = this.offsetMs()
    if (offset === null) return wallMs
    // Anchor on the newest sample that agrees with the median offset, so one
    // outlier read cannot drag the clock even when it arrived last.
    let anchor: ChainClockSample | null = null
    for (let i = this.samples.length - 1; i >= 0; i -= 1) {
      const sample = this.samples[i]
      if (Math.abs(sample.chainMs - sample.wallMs - offset) <= CLOCK_OUTLIER_MS) {
        anchor = sample
        break
      }
    }
    if (!anchor) return wallMs + offset
    return anchor.wallMs + (perfNow - anchor.perfNow) + offset
  }

  hasSamples(): boolean {
    return this.samples.length > 0
  }

  reset(): void {
    this.samples = []
  }

  private push(sample: ChainClockSample): void {
    if (!Number.isFinite(sample.chainMs) || !Number.isFinite(sample.perfNow)) return
    this.samples.push(sample)
    if (this.samples.length > this.maxSamples) this.samples.shift()
  }
}
