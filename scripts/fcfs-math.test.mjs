import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeFunctionData } from 'viem'

// Type stripping is unflagged from Node 22.18 and 23.6. Older releases in the
// repo's supported range cannot load the .ts modules, so the cases stay skipped
// there instead of turning the suite red.
const [major, minor] = process.versions.node.split('.').map(Number)
const stripsTypes =
  major >= 24 || (major === 22 && minor >= 18) || (major === 23 && minor >= 6)
const skip = stripsTypes ? false : 'needs Node >= 22.18 for type stripping'

const fcfs = stripsTypes ? await import('../src/lib/mint/fcfs.ts') : {}
const taxonomy = stripsTypes
  ? await import('../src/lib/mint/error-taxonomy.ts')
  : {}
const seadrop = stripsTypes
  ? await import('../src/lib/mint/seadrop-public-abi.ts')
  : {}

const GWEI = 1_000_000_000n

test('computeNextBaseFee rounds up 1.125 per block', { skip }, () => {
  const { computeNextBaseFee } = fcfs
  assert.equal(computeNextBaseFee(1_000_000_000n, 0), 1_000_000_000n)
  assert.equal(computeNextBaseFee(1_000_000_000n, 1), 1_125_000_000n)
  assert.equal(computeNextBaseFee(1_000_000_000n, 4), 1_601_806_641n)
  // 3 -> (3375 + 999) / 1000 = 4, a fractional wei rounds up.
  assert.equal(computeNextBaseFee(1n, 1), 2n)
  assert.equal(computeNextBaseFee(3n, 1), 4n)
  assert.equal(computeNextBaseFee(1n, 3), 4n)
})

test('computeNextBaseFee caps at twelve blocks and floors negatives', { skip }, () => {
  const { computeNextBaseFee } = fcfs
  assert.equal(computeNextBaseFee(1_000_000_000n, 100), computeNextBaseFee(1_000_000_000n, 12))
  assert.equal(computeNextBaseFee(1_000_000_000n, -5), 1_000_000_000n)
  assert.equal(computeNextBaseFee(1_000_000_000n, 2.9), computeNextBaseFee(1_000_000_000n, 2))
})

test('defaultFcfsConfig states the per-ordering defaults', { skip }, () => {
  const { defaultFcfsConfig } = fcfs
  assert.deepEqual(defaultFcfsConfig('arrival-fcfs'), {
    tipBoostPct: 0,
    maxFeeBlocks: 2,
    bumpPct: 15,
    maxReplacements: 2,
    route: 'auto',
    privateRpcUrl: '',
    maxTotalSpendEth: '',
  })
  assert.equal(defaultFcfsConfig('builder-market').tipBoostPct, 25)
  assert.equal(defaultFcfsConfig('builder-market').maxFeeBlocks, 4)
  assert.equal(defaultFcfsConfig('builder-market').maxReplacements, 3)
  assert.equal(defaultFcfsConfig('priority-snapshot').tipBoostPct, 20)
  assert.equal(defaultFcfsConfig('priority-snapshot').maxFeeBlocks, 3)
  assert.equal(defaultFcfsConfig('priority-fee').tipBoostPct, 20)
  assert.equal(defaultFcfsConfig().tipBoostPct, 20)
})

test('planFcfsFees boosts the tip for builder-market', { skip }, () => {
  const { planFcfsFees, computeNextBaseFee, defaultFcfsConfig } = fcfs
  const config = defaultFcfsConfig('builder-market')
  const plan = planFcfsFees({
    baseFeePerGas: 10n * GWEI,
    observedPriorityFee: 2n * GWEI,
    ordering: 'builder-market',
    config,
  })
  assert.equal(plan.maxPriorityFeePerGas, 2_500_000_000n)
  const projected = computeNextBaseFee(10n * GWEI, 4)
  assert.equal(plan.maxFeePerGas, projected + plan.maxPriorityFeePerGas)
  assert.ok(plan.maxFeePerGas >= plan.maxPriorityFeePerGas)
})

test('planFcfsFees boosts the tip for priority orderings', { skip }, () => {
  const { planFcfsFees, defaultFcfsConfig } = fcfs
  for (const ordering of ['priority-snapshot', 'priority-fee']) {
    const plan = planFcfsFees({
      baseFeePerGas: 1n * GWEI,
      observedPriorityFee: 1n * GWEI,
      ordering,
      config: defaultFcfsConfig(ordering),
    })
    assert.equal(plan.maxPriorityFeePerGas, 1_200_000_000n, ordering)
  }
})

test('planFcfsFees ignores the tip boost on arrival-fcfs', { skip }, () => {
  const { planFcfsFees } = fcfs
  const plan = planFcfsFees({
    baseFeePerGas: 1n * GWEI,
    observedPriorityFee: 2n * GWEI,
    ordering: 'arrival-fcfs',
    config: { tipBoostPct: 500, maxFeeBlocks: 2 },
  })
  assert.equal(plan.maxPriorityFeePerGas, 2n * GWEI)
  assert.equal(plan.maxFeePerGas, 1_265_625_000n + 2n * GWEI)
})

