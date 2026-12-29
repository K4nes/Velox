import { chainBySlug } from '@/config/chains'
import { chainSendPolicy } from '@/lib/chain/chain-policy'
import {
  endpointIsCallable,
  endpointUrlTemplate,
  expandEndpoint,
  listConnections,
  resolveRpcUrls,
} from '@/lib/chain/connections'
import type { Connection, RpcConnection } from '@/lib/chain/connections'
import { readStoredChain } from '@/lib/wallet/wallet-model'

export type RttEndpointRow = {
  label: string
  host: string
  role: 'Primary' | 'Backup' | 'Send race' | 'WS fallback'
  rttMs: number | null
  ok: boolean
  isWsCandidate: boolean
}

export type RttSnapshot = {
  chainSlug: string
  chainName: string
  shortName: string
  probing: boolean
  fastestMs: number | null
  wsState: 'ws' | 'fallback' | 'http'
  endpoints: RttEndpointRow[]
  updatedAt: number | null
}

const PROBE_TIMEOUT_MS = 5_000

const PROVIDER_LABELS: readonly (readonly [string, string])[] = [
  ['alchemy', 'Alchemy'],
  ['ankr', 'Ankr'],
  ['sequencer', 'Direct Sequencer'],
]

const listeners = new Set<() => void>()
let probeSeq = 0

function shortNameFor(name: string): string {
  return name.replace(/\s+Chain$/i, '')
}

function initialSnapshot(): RttSnapshot {
  const slug = readStoredChain() ?? 'ethereum'
  const entry = chainBySlug(slug)
  const chainName = entry?.name ?? slug
  return {
    chainSlug: slug,
    chainName,
    shortName: shortNameFor(chainName),
    probing: true,
    fastestMs: null,
    wsState: 'http',
    endpoints: [],
    updatedAt: null,
  }
}

let snapshot: RttSnapshot = initialSnapshot()

export function getRttSnapshot(): RttSnapshot {
  return snapshot
}

export function subscribeRtt(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function publish(next: RttSnapshot): void {
  snapshot = next
  for (const listener of listeners) listener()
}

// Never expose a path, query or embedded provider key: only the host is shown.
export function sanitizeHost(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

export function labelForUrl(
  url: string,
  connections: readonly Connection[]
): string {
  const host = sanitizeHost(url).toLowerCase()
  for (const [token, label] of PROVIDER_LABELS) {
    if (host.includes(token)) return label
  }
  const named = connections.find(
    (entry): entry is RpcConnection =>
      entry.kind === 'rpc' &&
      entry.endpoints.some(
        (endpoint) =>
          sanitizeHost(endpointUrlTemplate(endpoint, entry.provider)).toLowerCase() ===
          host
      )
  )
  return named?.name ?? host
}

function isLocalUrl(url: string): boolean {
  const host = sanitizeHost(url).toLowerCase()
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host.endsWith('.test') ||
    host.endsWith('.local')
  )
}

function isWsProvider(connection: RpcConnection): boolean {
  return connection.provider === 'alchemy' || connection.provider === 'ankr'
}

function providerHealthy(
  connections: readonly Connection[],
  slug: string,
  okUrls: ReadonlySet<string>
): boolean {
  for (const connection of connections) {
    if (connection.kind !== 'rpc' || !isWsProvider(connection)) continue
    for (const endpoint of connection.endpoints) {
      if (endpoint.chain !== slug) continue
      if (!endpointIsCallable(endpoint, connection.provider)) continue
      const urls = expandEndpoint(
        endpoint,
        connection.credentials,
        connection.autoFallback,
        connection.provider
      )
      if (urls.some((url) => okUrls.has(url))) return true
    }
  }
  return false
}

type UrlAnswer = { ok: boolean; rttMs: number | null }

async function probeUrl(
  url: string,
  expectedChainId: number
): Promise<UrlAnswer> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  const started = performance.now()
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_chainId',
        params: [],
      }),
      signal: controller.signal,
    })
    const rttMs = Math.round(performance.now() - started)
    const payload = (await response.json()) as { result?: unknown }
    const chainId =
      typeof payload?.result === 'string'
        ? Number.parseInt(payload.result, 16)
        : Number.NaN
    if (!response.ok || chainId !== expectedChainId) {
      return { ok: false, rttMs: null }
    }
    return { ok: true, rttMs }
  } catch {
    return { ok: false, rttMs: null }
  } finally {
    clearTimeout(timer)
  }
}

