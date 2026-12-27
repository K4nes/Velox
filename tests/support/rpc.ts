import type { Browser } from '@e2e-dev/web'
import type { JsonValue } from 'e2e'
import {
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  stringToHex,
} from 'viem'
import type { Hex, TransactionSerialized } from 'viem'

/** One request the mocked endpoint saw, in arrival order. */
export type RpcCall = {
  method: string
  params: readonly JsonValue[]
}

/** One `eth_call` request, kept apart from the raw call log for matching. */
export type EthCallRecord = { to: string | null; data: string }

/** One broadcast accepted by the mock, decoded from the raw signed payload. */
export type SentTransaction = {
  hash: string
  from: string | null
  to: string | null
  data: string
  value: bigint
  nonce: number | undefined
  chainId: number | undefined
  maxFeePerGas: bigint | undefined
  maxPriorityFeePerGas: bigint | undefined
  raw: string
}

export type RpcMock = {
  readonly calls: readonly RpcCall[]
  readonly transactions: readonly SentTransaction[]
  readonly ethCalls: readonly EthCallRecord[]
  /** How many requests carried `method`. */
  count(method: string): number
}

export type SendError =
  | string
  | { code?: number; message: string }
  | ((
      tx: SentTransaction,
      index: number,
    ) => string | { code?: number; message: string } | null | undefined)

export type EthCallMatcher = {
  to?: string
  data?: string
  result: string
}

/** A 32-byte ABI word, for `eth_call` answers that decode to a number. */
export function word(value: bigint | number | string): string {
  return `0x${BigInt(value).toString(16).padStart(64, '0')}`
}

export const TEST_TX_HASH = `0x${'11'.repeat(32)}`

const ZERO_ADDRESS = `0x${'00'.repeat(20)}`

function blockFixture(): JsonValue {
  return {
    number: '0x1',
    hash: `0x${'00'.repeat(32)}`,
    parentHash: `0x${'00'.repeat(32)}`,
    nonce: '0x0000000000000000',
    sha3Uncles: `0x${'00'.repeat(32)}`,
    logsBloom: `0x${'00'.repeat(256)}`,
    transactionsRoot: `0x${'00'.repeat(32)}`,
    stateRoot: `0x${'00'.repeat(32)}`,
    receiptsRoot: `0x${'00'.repeat(32)}`,
    miner: ZERO_ADDRESS,
    difficulty: '0x0',
    totalDifficulty: '0x0',
    extraData: '0x',
    size: '0x0',
    gasLimit: '0x1c9c380',
    gasUsed: '0x0',
    timestamp: '0x1',
    transactions: [],
    uncles: [],
    baseFeePerGas: '0x1',
    mixHash: `0x${'00'.repeat(32)}`,
  }
}

function receiptFixture(
  txHash: string,
  status: '0x0' | '0x1',
  tx?: SentTransaction,
): JsonValue {
  return {
    transactionHash: txHash,
    transactionIndex: '0x0',
    blockHash: `0x${'00'.repeat(32)}`,
    blockNumber: '0x1',
    from: tx?.from ?? ZERO_ADDRESS,
    to: tx?.to ?? ZERO_ADDRESS,
    cumulativeGasUsed: '0x5208',
    gasUsed: '0x5208',
    contractAddress: null,
    logs: [],
    logsBloom: `0x${'00'.repeat(256)}`,
    status,
    type: '0x2',
    effectiveGasPrice: '0x1',
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readEthCall(params: readonly JsonValue[]): EthCallRecord {
  const request = params[0]
  if (!isRecord(request)) return { to: null, data: '0x' }
  const to = typeof request.to === 'string' ? request.to : null
  const data =
    typeof request.data === 'string'
      ? request.data
      : typeof request.input === 'string'
        ? request.input
        : '0x'
  return { to, data }
}

function asBigInt(value: unknown): bigint | undefined {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value)
  return undefined
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'bigint') return Number(value)
  return undefined
}

async function decodeTransaction(
  raw: string,
  hash: string,
): Promise<SentTransaction> {
  let parsed: Record<string, unknown> = {}
  try {
    parsed = parseTransaction(raw as TransactionSerialized) as unknown as Record<
      string,
      unknown
    >
  } catch {
    // A malformed payload still produces a record; fields stay undefined.
  }
  let from: string | null = null
  try {
    from = await recoverTransactionAddress({
      serializedTransaction: raw as TransactionSerialized,
    })
  } catch {
    // Recovery fails for a malformed or unsigned payload; the sender is unknown.
  }
  const data =
    typeof parsed.data === 'string'
      ? parsed.data
      : typeof parsed.input === 'string'
        ? parsed.input
        : '0x'
  return {
    hash,
    from,
    to: typeof parsed.to === 'string' ? parsed.to : null,
    data,
    value: asBigInt(parsed.value) ?? 0n,
    nonce: asNumber(parsed.nonce),
    chainId: asNumber(parsed.chainId),
    maxFeePerGas: asBigInt(parsed.maxFeePerGas),
    maxPriorityFeePerGas: asBigInt(parsed.maxPriorityFeePerGas),
    raw,
  }
}

