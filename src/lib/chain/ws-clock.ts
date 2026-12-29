import { resolveWsUrls } from '@/lib/chain/connections'
import type { WsEndpointCandidate } from '@/lib/chain/connections'

export type WsClockStatus = {
  state: 'provider' | 'fallback' | 'http' | 'idle'
  label?: string
}

type ChainHeadInput = {
  chainSlug: string
  onBlockTime: (
    chainMs: number,
    source: 'provider' | 'default',
    label: string
  ) => void
  onStatus?: (status: WsClockStatus) => void
}

// Block timestamps from the chain's own socket clock. It tries the user's
// provider socket first and falls back down the list to the chain's public
// endpoint, then to HTTP polling once every socket has failed. Raw URLs carry
// provider keys, so nothing here logs them.
export function subscribeChainHead(input: ChainHeadInput): () => void {
  if (typeof WebSocket === 'undefined') {
    input.onStatus?.({ state: 'http' })
    return () => {}
  }

  let socket: WebSocket | null = null
  let stopped = false
  let candidates: WsEndpointCandidate[] = []

  const release = (ws: WebSocket) => {
    ws.onopen = null
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
    try {
      ws.close()
    } catch {
      // A socket that already finished closing is the normal case here.
    }
  }

  const connect = (index: number) => {
    if (stopped) return
    const candidate = candidates[index]
    if (candidate === undefined) {
      input.onStatus?.({ state: 'http' })
      return
    }

    let ws: WebSocket
    try {
      ws = new WebSocket(candidate.url)
    } catch {
      connect(index + 1)
      return
    }
    socket = ws

    const fail = () => {
      if (socket !== ws) return
      socket = null
      release(ws)
      if (stopped) return
      connect(index + 1)
    }

    ws.onopen = () => {
      if (stopped || socket !== ws) return
      try {
        ws.send(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_subscribe',
            params: ['newHeads'],
          })
        )
      } catch {
        fail()
        return
      }
      input.onStatus?.({
        state: candidate.source === 'provider' ? 'provider' : 'fallback',
        label: candidate.label,
      })
    }

    ws.onmessage = (event) => {
      if (stopped || socket !== ws) return
      const chainMs = parseChainTimestampMs(event.data)
      if (chainMs !== null) {
        input.onBlockTime(chainMs, candidate.source, candidate.label)
      }
    }

    ws.onerror = fail
    ws.onclose = fail
  }

  void resolveWsUrls(input.chainSlug)
    .then((resolved) => {
      if (stopped) return
      candidates = resolved
      if (candidates.length === 0) {
        input.onStatus?.({ state: 'http' })
        return
      }
      connect(0)
    })
    .catch(() => {
      if (!stopped) input.onStatus?.({ state: 'http' })
    })

  return () => {
    stopped = true
    const ws = socket
    socket = null
    if (ws !== null) release(ws)
  }
}

// Standard JSON-RPC `newHeads` nests the timestamp under `params.result`; a
// push feed like Robinhood's or Ink's emits its block JSON at the top level.
function parseChainTimestampMs(raw: unknown): number | null {
  if (typeof raw !== 'string') return null
  let msg: unknown
  try {
    msg = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof msg !== 'object' || msg === null) return null
  const record = msg as Record<string, unknown>
  const result = asRecord(record.params)?.result
  const values = [
    asRecord(result)?.timestamp,
    asRecord(record.result)?.timestamp,
    record.timestamp,
    asRecord(record.metadata)?.timestamp,
    asRecord(record.block)?.timestamp,
    asRecord(record.header)?.timestamp,
  ]
  for (const value of values) {
    const ms = toChainMs(value)
    if (ms !== null) return ms
  }
  return null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

function toChainMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (/^0x[0-9a-f]+$/i.test(trimmed)) {
    try {
      const big = BigInt(trimmed)
      const asSeconds = Number(big)
      if (!Number.isFinite(asSeconds)) return null
      return asSeconds < 1e12 ? asSeconds * 1000 : asSeconds
    } catch {
      return null
    }
  }
  const numeric = Number(trimmed)
  if (Number.isFinite(numeric)) {
    return numeric < 1e12 ? numeric * 1000 : numeric
  }
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}
