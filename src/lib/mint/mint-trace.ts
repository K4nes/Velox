// Timestamps for the armed fire path. The armed run otherwise records only the
// mint's block, which cannot separate a late poll from a slow pre-flight.
export type MintTraceEvent =
  | {
      at: number
      wall: number
      kind: 'poll'
      taskId: string
      chainMs: number
    }
  | {
      at: number
      wall: number
      kind: 'drops'
      slug: string
      activeStageUuid: string | null
    }
  | { at: number; wall: number; kind: 'check-start'; taskId: string }
  | {
      at: number
      wall: number
      kind: 'check-end'
      taskId: string
      ok: boolean
    }
  | {
      at: number
      wall: number
      kind: 'calldata'
      slug: string
      minter: string
      quantity: number
    }
  | {
      at: number
      wall: number
      kind: 'send-raw'
      walletAddress: string
      txHash: string
      ok: boolean
    }
  | {
      at: number
      wall: number
      kind: 'prewarm-start'
      chain: string
      endpoints: number
    }
  | {
      at: number
      wall: number
      kind: 'prewarm-end'
      chain: string
      okCount: number
      fastestMs: number | null
    }
  | {
      at: number
      wall: number
      kind: 'prepare-start'
      taskId: string
      wallets: number
    }
  | {
      at: number
      wall: number
      kind: 'prepare-end'
      taskId: string
      prepared: number
      localBuilt: number
    }
  | {
      at: number
      wall: number
      kind: 'build-start'
      slug: string
      minter: string
      source: 'local' | 'api'
    }
  | {
      at: number
      wall: number
      kind: 'build-end'
      slug: string
      minter: string
      source: 'local' | 'api'
      ok: boolean
    }
  | {
      at: number
      wall: number
      kind: 'simulate-start'
      taskId: string
      count: number
    }
  | { at: number; wall: number; kind: 'simulate-end'; taskId: string; ok: boolean }
  | {
      at: number
      wall: number
      kind: 'sign-start'
      walletAddress: string
      nonce: number
    }
  | {
      at: number
      wall: number
      kind: 'sign-end'
      walletAddress: string
      nonce: number
      txHash: string
    }
  | {
      at: number
      wall: number
      kind: 'send-start'
      walletAddress: string
      txHash: string
      endpoint: string
    }
  | {
      at: number
      wall: number
      kind: 'send-end'
      walletAddress: string
      txHash: string
      endpoint: string
      ok: boolean
      alreadyKnown?: boolean
    }
  | {
      at: number
      wall: number
      kind: 'receipt-start'
      walletAddress: string
      txHash: string
    }
  | {
      at: number
      wall: number
      kind: 'receipt-end'
      walletAddress: string
      txHash: string
      status: string
    }
  | {
      at: number
      wall: number
      kind: 'replace'
      walletAddress: string
      nonce: number
      oldTxHash: string
      newTxHash: string
      attempt: number
    }

type MintTraceInput =
  | { kind: 'poll'; taskId: string; chainMs: number }
  | { kind: 'drops'; slug: string; activeStageUuid: string | null }
  | { kind: 'check-start'; taskId: string }
  | { kind: 'check-end'; taskId: string; ok: boolean }
  | { kind: 'calldata'; slug: string; minter: string; quantity: number }
  | {
      kind: 'send-raw'
      walletAddress: string
      txHash: string
      ok: boolean
    }
  | { kind: 'prewarm-start'; chain: string; endpoints: number }
  | {
      kind: 'prewarm-end'
      chain: string
      okCount: number
      fastestMs: number | null
    }
  | { kind: 'prepare-start'; taskId: string; wallets: number }
  | { kind: 'prepare-end'; taskId: string; prepared: number; localBuilt: number }
  | {
      kind: 'build-start'
      slug: string
      minter: string
      source: 'local' | 'api'
    }
  | {
      kind: 'build-end'
      slug: string
      minter: string
      source: 'local' | 'api'
      ok: boolean
    }
  | { kind: 'simulate-start'; taskId: string; count: number }
  | { kind: 'simulate-end'; taskId: string; ok: boolean }
  | { kind: 'sign-start'; walletAddress: string; nonce: number }
  | {
      kind: 'sign-end'
      walletAddress: string
      nonce: number
      txHash: string
    }
  | {
      kind: 'send-start'
      walletAddress: string
      txHash: string
      endpoint: string
    }
  | {
      kind: 'send-end'
      walletAddress: string
      txHash: string
      endpoint: string
      ok: boolean
      alreadyKnown?: boolean
    }
  | { kind: 'receipt-start'; walletAddress: string; txHash: string }
  | {
      kind: 'receipt-end'
      walletAddress: string
      txHash: string
      status: string
    }
  | {
      kind: 'replace'
      walletAddress: string
      nonce: number
      oldTxHash: string
      newTxHash: string
      attempt: number
    }

const LIMIT = 500
const events: MintTraceEvent[] = []

export function traceMint(input: MintTraceInput): void {
  if (events.length >= LIMIT) events.splice(0, events.length - LIMIT + 1)
  events.push({ ...input, at: performance.now(), wall: Date.now() })
}

export function snapshotMintTrace(): MintTraceEvent[] {
  return [...events]
}

export function clearMintTrace(): void {
  events.length = 0
}

export type MintTracePhaseSummary = {
  kind: MintTraceEvent['kind']
  count: number
  firstAt: number
  lastAt: number
  durationMs: number
}

export type MintTraceSummary = {
  count: number
  openToFirstSendMs: number | null
  phases: MintTracePhaseSummary[]
}

// The earliest sign the stage was open: a drop read naming an active stage, a
// successful armed check, or the open-time build. Comparing it with the first
// send separates poll lag from build and send cost.
function openMarkerTime(): number | null {
  for (const event of events) {
    if (event.kind === 'drops' && event.activeStageUuid !== null) return event.at
    if (event.kind === 'check-end' && event.ok) return event.at
    if (event.kind === 'build-start') return event.at
  }
  return null
}

export function summarizeMintTrace(): MintTraceSummary {
  const phases = new Map<
    MintTraceEvent['kind'],
    { count: number; firstAt: number; lastAt: number }
  >()
  for (const event of events) {
    const entry = phases.get(event.kind)
    if (entry) {
      entry.count += 1
      if (event.at < entry.firstAt) entry.firstAt = event.at
      if (event.at > entry.lastAt) entry.lastAt = event.at
    } else {
      phases.set(event.kind, {
        count: 1,
        firstAt: event.at,
        lastAt: event.at,
      })
    }
  }

  const openAt = openMarkerTime()
  const firstSend = events.find(
    (event) => event.kind === 'send-start' || event.kind === 'send-raw'
  )
  const openToFirstSendMs =
    openAt !== null && firstSend !== undefined && firstSend.at >= openAt
      ? Math.round(firstSend.at - openAt)
      : null

  return {
    count: events.length,
    openToFirstSendMs,
    phases: [...phases.entries()].map(([kind, entry]) => ({
      kind,
      count: entry.count,
      firstAt: entry.firstAt,
      lastAt: entry.lastAt,
      durationMs: entry.lastAt - entry.firstAt,
    })),
  }
}

export type MintTraceApi = {
  snapshot: () => MintTraceEvent[]
  clear: () => void
  summary: () => MintTraceSummary
}

declare global {
  interface Window {
    __veloxMintTrace?: MintTraceApi
  }
}

if (typeof window !== 'undefined') {
  window.__veloxMintTrace = {
    snapshot: snapshotMintTrace,
    clear: clearMintTrace,
    summary: summarizeMintTrace,
  }
}