/**
 * Answers a JSON-RPC endpoint. Every method is answered from this list unless
 * `results` overrides it; an unknown method throws, so a fixture gap fails the
 * step instead of passing as fake data. `eth_call` matches `ethCallMatchers`,
 * then `ethCall` by `to:data` prefix, longest calldata prefix and selector.
 * Writes are refused unless `allowWrites` is set.
 */
export async function mockRpc(
  browser: Browser,
  options: {
    url: string | RegExp
    chainId?: string
    balance?: string
    /** Selector, calldata prefix or `to:data` prefix to ABI-encoded result. */
    ethCall?: Readonly<Record<string, string>>
    /** Matchers checked before `ethCall`, in order. */
    ethCallMatchers?:
      | readonly EthCallMatcher[]
      | ((call: EthCallRecord) => string | undefined)
    /** Overrides for the default answer of any method. */
    results?: Readonly<Record<string, JsonValue>>
    allowWrites?: boolean
    txHash?: string
    revert?: boolean | ((txHash: string, tx?: SentTransaction) => boolean)
    pendingReceipts?: number | ((txHash: string, attempt: number) => boolean)
    sendError?: SendError
  },
): Promise<RpcMock> {
  const calls: RpcCall[] = []
  const transactions: SentTransaction[] = []
  const ethCalls: EthCallRecord[] = []
  const nonces = new Map<string, number>()
  const receiptAttempts = new Map<string, number>()
  const usedHashes = new Set<string>()
  let successCount = 0
  let sendAttempts = 0

  function hashForRaw(raw: string): string {
    return /^0x(?:[0-9a-fA-F]{2})*$/.test(raw)
      ? keccak256(raw as Hex)
      : keccak256(stringToHex(raw))
  }

  function peekHash(
    raw: string,
    acceptedIndex: number,
    preferred: string | undefined,
  ): string {
    if (
      preferred !== undefined &&
      acceptedIndex === 0 &&
      !usedHashes.has(preferred)
    ) {
      return preferred
    }
    let candidate = hashForRaw(raw)
    if (usedHashes.has(candidate)) {
      let salt = acceptedIndex
      do {
        candidate = keccak256(stringToHex(`${raw}:${salt}`))
        salt += 1
      } while (usedHashes.has(candidate))
    }
    return candidate
  }

  function trackedNonce(address: string | null): string {
    if (address === null) return '0x0'
    const count = nonces.get(address.toLowerCase()) ?? 0
    return `0x${count.toString(16)}`
  }

  function resolveSendError(
    tx: SentTransaction,
    index: number,
  ): { code: number; message: string } | null {
    const configured = options.sendError
    const outcome =
      typeof configured === 'function' ? configured(tx, index) : configured
    if (outcome === undefined || outcome === null) return null
    if (typeof outcome === 'string') return { code: -32000, message: outcome }
    return { code: outcome.code ?? -32000, message: outcome.message }
  }

  function resolveEthCall(call: EthCallRecord): string | undefined {
    const dataLower = call.data.toLowerCase()
    const toLower = call.to?.toLowerCase() ?? null
    const matchers = options.ethCallMatchers
    if (typeof matchers === 'function') {
      const hit = matchers(call)
      if (hit !== undefined) return hit
    } else if (matchers !== undefined) {
      for (const matcher of matchers) {
        if (matcher.to !== undefined && matcher.to.toLowerCase() !== toLower) {
          continue
        }
        if (
          matcher.data !== undefined &&
          !dataLower.startsWith(matcher.data.toLowerCase())
        ) {
          continue
        }
        return matcher.result
      }
    }

    const table = options.ethCall
    if (table === undefined) return undefined
    const entries = Object.entries(table)

    let bestTo: { length: number; result: string } | undefined
    for (const [key, result] of entries) {
      const colon = key.indexOf(':')
      if (colon <= 0) continue
      if (key.slice(0, colon).toLowerCase() !== toLower) continue
      const prefix = key.slice(colon + 1).toLowerCase()
      if (!dataLower.startsWith(prefix)) continue
      if (bestTo === undefined || prefix.length > bestTo.length) {
        bestTo = { length: prefix.length, result }
      }
    }
    if (bestTo !== undefined) return bestTo.result

    let bestPrefix: { length: number; result: string } | undefined
    for (const [key, result] of entries) {
      const lower = key.toLowerCase()
      if (!lower.startsWith('0x') || lower.includes(':')) continue
      if (!dataLower.startsWith(lower)) continue
      if (bestPrefix === undefined || lower.length > bestPrefix.length) {
        bestPrefix = { length: lower.length, result }
      }
    }
    if (bestPrefix !== undefined) return bestPrefix.result

    const selector = dataLower.slice(0, 10)
    for (const [key, result] of entries) {
      if (key.toLowerCase() === selector) return result
    }
    return undefined
  }

  function defaultResult(method: string, params: readonly JsonValue[]): JsonValue {
    const overridden = options.results?.[method]
    if (overridden !== undefined) return overridden

    switch (method) {
      case 'eth_chainId':
        return options.chainId ?? '0x1237'
      case 'eth_getBalance':
        return options.balance ?? '0x6f05b59d3b20000'
      case 'eth_blockNumber':
        return '0x10'
      case 'eth_getBlockByNumber':
        return blockFixture()
      case 'eth_getTransactionCount': {
        const address = params[0]
        if (typeof address === 'string') return trackedNonce(address)
        return `0x${successCount.toString(16)}`
      }
      case 'eth_estimateGas':
        return '0x30d40'
      case 'eth_maxPriorityFeePerGas':
      case 'eth_gasPrice':
        return '0x3b9aca00'
      case 'eth_getCode':
        return '0x'
      case 'eth_getTransactionReceipt': {
        const txHash = String(params[0] ?? options.txHash ?? TEST_TX_HASH)
        const attemptKey = txHash.toLowerCase()
        const attempt = receiptAttempts.get(attemptKey) ?? 0
        receiptAttempts.set(attemptKey, attempt + 1)
        const pending = options.pendingReceipts
        const wait =
          typeof pending === 'function'
            ? pending(txHash, attempt)
            : (pending ?? 0) > attempt
        if (wait) return null
        const tx = transactions.find(
          (entry) => entry.hash.toLowerCase() === attemptKey,
        )
        const reverted =
          typeof options.revert === 'function'
            ? options.revert(txHash, tx)
            : options.revert === true
        return receiptFixture(txHash, reverted ? '0x0' : '0x1', tx)
      }
      case 'eth_call': {
        const call = readEthCall(params)
        const result = resolveEthCall(call)
        if (result === undefined) {
          const selector = call.data.slice(0, 10)
          throw new Error(
            `unmocked eth_call to ${call.to ?? 'null'} selector ${selector} (data ${call.data})`,
          )
        }
        return result
      }
      // viem fills a local-account transaction through this node call before it
      // signs, and reads the result back from `tx`.
      case 'eth_fillTransaction': {
        const request = (params[0] ?? {}) as Record<string, unknown>
        const from = typeof request.from === 'string' ? request.from : null
        const nonce =
          request.nonce !== undefined ? request.nonce : trackedNonce(from)
        return {
          tx: {
            type: '0x2',
            chainId: options.chainId ?? '0x1237',
            nonce: nonce as JsonValue,
            gas: (request.gas ?? '0x5208') as JsonValue,
            maxFeePerGas: (request.maxFeePerGas ?? '0x3b9aca00') as JsonValue,
            maxPriorityFeePerGas: (request.maxPriorityFeePerGas ??
              '0x3b9aca00') as JsonValue,
            to: (request.to ?? ZERO_ADDRESS) as JsonValue,
            value: (request.value ?? '0x0') as JsonValue,
            input: (request.data ?? '0x') as JsonValue,
          },
        }
      }
      default:
        throw new Error(`unmocked RPC method: ${method}`)
    }
  }

  await browser.route(options.url, async (route) => {
    const body = JSON.parse(route.request.postData ?? '{}') as {
      id?: JsonValue
      method?: string
      params?: JsonValue[]
    }
    const method = body.method ?? ''
    const params = body.params ?? []
    calls.push({ method, params })

    if (method === 'eth_call') {
      ethCalls.push(readEthCall(params))
    }

    if (method === 'eth_sendRawTransaction') {
      if (options.allowWrites !== true) {
        throw new Error('eth_sendRawTransaction requires allowWrites')
      }
      const index = sendAttempts
      sendAttempts += 1
      const raw = String(params[0] ?? '0x')
      const hash = peekHash(raw, successCount, options.txHash)
      const tx = await decodeTransaction(raw, hash)
      const error = resolveSendError(tx, index)
      if (error !== null) {
        await route.fulfill({
          status: 200,
          json: { jsonrpc: '2.0', id: body.id ?? null, error },
        })
        return
      }
      usedHashes.add(tx.hash)
      transactions.push(tx)
      successCount += 1
      if (tx.from !== null) {
        const key = tx.from.toLowerCase()
        const previous = nonces.get(key)
        nonces.set(
          key,
          Math.max((previous ?? 0) + 1, (tx.nonce ?? -1) + 1),
        )
      }
      await route.fulfill({
        status: 200,
        json: { jsonrpc: '2.0', id: body.id ?? null, result: tx.hash },
      })
      return
    }

    const result = defaultResult(method, params)
    await route.fulfill({
      status: 200,
      json: { jsonrpc: '2.0', id: body.id ?? null, result },
    })
  })

  return {
    get calls() {
      return calls
    },
    get transactions() {
      return transactions
    },
    get ethCalls() {
      return ethCalls
    },
    count: (method) => calls.filter((call) => call.method === method).length,
  }
}
