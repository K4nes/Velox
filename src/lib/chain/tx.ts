import {
  HttpRequestError,
  TimeoutError,
  createPublicClient,
  defineChain,
  fallback,
  http,
  keccak256,
} from 'viem'
import type { Chain } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { chainBySlug } from '@/config/chains'
import type { ChainEntry } from '@/config/chains'
import { chainSendPolicy } from '@/lib/chain/chain-policy'
import { resolveRpcUrls } from '@/lib/chain/connections'
import { classifyMintError } from '@/lib/mint/error-taxonomy'
import { traceMint } from '@/lib/mint/mint-trace'
import { toPrivateKeyHex } from '@/lib/wallet/wallets'
import type { StoredWallet } from '@/lib/wallet/wallets'

export type SendRoute = 'auto' | 'public' | 'private'

export type SignedRawTx = {
  serializedTransaction: `0x${string}`
  txHash: `0x${string}`
  from: `0x${string}`
  nonce: number
  chain: string
  maxFeePerGas: bigint
  maxPriorityFeePerGas: bigint
  gasLimit: bigint
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
}

export type EndpointProbe = {
  url: string
  rttMs: number
  chainId?: number
  ok: boolean
}

export type HeadFeeContext = {
  baseFeePerGas: bigint
  maxPriorityFeePerGas?: bigint
  blockTimestampMs: number
}

// A pre-signed transaction built on a stale pending nonce cannot land. The
// caller re-reads the nonce and signs the same transfer again.
export class NonceTooLowError extends Error {
  readonly txHash: `0x${string}`
  readonly from: `0x${string}`
  readonly nonce: number

  constructor(input: {
    txHash: `0x${string}`
    from: `0x${string}`
    nonce: number
    cause?: Error
  }) {
    super(input.cause?.message ?? 'Nonce too low')
    this.name = 'NonceTooLowError'
    this.txHash = input.txHash
    this.from = input.from
    this.nonce = input.nonce
  }
}

// Fastest validated endpoint first, kept warm long enough for an arm window.
const ENDPOINT_ORDER_TTL_MS = 45_000
export const endpointOrderCache = new Map<
  string,
  { urls: string[]; expiresAt: number }
>()

export type TxGas = {
  gasLimit?: bigint
  maxFeePerGas?: bigint
  maxPriorityFeePerGas?: bigint
}

// The hash is computed before the send, so a transport failure still tells the
// caller which transaction may have reached the node.
export class BroadcastError extends Error {
  readonly txHash: `0x${string}`
  readonly from: `0x${string}`
  readonly nonce: number

  constructor(
    txHash: `0x${string}`,
    cause: Error,
    from: `0x${string}`,
    nonce: number
  ) {
    super(cause.message)
    this.name = 'BroadcastError'
    this.txHash = txHash
    this.from = from
    this.nonce = nonce
  }
}

export function toViemChain(entry: ChainEntry, rpcUrl: string): Chain {
  return defineChain({
    id: entry.chainId,
    name: entry.name,
    nativeCurrency: entry.currency,
    blockTime: entry.blockTimeMs,
    rpcUrls: { default: { http: [rpcUrl] } },
  })
}

export async function clientFor(chainSlug: string) {
  const entry = chainBySlug(chainSlug)
  if (!entry) {
    throw new Error(`Unsupported chain: ${chainSlug}`)
  }

  const urls = await resolveRpcUrls(entry.slug)
  return createPublicClient({
    chain: toViemChain(entry, urls[0]),
    // Rank off keeps the operator's priority order: viem's ranker would reorder
    // the URLs by sampled latency and demote the connection they put first.
    // A dead first URL must fail fast, or the next one waits on its retries.
    transport:
      urls.length > 1
        ? fallback(
            urls.map((url) => http(url, { timeout: 8_000, retryCount: 0 })),
            { rank: false }
          )
        : http(urls[0]),
  })
}

// A stage opens on the chain's clock, not the operator's. Reading the latest
// block keeps the countdown honest when the desktop clock is minutes off, which
// is exactly the window a scheduled mint has to fire in.
export async function chainTime(chainSlug: string): Promise<number> {
  const client = await clientFor(chainSlug)
  const block = await client.getBlock({ blockTag: 'latest' })
  return Number(block.timestamp) * 1000
}