async function resolveProbeUrls(slug: string): Promise<string[]> {
  try {
    return await resolveRpcUrls(slug)
  } catch {
    // An RpcConfigError (no usable RPC) or an unreadable store leaves the
    // panel empty instead of breaking the shell.
    return []
  }
}

function resolveWsState(input: {
  connections: readonly Connection[]
  slug: string
  defaultRpc: string | undefined
  primary: string | undefined
  okUrls: ReadonlySet<string>
}): RttSnapshot['wsState'] {
  if (providerHealthy(input.connections, input.slug, input.okUrls)) return 'ws'
  const entry = chainBySlug(input.slug) as
    | (NonNullable<ReturnType<typeof chainBySlug>> & { wsUrl?: string })
    | undefined
  const hasFeed = Boolean(entry?.feedUrl ?? entry?.wsUrl)
  if (
    hasFeed &&
    input.primary !== undefined &&
    input.defaultRpc !== undefined &&
    input.primary === input.defaultRpc
  ) {
    return 'fallback'
  }
  return 'http'
}

export function setRttChain(slug: string): void {
  const entry = chainBySlug(slug)
  const chainName = entry?.name ?? slug
  publish({
    chainSlug: slug,
    chainName,
    shortName: shortNameFor(chainName),
    probing: true,
    fastestMs: null,
    wsState: 'http',
    endpoints: [],
    updatedAt: null,
  })
  void probeActiveChainRtt(slug)
}

export async function probeActiveChainRtt(chainSlug?: string): Promise<void> {
  const slug = chainSlug ?? readStoredChain() ?? 'ethereum'
  const entry = chainBySlug(slug)
  const chainName = entry?.name ?? slug
  const shortName = shortNameFor(chainName)
  const seq = ++probeSeq
  const previous = snapshot
  const sameChain = previous.chainSlug === slug

  publish({
    chainSlug: slug,
    chainName,
    shortName,
    probing: true,
    fastestMs: sameChain ? previous.fastestMs : null,
    wsState: sameChain ? previous.wsState : 'http',
    endpoints: sameChain ? previous.endpoints : [],
    updatedAt: sameChain ? previous.updatedAt : null,
  })

  let connections: Connection[] = []
  try {
    connections = await listConnections()
  } catch {
    connections = []
  }
  const urls = await resolveProbeUrls(slug)

  const targets: { url: string; role: RttEndpointRow['role'] }[] = urls.map(
    (url, index) => ({ url, role: index === 0 ? 'Primary' : 'Backup' })
  )
  const policy = chainSendPolicy(slug)
  const local = targets.some((target) => isLocalUrl(target.url))
  if (
    targets.length > 0 &&
    policy.sequencerUrl !== undefined &&
    !local &&
    !targets.some((target) => target.url === policy.sequencerUrl)
  ) {
    targets.push({ url: policy.sequencerUrl, role: 'Send race' })
  }

  const chainId = entry?.chainId
  const answers = await Promise.all(
    targets.map(async (target) => ({
      target,
      answer:
        chainId === undefined
          ? { ok: false, rttMs: null }
          : await probeUrl(target.url, chainId),
    }))
  )
  if (seq !== probeSeq) return

  const endpoints: RttEndpointRow[] = answers.map(({ target, answer }) => {
    const label = labelForUrl(target.url, connections)
    return {
      label,
      host: sanitizeHost(target.url),
      role: target.role,
      rttMs: answer.rttMs,
      ok: answer.ok,
      isWsCandidate: label === 'Alchemy' || label === 'Ankr',
    }
  })
  const measured = endpoints
    .filter((endpoint) => endpoint.ok && endpoint.rttMs !== null)
    .map((endpoint) => endpoint.rttMs as number)
  const fastestMs = measured.length > 0 ? Math.min(...measured) : null
  const okUrls = new Set(
    answers.filter(({ answer }) => answer.ok).map(({ target }) => target.url)
  )

  publish({
    chainSlug: slug,
    chainName,
    shortName,
    probing: false,
    fastestMs,
    wsState: resolveWsState({
      connections,
      slug,
      defaultRpc: entry?.rpcUrl,
      primary: urls[0],
      okUrls,
    }),
    endpoints,
    updatedAt: Date.now(),
  })
}