test('planFcfsFees floors the priority fee per ordering', { skip }, () => {
  const { planFcfsFees } = fcfs
  const arrival = planFcfsFees({
    baseFeePerGas: 1n * GWEI,
    ordering: 'arrival-fcfs',
    config: { tipBoostPct: 0, maxFeeBlocks: 2 },
  })
  assert.equal(arrival.maxPriorityFeePerGas, 100_000_000n)

  const snapshot = planFcfsFees({
    baseFeePerGas: 1n * GWEI,
    ordering: 'priority-snapshot',
    config: { tipBoostPct: 20, maxFeeBlocks: 3 },
  })
  assert.equal(snapshot.maxPriorityFeePerGas, 1_800_000_000n)
})

test('planFcfsFees applies manual overrides and clamps the tip to the cap', { skip }, () => {
  const { planFcfsFees } = fcfs
  const manual = planFcfsFees({
    baseFeePerGas: 10n * GWEI,
    observedPriorityFee: 2n * GWEI,
    ordering: 'builder-market',
    config: { tipBoostPct: 25, maxFeeBlocks: 4 },
    overrideMaxFee: 3n * GWEI,
    overridePriorityFee: 1n * GWEI,
  })
  assert.equal(manual.maxPriorityFeePerGas, 1n * GWEI)
  assert.equal(manual.maxFeePerGas, 3n * GWEI)

  const clamped = planFcfsFees({
    baseFeePerGas: 0n,
    observedPriorityFee: 5n * GWEI,
    ordering: 'priority-fee',
    config: { tipBoostPct: 20, maxFeeBlocks: 3 },
    overrideMaxFee: 1n * GWEI,
  })
  assert.equal(clamped.maxPriorityFeePerGas, 6n * GWEI)
  assert.equal(clamped.maxFeePerGas, 6n * GWEI)
})

test('bumpReplacementFees enforces at least a 10% bump on both fields', { skip }, () => {
  const { bumpReplacementFees } = fcfs
  const prev = { maxFeePerGas: 100n, maxPriorityFeePerGas: 20n }
  const next = bumpReplacementFees(prev, 3)
  assert.equal(next.maxFeePerGas, 110n)
  assert.equal(next.maxPriorityFeePerGas, 22n)
  assert.ok(next.maxFeePerGas * 100n >= prev.maxFeePerGas * 110n)
  assert.ok(next.maxPriorityFeePerGas * 100n >= prev.maxPriorityFeePerGas * 110n)

  const rounded = bumpReplacementFees({ maxFeePerGas: 101n, maxPriorityFeePerGas: 21n }, 15)
  // ceil(101 * 1.15) = 117; ceil(21 * 1.15) = 25.
  assert.equal(rounded.maxFeePerGas, 117n)
  assert.equal(rounded.maxPriorityFeePerGas, 25n)
})

test('bumpReplacementFees guarantees a strict increase and a zero floor', { skip }, () => {
  const { bumpReplacementFees } = fcfs
  const zero = bumpReplacementFees(
    { maxFeePerGas: 0n, maxPriorityFeePerGas: 0n },
    10
  )
  assert.equal(zero.maxFeePerGas, 1_000_000_000n)
  assert.equal(zero.maxPriorityFeePerGas, 1_000_000_000n)

  const clamped = bumpReplacementFees(
    { maxFeePerGas: 20n, maxPriorityFeePerGas: 100n },
    10
  )
  assert.ok(clamped.maxFeePerGas >= clamped.maxPriorityFeePerGas)
  assert.ok(clamped.maxPriorityFeePerGas > 100n)
})

test('checkBalanceReservation matches the exact boundary', { skip }, () => {
  const { checkBalanceReservation } = fcfs
  const exact = checkBalanceReservation({
    balanceWei: 1_000_000n,
    valueWei: 400_000n,
    gasLimit: 100_000n,
    maxFeePerGas: 6n,
  })
  assert.equal(exact.requiredWei, 1_000_000n)
  assert.equal(exact.shortfallWei, 0n)
  assert.equal(exact.ok, true)

  const short = checkBalanceReservation({
    balanceWei: 999_999n,
    valueWei: 400_000n,
    gasLimit: 100_000n,
    maxFeePerGas: 6n,
  })
  assert.equal(short.requiredWei, 1_000_000n)
  assert.equal(short.shortfallWei, 1n)
  assert.equal(short.ok, false)
})

test('validateFcfsOverrides refuses a bump below 10%', { skip }, () => {
  const { validateFcfsOverrides } = fcfs
  assert.match(validateFcfsOverrides({ bumpPct: 9 }), /10/)
  assert.equal(validateFcfsOverrides({ bumpPct: 10 }), null)
  assert.equal(validateFcfsOverrides({ maxFee: 2n * GWEI, priorityFee: GWEI }), null)
  assert.notEqual(validateFcfsOverrides({ maxFee: 1n * GWEI, priorityFee: 2n * GWEI }), null)
})

