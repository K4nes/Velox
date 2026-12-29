import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import {
  applyProbeVerdicts,
  blockedReason,
  createTask,
  mintableRow,
  reasonFor,
  stageStatusFor,
  startRefusalFor,
  taskView,
} from '@/lib/mint/mint-task'
import type { WalletRun } from '@/lib/mint/mint-task'
import { ScatterError } from '@/lib/scatter/error'
import { isMissingTokenIdRefusal } from '@/lib/scatter/probe'
import { recordedAllowanceModel } from '../support/scatter'

test('a run block belongs to the list it was taken against', () => {
  const row: WalletRun = {
    walletId: 'wallet-1',
    label: 'Wallet 1',
    address: '0x0000000000000000000000000000000000000001',
    caps: { public: 1, other: 1 },
    status: 'blocked',
    statusStage: 'public',
    error: 'This Scatter list needs an ERC-20 allowance',
    mintedStages: [],
    probe: null,
  }

  // The batch never takes the blocked row on the list that blocked it.
  expect(mintableRow(row, 'public')).toBe(false)
  expect(blockedReason(row, 'public')).toBe(row.error ?? null)

  // The same row is free to mint on another list, and the old reason does not leak.
  expect(mintableRow(row, 'other')).toBe(true)
  expect(blockedReason(row, 'other')).toBeNull()

  // A failed build refuses the batch until a new Check answers it, so it is neither
  // mintable nor a startable task.
  const failed: WalletRun = {
    ...row,
    status: 'eligible',
    statusStage: 'public',
    probe: {
      stageUuid: 'public',
      status: 'failed',
      error: 'The build timed out',
      allowances: [],
    },
  }
  expect(mintableRow(failed, 'public')).toBe(false)
  expect(blockedReason(failed, 'public')).toBeNull()
  const failedTask = createTask()
  failedTask.wallets = [failed.walletId]
  failedTask.stageUuid = 'public'
  failedTask.checked = true
  expect(startRefusalFor(failedTask, [failed])).toContain('failed')

  // A successful build outranks a failed list read: the row becomes eligible and
  // the old read error leaves the log.
  const recovered: WalletRun = {
    ...row,
    status: 'failed',
    statusStage: 'public',
    checkFailed: true,
    error: 'The list read failed',
    caps: {},
    probe: { stageUuid: 'public', status: 'eligible', allowances: [] },
  }
  expect(stageStatusFor(recovered, 'public', false)).toBe('eligible')
  expect(mintableRow(recovered, 'public')).toBe(true)
  expect(reasonFor(recovered, 'public')).toBeNull()
  expect(blockedReason(recovered, 'public')).toBeNull()

  // A build that succeeds outranks a list that reported no remaining allowance.
  const capped: WalletRun = { ...recovered, checkFailed: false, caps: { public: 0 } }
  const applied = applyProbeVerdicts(
    [capped],
    'public',
    new Map([[capped.walletId, { status: 'eligible' as const }]])
  )[0]
  expect(applied?.caps.public).toBeNull()
  expect(mintableRow(applied as WalletRun, 'public')).toBe(true)

  // A wallet that has not granted the allowance stays in the batch: the run grants it
  // before it signs, so Start takes the row.
  const needsApproval: WalletRun = {
    ...row,
    status: 'eligible',
    statusStage: 'public',
    probe: {
      stageUuid: 'public',
      status: 'needs-approval',
      error: 'The allowance is short by 20 Basecat.',
      allowances: [],
    },
  }
  expect(stageStatusFor(needsApproval, 'public', false)).toBe('needs-approval')
  expect(mintableRow(needsApproval, 'public')).toBe(true)
  expect(reasonFor(needsApproval, 'public')).toBe(
    needsApproval.probe?.error ?? null
  )
  const task = createTask()
  task.wallets = [needsApproval.walletId]
  task.stageUuid = 'public'
  task.checked = true
  expect(startRefusalFor(task, [needsApproval])).toBeNull()
})

test('an allowance verdict covers the quantity it priced', () => {
  const row: WalletRun = {
    walletId: 'wallet-1',
    label: 'Wallet 1',
    address: '0x0000000000000000000000000000000000000001',
    caps: { public: null },
    status: 'eligible',
    statusStage: 'public',
    mintedStages: [],
    probe: null,
  }
  const task = createTask()
  task.wallets = [row.walletId]
  task.stageUuid = 'public'
  task.checked = true

  // An allowance read that failed leaves the token position unknown, so the row is
  // not mintable and Start explains that Check must run again.
  const failedRow: WalletRun = {
    ...row,
    probe: {
      stageUuid: 'public',
      status: 'failed',
      error: 'execution reverted',
      allowances: [recordedAllowanceModel],
      quantity: 1,
    },
  }
  expect(mintableRow(failedRow, 'public')).toBe(false)
  expect(startRefusalFor(task, [failedRow])).toContain('could not be checked')

  // A verdict priced at quantity 1 does not cover a task raised to 2.
  const eligibleRow: WalletRun = {
    ...row,
    probe: {
      stageUuid: 'public',
      status: 'eligible',
      allowances: [recordedAllowanceModel],
      quantity: 1,
    },
  }
  task.quantity = '1'
  expect(startRefusalFor(task, [eligibleRow])).toBeNull()
  task.quantity = '2'
  expect(startRefusalFor(task, [eligibleRow])).toContain('smaller quantity')

  // A multi-token allowance keeps every unit and prices each against the quantity.
  const multiRow: WalletRun = {
    ...row,
    probe: {
      stageUuid: 'public',
      status: 'eligible',
      allowances: [recordedAllowanceModel, recordedAllowanceModel],
      quantity: 2,
    },
  }
  const view = taskView({
    task,
    rows: [multiRow],
    runningIds: [],
    knownWalletIds: new Set([row.walletId]),
    locked: false,
    nowMs: Date.now(),
    blockSample: null,
  })
  expect(view.allowanceUnits).toHaveLength(2)
  expect(view.allowanceTotals).toEqual([
    40_000000000000000000n,
    40_000000000000000000n,
  ])
})

test('only a missing token ID refusal is a task block', () => {
  const refusal = (message: string, code = '422') =>
    new ScatterError(422, code, message)

  // A missing ID is the operator's fix. The provider's own wording is what the row
  // carries, so the classifier reads both the message and the code.
  expect(isMissingTokenIdRefusal(refusal('Token ID is required'))).toBe(true)
  expect(isMissingTokenIdRefusal(refusal('Missing token ID'))).toBe(true)
  expect(isMissingTokenIdRefusal(refusal('tokenId must be provided'))).toBe(true)
  expect(isMissingTokenIdRefusal(refusal('This list requires a token ID'))).toBe(
    true
  )
  expect(isMissingTokenIdRefusal(refusal('tokenId absent'))).toBe(true)
  expect(isMissingTokenIdRefusal(refusal('Token ID not found'))).toBe(true)
  expect(
    isMissingTokenIdRefusal(new ScatterError(422, 'MISSING_TOKEN_ID', 'refused'))
  ).toBe(true)

  // A token the wallet does not hold, or any other refusal, is not a task fix.
  expect(
    isMissingTokenIdRefusal(
      refusal('Token ID 42 is not held by this wallet')
    )
  ).toBe(false)
  expect(isMissingTokenIdRefusal(refusal('Scatter build failed'))).toBe(false)
})
