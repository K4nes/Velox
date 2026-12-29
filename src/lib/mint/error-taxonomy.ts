// No runtime `@/` import: `npm run test:release` loads this file with node type
// stripping. A type-only import is erased, so the alias never resolves at runtime.

export type MintErrorCategory =
  | 'not-active'
  | 'supply-exhausted'
  | 'limit-exceeded'
  | 'not-eligible'
  | 'price-exceeded'
  | 'insufficient-funds'
  | 'nonce-too-low'
  | 'already-known'
  | 'underpriced'
  | 'rate-limited'
  | 'fee-recipient'
  | 'payer-not-allowed'
  | 'signature-used'
  | 'unknown'

export type ClassifiedMintError = {
  category: MintErrorCategory
  reason: string
  retryable: boolean
  alreadyKnown: boolean
  nonceTooLow: boolean
  fatal: boolean
}

type ErrorFacts = {
  text: string
  message: string
  status: number | null
}

function collectStrings(value: unknown, out: string[], depth: number): void {
  if (depth > 4 || value === null || value === undefined) return
  if (typeof value === 'string') {
    out.push(value)
    return
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    out.push(String(value))
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1)
    return
  }
  if (typeof value !== 'object') return
  const record = value as Record<string, unknown>
  for (const key of [
    'name',
    'message',
    'shortMessage',
    'details',
    'reason',
    'code',
    'errorName',
    'revertName',
    'data',
    'error',
    'errorCode',
    'metaMessages',
    'cause',
  ]) {
    if (record[key] !== undefined) collectStrings(record[key], out, depth + 1)
  }
}

function readFacts(error: unknown): ErrorFacts {
  const parts: string[] = []
  collectStrings(error, parts, 0)
  let status: number | null = null
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>
    for (const key of ['status', 'statusCode']) {
      const candidate = record[key]
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        status = candidate
        break
      }
    }
    const cause = record.cause
    if (status === null && typeof cause === 'object' && cause !== null) {
      const nested = cause as Record<string, unknown>
      for (const key of ['status', 'statusCode']) {
        const candidate = nested[key]
        if (typeof candidate === 'number' && Number.isFinite(candidate)) {
          status = candidate
          break
        }
      }
    }
  }
  if (status === null) {
    for (const part of parts) {
      const match = /\b(403|422|429)\b/.exec(part)
      if (match) {
        status = Number(match[1])
        break
      }
    }
  }
  const message =
    parts.find((part) => part.trim().length > 0 && part.length < 300) ?? ''
  return { text: parts.join(' | ').toLowerCase(), message, status }
}

function includesAny(text: string, needles: readonly string[]): boolean {
  return needles.some((needle) => text.includes(needle))
}

function result(
  category: MintErrorCategory,
  reason: string,
  flags: Partial<
    Pick<ClassifiedMintError, 'retryable' | 'alreadyKnown' | 'nonceTooLow' | 'fatal'>
  > = {}
): ClassifiedMintError {
  return {
    category,
    reason,
    retryable: flags.retryable ?? false,
    alreadyKnown: flags.alreadyKnown ?? false,
    nonceTooLow: flags.nonceTooLow ?? false,
    fatal: flags.fatal ?? false,
  }
}

