import {
  approveToken,
  readTokenAllowance,
  readTokenBalance,
} from '@/lib/chain/erc20'
import { BroadcastError, clientFor, waitForReceipt } from '@/lib/chain/tx'
import type { TxGas } from '@/lib/chain/tx'
import { toMessage } from '@/lib/core/message'
import { allowanceAmountLabel } from '@/lib/mint/allowance'
import type { MintAllowance } from '@/lib/mint/allowance'
import type { StoredWallet } from '@/lib/wallet/wallets'

// The two things that can stop a wallet before its mint is sent. Naming the stage is
// what lets the log say which transaction failed instead of only that one did.
export type ApprovalStage = 'balance' | 'approval'

export type ApprovalRun =
  | { kind: 'ready'; log: string[] }
  | { kind: 'failed'; stage: ApprovalStage; error: string; log: string[] }
  | { kind: 'aborted'; log: string[] }

type AllowanceRead = {
  allowance: MintAllowance
  balance: bigint
  approved: bigint
}

// A token is named for the operator when its display metadata resolved, and by address
// when it did not. The amount always reads from the same rule the check used.
function approvalLineAmount(
  allowance: MintAllowance,
  amount: bigint,
  txHash: string
): string {
  return `Approval ${txHash} for ${allowanceAmountLabel(allowance, amount)} to ${allowance.spender}.`
}

function approvalLine(allowance: MintAllowance, txHash: string): string {
  return approvalLineAmount(allowance, allowance.amount, txHash)
}

// Reads the balance and the allowance again, because a check's answer can be stale by
// the time the list opens. A short balance fails before anything is signed. A covering
// allowance sends nothing. Every other allowance is granted for its exact base-unit
// amount and confirmed before the next one, so a wallet's approvals and its mint stay in
// order. A native list reaches the first line and pays no read.
export async function runApprovals(input: {
  wallet: StoredWallet
  chainSlug: string
  allowances: readonly MintAllowance[]
  gas: TxGas
  shouldAbort: () => boolean
  onApproving: () => void
}): Promise<ApprovalRun> {
  if (input.allowances.length === 0) return { kind: 'ready', log: [] }

  const log: string[] = []
  let client
  try {
    client = await clientFor(input.chainSlug)
  } catch (error) {
    return { kind: 'failed', stage: 'balance', error: toMessage(error), log }
  }

  // Every balance is read before any approval is signed, so one short token cannot cost
  // gas on a sibling token's approval first.
  const reads: AllowanceRead[] = []
  for (const allowance of input.allowances) {
    if (input.shouldAbort()) return { kind: 'aborted', log }

    let read: AllowanceRead
    try {
      const balance = await readTokenBalance({
        client,
        token: allowance.token,
        owner: input.wallet.address as `0x${string}`,
      })
      const approved = await readTokenAllowance({
        client,
        token: allowance.token,
        owner: input.wallet.address as `0x${string}`,
        spender: allowance.spender,
      })
      read = { allowance, balance, approved }
    } catch (error) {
      return { kind: 'failed', stage: 'balance', error: toMessage(error), log }
    }

    if (read.balance < allowance.amount) {
      const short = allowanceAmountLabel(
        allowance,
        allowance.amount - read.balance
      )
      return {
        kind: 'failed',
        stage: 'balance',
        error: `The wallet is short by ${short}.`,
        log,
      }
    }
    reads.push(read)
  }

  for (const read of reads) {
    const { allowance, approved } = read
    if (approved >= allowance.amount) continue
    if (input.shouldAbort()) return { kind: 'aborted', log }

    input.onApproving()
    let txHash: string
    let chain: string
    try {
      const sent = await approveToken({
        wallet: input.wallet,
        chainSlug: input.chainSlug,
        token: allowance.token,
        spender: allowance.spender,
        amount: allowance.amount,
        gas: input.gas,
        shouldAbort: input.shouldAbort,
      })
      txHash = sent.txHash
      chain = sent.chain
    } catch (error) {
      // A stop can land while the send is signing, and that is not an approval failure.
      if (input.shouldAbort()) return { kind: 'aborted', log }
      // A broadcast that may have reached the node carries its hash, and the log keeps
      // it so the operator can find the transaction the run cannot confirm.
      if (error instanceof BroadcastError) {
        log.push(`Approval ${error.txHash} for ${allowance.token}.`)
      }
      return { kind: 'failed', stage: 'approval', error: toMessage(error), log }
    }

    log.push(approvalLine(allowance, txHash))

    let status: 'success' | 'reverted'
    try {
      status = await waitForReceipt(chain, txHash)
    } catch (error) {
      return {
        kind: 'failed',
        stage: 'approval',
        error: toMessage(error),
        log,
      }
    }
    if (status === 'reverted') {
      return {
        kind: 'failed',
        stage: 'approval',
        error: 'The approval transaction reverted.',
        log,
      }
    }

    // A stop that arrives while the approval confirms leaves the approval in place and
    // says so; the mint behind it is never signed.
    if (input.shouldAbort()) return { kind: 'aborted', log }
  }

  return { kind: 'ready', log }
}