// SeaDrop enforces the stage window on-chain. A call that would revert before
// the open succeeds only once the contract accepts the exact mint calldata.
export async function callTransaction(input: {
  chainSlug: string
  from: `0x${string}`
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
}): Promise<void> {
  const client = await clientFor(input.chainSlug)
  await client.call({
    account: input.from,
    to: input.to,
    data: input.data,
    value: input.value,
  })
}

// A pre-open estimate usually reverts because SeaDrop's window is closed. The
// caller keeps it best-effort and leaves the commit-time estimate in place.
export async function estimateGasFor(input: {
  wallet: StoredWallet
  chainSlug: string
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
}): Promise<bigint> {
  const client = await clientFor(input.chainSlug)
  const account = privateKeyToAccount(toPrivateKeyHex(input.wallet.privateKey))
  return client.estimateGas({
    account,
    to: input.to,
    data: input.data,
    value: input.value,
  })
}

// Two tasks can select the same wallet. The nonce is read from `pending` and the
// transaction is signed right after, so the read and the send must be serialized
// per address or both tasks sign the same nonce and the second replaces the
// first in the pool, leaving a row marked broadcast for a hash that never mines.
const inflight = new Map<string, Promise<unknown>>()

export async function sendTransaction(input: {
  wallet: StoredWallet
  chainSlug: string
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
  gas?: TxGas
  shouldAbort?: () => boolean
}): Promise<{
  txHash: string
  chain: string
  from: `0x${string}`
  nonce: number
}> {
  const key = input.wallet.address.toLowerCase()
  const previous = inflight.get(key) ?? Promise.resolve()
  const next = previous.then(
    () => broadcast(input),
    () => broadcast(input)
  )
  inflight.set(key, next)

  try {
    return await next
  } finally {
    if (inflight.get(key) === next) inflight.delete(key)
  }
}

async function broadcast(input: {
  wallet: StoredWallet
  chainSlug: string
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
  gas?: TxGas
  shouldAbort?: () => boolean
}): Promise<{
  txHash: string
  chain: string
  from: `0x${string}`
  nonce: number
}> {
  const entry = chainBySlug(input.chainSlug)
  if (!entry) {
    throw new Error(`Unsupported chain: ${input.chainSlug}`)
  }

  const client = await clientFor(entry.slug)
  const account = privateKeyToAccount(toPrivateKeyHex(input.wallet.privateKey))
  const gas = input.gas ?? {}

  let maxFeePerGas = gas.maxFeePerGas
  let maxPriorityFeePerGas = gas.maxPriorityFeePerGas

  if (maxFeePerGas === undefined || maxPriorityFeePerGas === undefined) {
    const estimated = await client.estimateFeesPerGas()
    maxFeePerGas ??= estimated.maxFeePerGas
    maxPriorityFeePerGas ??= estimated.maxPriorityFeePerGas
  }

  // A tip above the cap is not signable: viem throws TipAboveFeeCapError, so a
  // user who raises only the tip would fail every wallet instead of sending.
  if (maxPriorityFeePerGas > maxFeePerGas) {
    maxFeePerGas = maxPriorityFeePerGas
  }

  const gasLimit =
    gas.gasLimit ??
    (await client.estimateGas({
      account,
      to: input.to,
      data: input.data,
      value: input.value,
    }))
  const nonce = await client.getTransactionCount({
    address: account.address,
    blockTag: 'pending',
  })

  const serializedTransaction = await account.signTransaction({
    type: 'eip1559',
    chainId: entry.chainId,
    to: input.to,
    data: input.data,
    value: input.value,
    gas: gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas,
    nonce,
  })

  if (input.shouldAbort?.()) {
    throw new Error('Transaction stopped before broadcast')
  }

  const txHash = keccak256(serializedTransaction)
  let sent = false

  try {
    await client.sendRawTransaction({ serializedTransaction })
    sent = true
  } catch (error) {
    // A 4xx is the proxy rejecting the request before the node sees it; only a
    // network fault, a timeout, or a server-side failure can hide a broadcast.
    const ambiguous =
      error instanceof TimeoutError ||
      (error instanceof HttpRequestError &&
        (error.status === undefined ||
          error.status === 408 ||
          error.status >= 500))
    if (ambiguous) {
      throw new BroadcastError(txHash, error, account.address, nonce)
    }
    throw error
  } finally {
    traceMint({
      kind: 'send-raw',
      walletAddress: account.address,
      txHash,
      ok: sent,
    })
  }

  return { txHash, chain: input.chainSlug, from: account.address, nonce }
}