export function classifyMintError(error: unknown): ClassifiedMintError {
  const { text, message, status } = readFacts(error)

  if (
    includesAny(text, [
      'signaturealreadyused',
      'signature already used',
      'signature has already been used',
      'signature is already used',
    ])
  ) {
    return result('signature-used', 'This wallet already used that mint signature.', {
      fatal: true,
    })
  }

  if (
    includesAny(text, [
      'already known',
      'known transaction',
      'transaction already known',
      'alreadyknown',
    ])
  ) {
    return result('already-known', 'The network already holds this transaction.', {
      alreadyKnown: true,
    })
  }

  if (
    includesAny(text, [
      'nonce too low',
      'nonce is too low',
      'nonce has already been used',
      'nonce too small',
      'invalid nonce',
      'noncetoolow',
    ])
  ) {
    return result('nonce-too-low', 'The wallet nonce is already used.', {
      nonceTooLow: true,
    })
  }

  if (
    includesAny(text, [
      'insufficient funds',
      'insufficient balance',
      'insufficient_balance',
      'insufficientfunds',
    ])
  ) {
    return result(
      'insufficient-funds',
      'The wallet balance does not cover value plus gas.',
      { fatal: true }
    )
  }

  if (
    includesAny(text, [
      'not_minting',
      'not minting',
      'notactive',
      'not active',
      'stage is not active',
      'mint is not active',
      'mint not active',
    ])
  ) {
    return result('not-active', 'The mint stage is not active yet.', {
      retryable: true,
    })
  }

  if (
    includesAny(text, [
      'supply_exhausted',
      'mintquantityexceedsmaxsupply',
      'exceeds max supply',
      'exceeds maximum supply',
      'max supply reached',
      'supply exhausted',
      'sold out',
    ])
  ) {
    return result('supply-exhausted', 'The collection supply is exhausted.', {
      fatal: true,
    })
  }

  if (
    includesAny(text, [
      'mint_limit_exceeded',
      'mintquantityexceedsmaxmintedperwallet',
      'exceeds max minted per wallet',
      'exceeds max per wallet',
      'mint limit',
      'wallet limit',
      'max per wallet',
      'max total mintable',
    ])
  ) {
    return result('limit-exceeded', 'This wallet reached the stage mint limit.', {
      fatal: true,
    })
  }

  if (
    includesAny(text, [
      'minter_not_eligible',
      'minter not eligible',
      'not eligible',
      'not_eligible',
      'ineligible',
      'not on the allowlist',
      'not allowlisted',
    ])
  ) {
    return result('not-eligible', 'This wallet is not eligible for the stage.', {
      fatal: true,
    })
  }

  if (
    includesAny(text, [
      'mint_price_exceeds_max',
      'mint price exceeds',
      'exceeds max mint price',
      'max_mint_price',
      'incorrectpayment',
      'incorrect payment',
      'price exceeds',
      'insufficient payment',
    ])
  ) {
    return result(
      'price-exceeded',
      'The stage price moved above the allowed maximum.',
      { fatal: true }
    )
  }

  if (
    includesAny(text, [
      'feerecipientnotallowed',
      'fee recipient not allowed',
      'feerecipient',
      'fee recipient',
    ])
  ) {
    return result(
      'fee-recipient',
      'This fee recipient is not allowed for the drop.',
      { fatal: true }
    )
  }

  if (
    includesAny(text, [
      'payernotallowed',
      'payer not allowed',
      'payer not allowed to mint',
    ])
  ) {
    return result('payer-not-allowed', 'This wallet may not pay for the mint.', {
      fatal: true,
    })
  }

  if (
    status === 429 ||
    includesAny(text, [
      'rate-limited',
      'rate limited',
      'rate limit',
      'too many requests',
      '429',
    ])
  ) {
    return result('rate-limited', 'The provider rate limit was reached.', {
      retryable: true,
    })
  }

  if (
    includesAny(text, [
      'replacement transaction underpriced',
      'replacement fee too low',
      'replacement underpriced',
    ])
  ) {
    return result(
      'underpriced',
      'The replacement fee is below the network minimum.',
      { retryable: true }
    )
  }

  if (
    includesAny(text, [
      'transaction underpriced',
      'max fee per gas less than block base fee',
      'max fee per gas less than the block base fee',
      'fee too low',
      'gas price too low',
      'underpriced',
    ])
  ) {
    return result(
      'underpriced',
      'The fee is below the network minimum for the next block.',
      { retryable: true }
    )
  }

  if (status === 422 || status === 403) {
    return result(
      'unknown',
      message || `The provider refused the mint with ${status}.`,
      { fatal: true }
    )
  }

  return result('unknown', message || 'The mint failed.', { retryable: true })
}