test('classifyMintError reads OpenSea codes', { skip }, () => {
  const { classifyMintError } = taxonomy
  const cases = [
    ['NOT_MINTING', 'not-active', true, false],
    ['MINT_PRICE_EXCEEDS_MAX', 'price-exceeded', false, true],
    ['INSUFFICIENT_BALANCE', 'insufficient-funds', false, true],
    ['MINTER_NOT_ELIGIBLE', 'not-eligible', false, true],
    ['MINT_LIMIT_EXCEEDED', 'limit-exceeded', false, true],
    ['SUPPLY_EXHAUSTED', 'supply-exhausted', false, true],
  ]
  for (const [code, category, retryable, fatal] of cases) {
    const result = classifyMintError({
      status: 409,
      code,
      message: `OpenSea said ${code}`,
    })
    assert.equal(result.category, category, code)
    assert.equal(result.retryable, retryable, code)
    assert.equal(result.fatal, fatal, code)
    assert.ok(result.reason.length > 0, code)
  }

  const limited = classifyMintError({
    status: 429,
    code: 'rate-limited',
    message: 'OpenSea rate limit reached.',
  })
  assert.equal(limited.category, 'rate-limited')
  assert.equal(limited.retryable, true)
  assert.equal(limited.fatal, false)
})

test('classifyMintError reads SeaDrop error names', { skip }, () => {
  const { classifyMintError } = taxonomy
  const cases = [
    ['NotActive()', 'not-active'],
    ['MintQuantityExceedsMaxSupply()', 'supply-exhausted'],
    ['MintQuantityExceedsMaxMintedPerWallet()', 'limit-exceeded'],
    ['IncorrectPayment()', 'price-exceeded'],
    ['FeeRecipientNotAllowed()', 'fee-recipient'],
    ['PayerNotAllowed()', 'payer-not-allowed'],
    ['SignatureAlreadyUsed()', 'signature-used'],
  ]
  for (const [name, category] of cases) {
    const result = classifyMintError(new Error(`execution reverted: ${name}`))
    assert.equal(result.category, category, name)
  }
  const signature = classifyMintError(new Error('execution reverted: SignatureAlreadyUsed()'))
  assert.equal(signature.retryable, false)
  assert.equal(signature.fatal, true)
})

test('classifyMintError reads RPC messages', { skip }, () => {
  const { classifyMintError } = taxonomy
  const known = classifyMintError(new Error('already known'))
  assert.equal(known.category, 'already-known')
  assert.equal(known.alreadyKnown, true)

  const knownTx = classifyMintError({ message: 'known transaction: 0xabc' })
  assert.equal(knownTx.category, 'already-known')
  assert.equal(knownTx.alreadyKnown, true)

  const nonce = classifyMintError(
    new Error('nonce too low: next nonce 7, tx nonce 6')
  )
  assert.equal(nonce.category, 'nonce-too-low')
  assert.equal(nonce.nonceTooLow, true)

  const replacement = classifyMintError(
    new Error('replacement transaction underpriced')
  )
  assert.equal(replacement.category, 'underpriced')
  assert.equal(replacement.retryable, true)

  const baseFee = classifyMintError(
    new Error('max fee per gas less than block base fee')
  )
  assert.equal(baseFee.category, 'underpriced')
  assert.equal(baseFee.retryable, true)

  const funds = classifyMintError(
    new Error('insufficient funds for gas * price + value')
  )
  assert.equal(funds.category, 'insufficient-funds')
  assert.equal(funds.retryable, false)
})

test('encodeSeaDropPublicMint encodes the exact mintPublic selector', { skip }, () => {
  const { encodeSeaDropPublicMint, SEADROP_V1_ADDRESS, SEADROP_PUBLIC_ABI } = seadrop
  assert.equal(SEADROP_V1_ADDRESS, '0x00005EA00Ac477B1030CE78506496e8C2dE24bf5')
  const nftContract = '0x00000000000000000000000000000000000000aa'
  const feeRecipient = '0x00000000000000000000000000000000000000bb'
  const data = encodeSeaDropPublicMint({
    nftContract,
    feeRecipient,
    quantity: 2,
  })
  assert.equal(data.slice(0, 10), '0x161ac21f')

  const decoded = decodeFunctionData({ abi: SEADROP_PUBLIC_ABI, data })
  assert.equal(decoded.functionName, 'mintPublic')
  assert.deepEqual(
    decoded.args.map((arg) =>
      typeof arg === 'string' ? arg.toLowerCase() : arg
    ),
    [nftContract, feeRecipient, '0x0000000000000000000000000000000000000000', 2n]
  )
})

test('encodeSeaDropPublicMint keeps an explicit payer', { skip }, () => {
  const { encodeSeaDropPublicMint, SEADROP_PUBLIC_ABI } = seadrop
  const payer = '0x00000000000000000000000000000000000000cc'
  const data = encodeSeaDropPublicMint({
    nftContract: '0x00000000000000000000000000000000000000aa',
    feeRecipient: '0x00000000000000000000000000000000000000bb',
    minterIfNotPayer: payer,
    quantity: 1,
  })
  const decoded = decodeFunctionData({ abi: SEADROP_PUBLIC_ABI, data })
  assert.equal(String(decoded.args[2]).toLowerCase(), payer)
  assert.equal(decoded.args[3], 1n)
})