export async function waitForReceipt(
  chainSlug: string,
  txHash: string
): Promise<'success' | 'reverted'> {
  const client = await clientFor(chainSlug)
  const receipt = await client.waitForTransactionReceipt({
    hash: txHash as `0x${string}`,
    timeout: 90_000,
  })

  return receipt.status
}

export type ReceiptOutcome = {
  status: 'success' | 'reverted' | 'replaced' | 'unresolved'
  txHash: string
}

// A receipt for a different hash means the sender's nonce was filled by a
// replacement. A repriced replacement carries the same transfer, so its receipt
// is this transfer's outcome; a cancelled or unrelated one did not move it.
export async function waitForReceiptOutcome(
  chainSlug: string,
  txHash: string,
  replacementHint?: {
    from: `0x${string}`
    nonce: number
    to: `0x${string}`
    input: `0x${string}`
    value: bigint
  }
): Promise<ReceiptOutcome> {
  const replacementRef: {
    current: {
      reason: 'cancelled' | 'replaced' | 'repriced'
      txHash: string
      status: 'success' | 'reverted'
    } | null
  } = { current: null }

  try {
    const client = await clientFor(chainSlug)
    const receipt = await client.waitForTransactionReceipt({
      hash: txHash as `0x${string}`,
      timeout: 90_000,
      ...(replacementHint ? { replacement: replacementHint } : {}),
      onReplaced: (response) => {
        replacementRef.current = {
          reason: response.reason,
          txHash: response.transactionReceipt.transactionHash,
          status: response.transactionReceipt.status,
        }
      },
    })

    if (receipt.transactionHash.toLowerCase() === txHash.toLowerCase()) {
      return { status: receipt.status, txHash: receipt.transactionHash }
    }

    const replacement = replacementRef.current
    if (replacement?.reason === 'repriced') {
      return {
        status: replacement.status,
        txHash: replacement.txHash,
      }
    }

    return { status: 'replaced', txHash: receipt.transactionHash }
  } catch {
    return { status: 'unresolved', txHash }
  }
}

function clientForEndpoint(entry: ChainEntry, url: string, timeoutMs: number) {
  return createPublicClient({
    chain: toViemChain(entry, url),
    transport: http(url, { timeout: timeoutMs, retryCount: 0 }),
  })
}

// A localhost or synthetic test-TLD endpoint means an E2E mock RPC; a real
// sequencer URL would leak test traffic to mainnet.
function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '0.0.0.0' ||
      host.endsWith('.test') ||
      host.endsWith('.local')
    )
  } catch {
    return false
  }
}

export async function resolveSendEndpoints(
  chainSlug: string,
  options?: { route?: SendRoute; privateRpcUrl?: string }
): Promise<string[]> {
  const entry = chainBySlug(chainSlug)
  if (!entry) {
    throw new Error(`Unsupported chain: ${chainSlug}`)
  }

  const policy = chainSendPolicy(entry.slug)
  const route = options?.route ?? 'auto'
  const privateUrl = options?.privateRpcUrl?.trim() ?? ''

  // A private route never falls back to a public RPC: a transaction lost from
  // the private lane must not appear in the public mempool.
  if (route === 'private') {
    if (!privateUrl) {
      throw new Error('Private route requires a private RPC URL.')
    }
    return [privateUrl]
  }

  const urls = await resolveRpcUrls(entry.slug)
  const ordered: string[] = []

  if (
    route === 'auto' &&
    policy.supportsPrivateRelay &&
    privateUrl !== ''
  ) {
    ordered.push(privateUrl)
  }
  for (const url of urls) ordered.push(url)

  const local = ordered.some(isLocalUrl)
  if (policy.sequencerUrl !== undefined && !local) {
    ordered.unshift(policy.sequencerUrl)
  }

  return [...new Set(ordered)]
}

function orderEndpoints(chainSlug: string, urls: readonly string[]): string[] {
  const cached = endpointOrderCache.get(chainSlug)
  if (!cached) return [...urls]
  if (cached.expiresAt <= Date.now()) {
    endpointOrderCache.delete(chainSlug)
    return [...urls]
  }
  const known = cached.urls.filter((url) => urls.includes(url))
  const rest = urls.filter((url) => !known.includes(url))
  return [...known, ...rest]
}