// The FCFS pre-flight asks whether every allowance already covers its amount.
// It signs nothing; a short balance is named so the operator knows which token
// to fund before arming.
export async function checkAllowancesCovered(input: {
  wallet: StoredWallet
  chainSlug: string
  allowances: readonly MintAllowance[]
}): Promise<{ covered: boolean; shortBalanceError?: string }> {
  if (input.allowances.length === 0) return { covered: true }

  const client = await clientFor(input.chainSlug)
  for (const allowance of input.allowances) {
    const balance = await readTokenBalance({
      client,
      token: allowance.token,
      owner: input.wallet.address as `0x${string}`,
    })
    const approved = await readTokenAllowance({
      client,
      token: allowance.token,
      owner: input.wallet.address as `0x${string}`,
      spender: allowance.spender,
    })

    if (balance < allowance.amount) {
      const short = allowanceAmountLabel(
        allowance,
        allowance.amount - balance
      )
      return { covered: false, shortBalanceError: `The wallet is short by ${short}.` }
    }
    if (approved < allowance.amount) return { covered: false }
  }

  return { covered: true }
}

type ApprovalAttempt =
  | { status: 'confirmed'; chain: string; txHash: string }
  | { status: 'reverted'; chain: string; txHash: string }
  | { status: 'aborted' }
  | { status: 'error'; error: unknown; txHash?: string }

async function approveAmountAndConfirm(input: {
  wallet: StoredWallet
  chainSlug: string
  allowance: MintAllowance
  amount: bigint
  gas: TxGas
  shouldAbort: () => boolean
}): Promise<ApprovalAttempt> {
  let txHash: string
  let chain: string
  try {
    const sent = await approveToken({
      wallet: input.wallet,
      chainSlug: input.chainSlug,
      token: input.allowance.token,
      spender: input.allowance.spender,
      amount: input.amount,
      gas: input.gas,
      shouldAbort: input.shouldAbort,
    })
    txHash = sent.txHash
    chain = sent.chain
  } catch (error) {
    if (input.shouldAbort()) return { status: 'aborted' }
    return { status: 'error', error }
  }

  let status: 'success' | 'reverted'
  try {
    status = await waitForReceipt(chain, txHash)
  } catch (error) {
    return { status: 'error', error, txHash }
  }
  return status === 'success'
    ? { status: 'confirmed', chain, txHash }
    : { status: 'reverted', chain, txHash }
}