export async function prewarmChainEndpoints(
  chainSlug: string,
  options?: { route?: SendRoute; privateRpcUrl?: string }
): Promise<EndpointProbe[]> {
  const entry = chainBySlug(chainSlug)
  if (!entry) {
    throw new Error(`Unsupported chain: ${chainSlug}`)
  }

  const urls = await resolveSendEndpoints(chainSlug, options)
  traceMint({ kind: 'prewarm-start', chain: chainSlug, endpoints: urls.length })

  const probes = await Promise.all(
    urls.map(async (url): Promise<EndpointProbe> => {
      const client = clientForEndpoint(entry, url, 5_000)
      const started = performance.now()
      try {
        const chainId = await client.getChainId()
        return {
          url,
          rttMs: performance.now() - started,
          chainId,
          ok: chainId === entry.chainId,
        }
      } catch {
        return { url, rttMs: performance.now() - started, ok: false }
      }
    })
  )

  const healthy = probes
    .filter((probe) => probe.ok)
    .sort((a, b) => a.rttMs - b.rttMs)
  const unhealthy = probes.filter((probe) => !probe.ok)
  if (healthy.length > 0) {
    endpointOrderCache.set(chainSlug, {
      urls: [...healthy, ...unhealthy].map((probe) => probe.url),
      expiresAt: Date.now() + ENDPOINT_ORDER_TTL_MS,
    })
  }

  traceMint({
    kind: 'prewarm-end',
    chain: chainSlug,
    okCount: healthy.length,
    fastestMs: healthy.length > 0 ? Math.round(healthy[0].rttMs) : null,
  })

  return probes
}

// One head read serves every wallet in an FCFS burst, so no wallet pays an
// estimateFeesPerGas round trip on the critical path.
export async function readHeadFeeContext(
  chainSlug: string
): Promise<HeadFeeContext> {
  const client = await clientFor(chainSlug)
  const block = await client.getBlock({ blockTag: 'latest' })
  let maxPriorityFeePerGas: bigint | undefined
  try {
    maxPriorityFeePerGas = await client.estimateMaxPriorityFeePerGas()
  } catch {
    maxPriorityFeePerGas = undefined
  }
  return {
    baseFeePerGas: block.baseFeePerGas ?? 0n,
    maxPriorityFeePerGas,
    blockTimestampMs: Number(block.timestamp) * 1000,
  }
}

export async function readPendingNonce(
  chainSlug: string,
  address: `0x${string}`
): Promise<number> {
  const client = await clientFor(chainSlug)
  return client.getTransactionCount({ address, blockTag: 'pending' })
}

export async function readNativeBalance(
  chainSlug: string,
  address: `0x${string}`
): Promise<bigint> {
  const client = await clientFor(chainSlug)
  return client.getBalance({ address })
}

export async function signPreparedTransaction(input: {
  wallet: StoredWallet
  chainSlug: string
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
  gasLimit: bigint
  maxFeePerGas: bigint
  maxPriorityFeePerGas: bigint
  nonce: number
}): Promise<SignedRawTx> {
  const entry = chainBySlug(input.chainSlug)
  if (!entry) {
    throw new Error(`Unsupported chain: ${input.chainSlug}`)
  }

  const account = privateKeyToAccount(toPrivateKeyHex(input.wallet.privateKey))
  // A tip above the cap is not signable: viem throws TipAboveFeeCapError.
  const maxFeePerGas =
    input.maxPriorityFeePerGas > input.maxFeePerGas
      ? input.maxPriorityFeePerGas
      : input.maxFeePerGas

  traceMint({
    kind: 'sign-start',
    walletAddress: account.address,
    nonce: input.nonce,
  })
  const serializedTransaction = await account.signTransaction({
    type: 'eip1559',
    chainId: entry.chainId,
    to: input.to,
    data: input.data,
    value: input.value,
    gas: input.gasLimit,
    maxFeePerGas,
    maxPriorityFeePerGas: input.maxPriorityFeePerGas,
    nonce: input.nonce,
  })
  const txHash = keccak256(serializedTransaction)
  traceMint({
    kind: 'sign-end',
    walletAddress: account.address,
    nonce: input.nonce,
    txHash,
  })

  return {
    serializedTransaction,
    txHash,
    from: account.address,
    nonce: input.nonce,
    chain: input.chainSlug,
    maxFeePerGas,
    maxPriorityFeePerGas: input.maxPriorityFeePerGas,
    gasLimit: input.gasLimit,
    to: input.to,
    data: input.data,
    value: input.value,
  }
}

function isAmbiguousBroadcastError(error: unknown): error is Error {
  return (
    error instanceof TimeoutError ||
    (error instanceof HttpRequestError &&
      (error.status === undefined ||
        error.status === 408 ||
        error.status >= 500))
  )
}

type EndpointResult = {
  endpoint: string
  ok: boolean
  alreadyKnown: boolean
  error?: unknown
}

export async function broadcastRawTransactionRace(input: {
  signed: SignedRawTx
  endpoints?: readonly string[]
  route?: SendRoute
  privateRpcUrl?: string
  shouldAbort?: () => boolean
}): Promise<{
  txHash: `0x${string}`
  endpoint: string
  alreadyKnown: boolean
}> {
  const { signed } = input
  if (input.shouldAbort?.()) {
    throw new Error('Transaction stopped before broadcast')
  }

  const entry = chainBySlug(signed.chain)
  if (!entry) {
    throw new Error(`Unsupported chain: ${signed.chain}`)
  }

  const endpoints =
    input.endpoints && input.endpoints.length > 0
      ? [...input.endpoints]
      : orderEndpoints(
          signed.chain,
          await resolveSendEndpoints(signed.chain, {
            route: input.route,
            privateRpcUrl: input.privateRpcUrl,
          })
        )

  let settledOk = false
  try {
    const outcome = await raceEndpoints(entry, signed, endpoints)
    settledOk = true
    return outcome
  } finally {
    traceMint({
      kind: 'send-raw',
      walletAddress: signed.from,
      txHash: signed.txHash,
      ok: settledOk,
    })
  }
}

async function raceEndpoints(
  entry: ChainEntry,
  signed: SignedRawTx,
  endpoints: readonly string[]
): Promise<{
  txHash: `0x${string}`
  endpoint: string
  alreadyKnown: boolean
}> {
  const sendTo = async (endpoint: string): Promise<EndpointResult> => {
    const client = clientForEndpoint(entry, endpoint, 8_000)
    traceMint({
      kind: 'send-start',
      walletAddress: signed.from,
      txHash: signed.txHash,
      endpoint,
    })
    try {
      await client.sendRawTransaction({
        serializedTransaction: signed.serializedTransaction,
      })
      traceMint({
        kind: 'send-end',
        walletAddress: signed.from,
        txHash: signed.txHash,
        endpoint,
        ok: true,
        alreadyKnown: false,
      })
      return { endpoint, ok: true, alreadyKnown: false }
    } catch (error) {
      const alreadyKnown = classifyMintError(error).alreadyKnown
      traceMint({
        kind: 'send-end',
        walletAddress: signed.from,
        txHash: signed.txHash,
        endpoint,
        ok: alreadyKnown,
        alreadyKnown,
      })
      return { endpoint, ok: false, alreadyKnown, error }
    }
  }

  return new Promise((resolve, reject) => {
    let settled = false
    let remaining = endpoints.length
    const results: EndpointResult[] = new Array(endpoints.length)

    const settleError = () => {
      if (settled) return
      settled = true
      const failures = results.filter(
        (result) => result !== undefined && !result.ok
      )

      const nonceLow = failures.find(
        (result) => classifyMintError(result.error).nonceTooLow
      )
      if (nonceLow) {
        reject(
          new NonceTooLowError({
            txHash: signed.txHash,
            from: signed.from,
            nonce: signed.nonce,
            cause:
              nonceLow.error instanceof Error ? nonceLow.error : undefined,
          })
        )
        return
      }

      const ambiguous = failures.find((result) =>
        isAmbiguousBroadcastError(result.error)
      )
      if (ambiguous) {
        reject(
          new BroadcastError(
            signed.txHash,
            ambiguous.error as Error,
            signed.from,
            signed.nonce
          )
        )
        return
      }

      const primary = results[0]?.error
      reject(primary ?? new Error('No send endpoint accepted the transaction'))
    }

    endpoints.forEach((endpoint, index) => {
      sendTo(endpoint).then((result) => {
        results[index] = result
        remaining -= 1
        if (settled) return
        if (result.ok || result.alreadyKnown) {
          settled = true
          resolve({
            txHash: signed.txHash,
            endpoint: result.endpoint,
            alreadyKnown: result.alreadyKnown,
          })
          return
        }
        if (remaining === 0) settleError()
      })
    })
  })
}