// FCFS approves before the open and waits for every receipt, so no approval sits
// on the mint path. Balances are read before any approval is signed, and a
// token that refuses a non-zero to non-zero approval (USDT) is reset to zero
// first.
export async function preApproveAllowances(input: {
  wallet: StoredWallet
  chainSlug: string
  allowances: readonly MintAllowance[]
  gas: TxGas
  shouldAbort: () => boolean
  onApproving?: () => void
}): Promise<ApprovalRun> {
  if (input.allowances.length === 0) return { kind: 'ready', log: [] }

  const log: string[] = []
  let client
  try {
    client = await clientFor(input.chainSlug)
  } catch (error) {
    return { kind: 'failed', stage: 'balance', error: toMessage(error), log }
  }

  const reads: AllowanceRead[] = []
  for (const allowance of input.allowances) {
    if (input.shouldAbort()) return { kind: 'aborted', log }

    let read: AllowanceRead
    try {
      const balance = await readTokenBalance({
        client,
        token: allowance.token,
        owner: input.wallet.address as `0x${string}`,
      })
      const approved = await readTokenAllowance({
        client,
        token: allowance.token,
        owner: input.wallet.address as `0x${string}`,
        spender: allowance.spender,
      })
      read = { allowance, balance, approved }
    } catch (error) {
      return { kind: 'failed', stage: 'balance', error: toMessage(error), log }
    }

    if (read.balance < allowance.amount) {
      const short = allowanceAmountLabel(
        allowance,
        allowance.amount - read.balance
      )
      return {
        kind: 'failed',
        stage: 'balance',
        error: `The wallet is short by ${short}.`,
        log,
      }
    }
    reads.push(read)
  }

  for (const read of reads) {
    const { allowance, approved } = read
    if (approved >= allowance.amount) continue
    if (input.shouldAbort()) return { kind: 'aborted', log }

    input.onApproving?.()

    const attemptInput = {
      wallet: input.wallet,
      chainSlug: input.chainSlug,
      allowance,
      gas: input.gas,
      shouldAbort: input.shouldAbort,
    }
    let approval = await approveAmountAndConfirm({
      ...attemptInput,
      amount: allowance.amount,
    })

    if (approval.status === 'error' || approval.status === 'reverted') {
      if (approval.status === 'error' && approval.error instanceof BroadcastError) {
        log.push(
          approvalLineAmount(allowance, allowance.amount, approval.error.txHash)
        )
        return {
          kind: 'failed',
          stage: 'approval',
          error: toMessage(approval.error),
          log,
        }
      }
      if (input.shouldAbort()) return { kind: 'aborted', log }
      if (approval.status === 'reverted') {
        log.push(approvalLineAmount(allowance, allowance.amount, approval.txHash))
      }

      // A token like USDT rejects a non-zero to non-zero change; grant zero and
      // retry the amount once.
      if (approved > 0n) {
        const reset = await approveAmountAndConfirm({
          ...attemptInput,
          amount: 0n,
        })
        if (reset.status === 'aborted') return { kind: 'aborted', log }
        if (reset.status === 'error') {
          if (reset.error instanceof BroadcastError) {
            log.push(approvalLineAmount(allowance, 0n, reset.error.txHash))
          } else if (reset.txHash !== undefined) {
            log.push(approvalLineAmount(allowance, 0n, reset.txHash))
          }
          return {
            kind: 'failed',
            stage: 'approval',
            error: toMessage(reset.error),
            log,
          }
        }
        if (reset.status === 'reverted') {
          log.push(approvalLineAmount(allowance, 0n, reset.txHash))
          return {
            kind: 'failed',
            stage: 'approval',
            error: 'The approval transaction reverted.',
            log,
          }
        }
        log.push(approvalLineAmount(allowance, 0n, reset.txHash))

        approval = await approveAmountAndConfirm({
          ...attemptInput,
          amount: allowance.amount,
        })
      }
    }

    if (approval.status === 'aborted') return { kind: 'aborted', log }
    if (approval.status === 'error') {
      if (approval.error instanceof BroadcastError) {
        log.push(
          approvalLineAmount(allowance, allowance.amount, approval.error.txHash)
        )
      } else if (approval.txHash !== undefined) {
        log.push(
          approvalLineAmount(allowance, allowance.amount, approval.txHash)
        )
      }
      return {
        kind: 'failed',
        stage: 'approval',
        error: toMessage(approval.error),
        log,
      }
    }
    if (approval.status === 'reverted') {
      log.push(approvalLineAmount(allowance, allowance.amount, approval.txHash))
      return {
        kind: 'failed',
        stage: 'approval',
        error: 'The approval transaction reverted.',
        log,
      }
    }

    log.push(approvalLineAmount(allowance, allowance.amount, approval.txHash))
    if (input.shouldAbort()) return { kind: 'aborted', log }
  }

  return { kind: 'ready', log }
}