function queueForAddress<T>(address: string, task: () => Promise<T>): Promise<T> {
  const key = address.toLowerCase()
  const previous = inflight.get(key) ?? Promise.resolve()
  const next = previous.then(task, task)
  inflight.set(key, next)
  const cleanup = () => {
    if (inflight.get(key) === next) inflight.delete(key)
  }
  next.then(cleanup, cleanup)
  return next
}

type FcfsSendResult = {
  txHash: `0x${string}`
  chain: string
  from: `0x${string}`
  nonce: number
  maxFeePerGas: bigint
  maxPriorityFeePerGas: bigint
  gasLimit: bigint
  endpoint: string
}

function fcfsResult(
  signed: SignedRawTx,
  race: { txHash: `0x${string}`; endpoint: string }
): FcfsSendResult {
  return {
    txHash: race.txHash,
    chain: signed.chain,
    from: signed.from,
    nonce: signed.nonce,
    maxFeePerGas: signed.maxFeePerGas,
    maxPriorityFeePerGas: signed.maxPriorityFeePerGas,
    gasLimit: signed.gasLimit,
    endpoint: race.endpoint,
  }
}

export async function sendFcfsTransaction(input: {
  wallet: StoredWallet
  chainSlug: string
  to: `0x${string}`
  data: `0x${string}`
  value: bigint
  signed?: SignedRawTx
  gasLimit?: bigint
  maxFeePerGas: bigint
  maxPriorityFeePerGas: bigint
  route?: SendRoute
  privateRpcUrl?: string
  endpoints?: readonly string[]
  shouldAbort?: () => boolean
}): Promise<FcfsSendResult> {
  return queueForAddress(input.wallet.address, async () => {
    if (input.shouldAbort?.()) {
      throw new Error('Transaction stopped before broadcast')
    }
    const entry = chainBySlug(input.chainSlug)
    if (!entry) {
      throw new Error(`Unsupported chain: ${input.chainSlug}`)
    }

    const raceInput = {
      endpoints: input.endpoints,
      route: input.route,
      privateRpcUrl: input.privateRpcUrl,
      shouldAbort: input.shouldAbort,
    }

    if (input.signed) {
      const signed = input.signed
      try {
        const race = await broadcastRawTransactionRace({ signed, ...raceInput })
        return fcfsResult(signed, race)
      } catch (error) {
        if (!(error instanceof NonceTooLowError)) throw error
        // The pre-signed nonce was already filled: re-read `pending` and sign
        // the same transaction again with the same fees.
        const nonce = await readPendingNonce(input.chainSlug, signed.from)
        const resigned = await signPreparedTransaction({
          wallet: input.wallet,
          chainSlug: input.chainSlug,
          to: signed.to,
          data: signed.data,
          value: signed.value,
          gasLimit: input.gasLimit ?? signed.gasLimit,
          maxFeePerGas: signed.maxFeePerGas,
          maxPriorityFeePerGas: signed.maxPriorityFeePerGas,
          nonce,
        })
        const race = await broadcastRawTransactionRace({
          signed: resigned,
          ...raceInput,
        })
        return fcfsResult(resigned, race)
      }
    }

    const account = privateKeyToAccount(toPrivateKeyHex(input.wallet.privateKey))
    const nonce = await readPendingNonce(input.chainSlug, account.address)
    let gasLimit = input.gasLimit
    if (gasLimit === undefined) {
      const client = await clientFor(entry.slug)
      gasLimit = await client.estimateGas({
        account,
        to: input.to,
        data: input.data,
        value: input.value,
      })
    }
    const signed = await signPreparedTransaction({
      wallet: input.wallet,
      chainSlug: input.chainSlug,
      to: input.to,
      data: input.data,
      value: input.value,
      gasLimit,
      maxFeePerGas: input.maxFeePerGas,
      maxPriorityFeePerGas: input.maxPriorityFeePerGas,
      nonce,
    })
    const race = await broadcastRawTransactionRace({ signed, ...raceInput })
    return fcfsResult(signed, race)
  })
}
