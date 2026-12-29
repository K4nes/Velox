import type { PublicClient } from 'viem'
import {
  buildMintTransactionFor,
  warmMintAuth,
} from '@/lib/mint/mint-provider'
import type {
  DropInfo,
  DropStage,
  MintTransaction,
} from '@/lib/mint/mint-provider'
import { chainSendPolicy } from '@/lib/chain/chain-policy'
import {
  callTransaction,
  clientFor,
  estimateGasFor,
  readHeadFeeContext,
  readNativeBalance,
  readPendingNonce,
  sendTransaction,
  signPreparedTransaction,
} from '@/lib/chain/tx'
import type { SignedRawTx, TxGas } from '@/lib/chain/tx'
import { acceptsTokenId } from '@/lib/collection-source'
import { mapLimit } from '@/lib/core/async'
import { WALLET_CONCURRENCY } from '@/lib/core/concurrency'
import { toMessage } from '@/lib/core/message'
import {
  checkBalanceReservation,
  defaultFcfsConfig,
  DEFAULT_SEADROP_PUBLIC_GAS_LIMIT,
  FCFS_WALLET_CONCURRENCY,
  planFcfsFees,
} from '@/lib/mint/fcfs'
import { gweiToWei, mintableRow, quantityCeiling } from '@/lib/mint/mint-task'
import type { Task, WalletRun } from '@/lib/mint/mint-task'
import { traceMint } from '@/lib/mint/mint-trace'
import {
  simulateMintGasWithTimeOverride,
  tryBuildLocalSeaDropPublicMint,
} from '@/lib/mint/seadrop-public'
import { isErc20Refusal } from '@/lib/scatter/erc20-refusal'
import type { StoredWallet } from '@/lib/wallet/wallets'

export type PreparedMintEntry = {
  walletId: string
  from: `0x${string}`
  transaction: MintTransaction
  gasLimit?: bigint
  signed?: SignedRawTx
  builtLocally?: boolean
}

export type PreparedMint = {
  key: string
  entries: PreparedMintEntry[]
}

export type MintReadiness = {
  candidates: number
  entries: PreparedMintEntry[]
}

// Sends calldata that was already built. It cannot build: the batch reads every wallet's
// build before any send starts, so an unresolved allowance refusal can never arrive after
// another wallet has signed.
export async function mintForWallet(input: {
  wallet: StoredWallet
  gas: TxGas
  transaction: MintTransaction
  shouldAbort?: () => boolean
}): Promise<{
  txHash: string
  chain: string
  from: `0x${string}`
  nonce: number
}> {
  return sendTransaction({
    wallet: input.wallet,
    chainSlug: input.transaction.chain,
    to: input.transaction.to as `0x${string}`,
    data: input.transaction.data as `0x${string}`,
    value: BigInt(input.transaction.value),
    gas: input.gas,
    shouldAbort: input.shouldAbort,
  })
}

export function mintQuantityFor(
  task: Task,
  walletMax: number,
  stage: DropStage | null
): number | null {
  const ceiling = quantityCeiling(walletMax, stage)
  const requested = Number.parseInt(task.quantity, 10)
  const quantity = ceiling > 0 ? Math.min(requested, ceiling) : requested
  return Number.isFinite(quantity) && quantity >= 1 ? quantity : null
}

// The provider states no token, so the task's field is stamped onto the drop. A
// provider that mints no editions never carries one.
export function stampTaskToken(drop: DropInfo, task: Task): DropInfo {
  return {
    ...drop,
    tokenId: acceptsTokenId(drop.source) ? task.tokenId : '',
  }
}

// Everything that must match for prepared calldata to still describe this fire. A stage,
// a token or a quantity change rebuilds rather than signing stale data.
export function prepareKeyFor(task: Task, quantity: number): string {
  const parts = [
    task.stageUuid,
    // The token a Scatter URL names, so prepared calldata never crosses tokens.
    task.drop?.tokenId ?? '',
    quantity,
    task.gasLimit,
    task.maxFee,
    task.priorityFee,
    task.mintMode,
  ]
  if (task.mintMode === 'fcfs') {
    const fcfs = task.fcfs ?? defaultFcfsConfig()
    parts.push(
      String(fcfs.tipBoostPct),
      String(fcfs.maxFeeBlocks),
      fcfs.route,
      fcfs.privateRpcUrl
    )
  }
  return parts.join('|')
}

export function pinnedGasLimitOf(task: Task): bigint | undefined {
  const value = Number.parseInt(task.gasLimit, 10)
  return Number.isFinite(value) && value > 0 ? BigInt(value) : undefined
}

// Reads every selected wallet's build before any wallet signs. A build whose allowance
// requirement cannot be resolved is refused here, because that fix is in the task, and a
// run that sent one wallet first would spend before the refusal was known. A resolved
// allowance is not a refusal; the check reads it and the row carries the verdict. Any
// other build failure is left to the wallet's own row, as before.
// Builds one wallet's mint calldata. In FCFS mode a public SeaDrop v1 stage is
// encoded locally from chain state, so the open-time critical path does not wait on
// OpenSea's `/mint` endpoint (which answers 409 before the stage opens). Any read or
// validation failure falls back to the provider.
export async function buildCalldataForWallet(input: {
  drop: DropInfo
  stage: DropStage | null
  stageUuid: string
  minter: `0x${string}`
  quantity: number
  fcfs: boolean
  client?: PublicClient
}): Promise<{ transaction: MintTransaction; builtLocally: boolean }> {
  const { drop, stage, stageUuid, minter, quantity } = input
  const canBuildLocally =
    input.fcfs &&
    drop.source === 'opensea' &&
    drop.dropType === 'seadrop_v1_erc721' &&
    stage !== null

  if (canBuildLocally && stage !== null) {
    traceMint({ kind: 'build-start', slug: drop.slug, minter, source: 'local' })
    let client = input.client
    if (client === undefined) {
      try {
        client = await clientFor(drop.chain)
      } catch {
        client = undefined
      }
    }
    const local =
      client === undefined
        ? null
        : await tryBuildLocalSeaDropPublicMint({
            drop,
            stage,
            minter,
            quantity,
            client,
          })
    if (local !== null) {
      traceMint({
        kind: 'build-end',
        slug: drop.slug,
        minter,
        source: 'local',
        ok: true,
      })
      return { transaction: local, builtLocally: true }
    }
    traceMint({
      kind: 'build-end',
      slug: drop.slug,
      minter,
      source: 'local',
      ok: false,
    })
    const transaction = await buildMintTransactionFor({
      drop,
      stageUuid,
      minter,
      quantity,
      expectedStageUuid: stageUuid,
      maxMintPrice: stage.priceWei || undefined,
    })
    return { transaction, builtLocally: false }
  }

  traceMint({ kind: 'build-start', slug: drop.slug, minter, source: 'api' })
  try {
    const transaction = await buildMintTransactionFor({
      drop,
      stageUuid,
      minter,
      quantity,
      ...(input.fcfs && stage !== null
        ? {
            expectedStageUuid: stageUuid,
            maxMintPrice: stage.priceWei || undefined,
          }
        : {}),
    })
    traceMint({
      kind: 'build-end',
      slug: drop.slug,
      minter,
      source: 'api',
      ok: true,
    })
    return { transaction, builtLocally: false }
  } catch (error) {
    traceMint({
      kind: 'build-end',
      slug: drop.slug,
      minter,
      source: 'api',
      ok: false,
    })
    throw error
  }
}

export async function buildMintBatch(input: {
  drop: DropInfo
  stageUuid: string
  quantity: number
  wallets: readonly StoredWallet[]
  prepared: Map<string, PreparedMintEntry> | null
  isCurrent: () => boolean
  fcfs?: boolean
  stage?: DropStage | null
}): Promise<{
  entries: Map<string, PreparedMintEntry>
  refusal: string | null
  // Why a wallet has no calldata, when its build failed for a reason other than an
  // unresolved allowance. The send loop reports it rather than building again.
  failures: Map<string, string>
}> {
  const entries = new Map<string, PreparedMintEntry>(input.prepared)
  const failures = new Map<string, string>()
  let refusal: string | null = null
  const isFcfs = input.fcfs === true
  const waveSize = isFcfs ? FCFS_WALLET_CONCURRENCY : WALLET_CONCURRENCY
  const stage =
    input.stage ??
    input.drop.stages.find((entry) => entry.uuid === input.stageUuid) ??
    null
  const client = isFcfs
    ? await clientFor(input.drop.chain).catch(() => undefined)
    : undefined

  // Waves, not one shared cursor. A cursor hands the next wallet to whichever worker frees
  // first, so that wallet is already building when a sibling's unresolved-allowance
  // answer lands, and the refusal stops nothing. A wave waits for its own answers
  // before the next starts.
  for (let index = 0; index < input.wallets.length; index += waveSize) {
    if (refusal !== null || !input.isCurrent()) break

    await Promise.all(
      input.wallets
        .slice(index, index + waveSize)
        .map(async (wallet) => {
          if (refusal !== null || entries.has(wallet.id)) return
          try {
            const built = await buildCalldataForWallet({
              drop: input.drop,
              stage,
              stageUuid: input.stageUuid,
              minter: wallet.address as `0x${string}`,
              quantity: input.quantity,
              fcfs: isFcfs,
              client,
            })
            entries.set(wallet.id, {
              walletId: wallet.id,
              from: wallet.address as `0x${string}`,
              transaction: built.transaction,
              builtLocally: built.builtLocally,
            })
          } catch (error) {
            if (isErc20Refusal(error)) refusal = toMessage(error)
            else failures.set(wallet.id, toMessage(error))
          }
        })
    )
  }

  return { entries, refusal, failures }
}

// A closed stage rejects the pre-open build, so the open-time batch is the real path.
// It builds every mintable wallet's calldata in one round trip, then the commit reuses
// those entries instead of fetching again.
export async function mintReadiness(input: {
  task: Task
  drop: DropInfo
  quantity: number
  rows: readonly WalletRun[]
  preparedMint?: PreparedMint
}): Promise<MintReadiness> {
  const { task, drop, quantity } = input
  const mintable = input.rows.filter(
    (row) =>
      task.wallets.includes(row.walletId) && mintableRow(row, task.stageUuid)
  )
  const prepared =
    input.preparedMint?.key === prepareKeyFor(task, quantity)
      ? new Map(
          input.preparedMint.entries.map((entry) => [entry.walletId, entry])
        )
      : null

  const entries = await Promise.all(
    mintable.map(async (row) => {
      const cached = prepared?.get(row.walletId)
      if (cached) return cached
      try {
        const transaction = await buildMintTransactionFor({
          drop,
          stageUuid: task.stageUuid,
          minter: row.address,
          quantity,
        })
        return {
          walletId: row.walletId,
          from: row.address as `0x${string}`,
          transaction,
        }
      } catch {
        return null
      }
    })
  )

  return {
    candidates: mintable.length,
    entries: entries.filter(
      (entry): entry is PreparedMintEntry => entry !== null
    ),
  }
}

export async function stageConfirmed(
  chainSlug: string,
  entries: readonly PreparedMintEntry[]
): Promise<boolean> {
  // No calldata means no evidence. The caller retries with backoff instead of treating a
  // failed build as a successful readiness check.
  if (entries.length === 0) return false

  // A token-priced mint cannot succeed before the approval the run sends first, so
  // its simulation would revert on the allowance every time and burn the retry
  // budget. The chain-time stage window the caller checked is its gate; the run
  // reports a send failure. Native mints keep the simulation.
  const nativeEntries = entries.filter(
    (entry) => entry.transaction.allowances.length === 0
  )
  if (nativeEntries.length === 0) return true

  const results = await Promise.allSettled(
    nativeEntries.map((entry) =>
      callTransaction({
        chainSlug,
        from: entry.from,
        to: entry.transaction.to as `0x${string}`,
        data: entry.transaction.data as `0x${string}`,
        value: BigInt(entry.transaction.value),
      })
    )
  )
  return results.some((result) => result.status === 'fulfilled')
}

// Builds what it can before the stage opens. `isCurrent` lets the caller stop a batch the
// operator disarmed while it was running.
export async function prepareMintEntries(input: {
  task: Task
  drop: DropInfo
  quantity: number
  wallets: readonly StoredWallet[]
  pinnedGasLimit: bigint | undefined
  isCurrent: () => boolean
}): Promise<PreparedMintEntry[] | null> {
  const isFcfs = input.task.mintMode === 'fcfs'
  const stage =
    input.drop.stages.find((entry) => entry.uuid === input.task.stageUuid) ??
    null
  traceMint({
    kind: 'prepare-start',
    taskId: input.task.id,
    wallets: input.wallets.length,
  })
  const client = isFcfs
    ? await clientFor(input.drop.chain).catch(() => undefined)
    : undefined

  const results = await mapLimit(
    input.wallets,
    isFcfs ? FCFS_WALLET_CONCURRENCY : WALLET_CONCURRENCY,
    async (wallet): Promise<PreparedMintEntry | null> => {
      if (!input.isCurrent()) return null

      if (!isFcfs) {
        try {
          await warmMintAuth(input.drop.source, wallet)
        } catch {
          // The check retries a sign-in; a failed warm must not fail prepare.
        }
      }

      if (!input.isCurrent()) return null
      try {
        // A closed stage rejects the pre-open build. This stays best-effort; the
        // open-time path builds the same calldata when it does not.
        const built = await buildCalldataForWallet({
          drop: input.drop,
          stage,
          stageUuid: input.task.stageUuid,
          minter: wallet.address as `0x${string}`,
          quantity: input.quantity,
          fcfs: isFcfs,
          client,
        })
        const transaction = built.transaction
        let gasLimit = input.pinnedGasLimit
        if (gasLimit === undefined) {
          if (isFcfs) {
            const startTime = stage?.startTime
              ? Date.parse(stage.startTime)
              : NaN
            const simulated = client
              ? await simulateMintGasWithTimeOverride({
                  client,
                  from: wallet.address as `0x${string}`,
                  to: transaction.to as `0x${string}`,
                  data: transaction.data as `0x${string}`,
                  value: BigInt(transaction.value),
                  startTimeSec: Number.isFinite(startTime)
                    ? Math.floor(startTime / 1000)
                    : undefined,
                })
              : null
            if (simulated !== null) {
              gasLimit = simulated
            } else if (built.builtLocally) {
              gasLimit = DEFAULT_SEADROP_PUBLIC_GAS_LIMIT
            } else {
              try {
                gasLimit = await estimateGasFor({
                  wallet,
                  chainSlug: transaction.chain,
                  to: transaction.to as `0x${string}`,
                  data: transaction.data as `0x${string}`,
                  value: BigInt(transaction.value),
                })
              } catch {
                // The stage is still closed, so the commit estimates again.
              }
            }
          } else {
            try {
              gasLimit = await estimateGasFor({
                wallet,
                chainSlug: transaction.chain,
                to: transaction.to as `0x${string}`,
                data: transaction.data as `0x${string}`,
                value: BigInt(transaction.value),
              })
            } catch {
              // The stage is still closed, so the commit estimates again.
            }
          }
        }
        return {
          walletId: wallet.id,
          from: wallet.address as `0x${string}`,
          transaction,
          gasLimit,
          builtLocally: built.builtLocally,
        }
      } catch {
        // Missing calldata falls back to the commit path.
        return null
      }
    }
  )

  const entries = results.filter(
    (entry): entry is PreparedMintEntry => entry !== null
  )
  traceMint({
    kind: 'prepare-end',
    taskId: input.task.id,
    prepared: entries.length,
    localBuilt: entries.filter((entry) => entry.builtLocally === true).length,
  })
  if (!input.isCurrent()) return null
  return entries
}

// Signs every prepared FCFS mint before the open so the fire path only broadcasts
// bytes already in memory. One head read serves the whole batch; a wallet whose
// balance cannot cover value plus gas stays unsigned so send time reports the
// shortfall cleanly.
export async function preSignMintEntries(input: {
  task: Task
  entries: readonly PreparedMintEntry[]
  wallets: readonly StoredWallet[]
  isCurrent: () => boolean
}): Promise<PreparedMintEntry[]> {
  if (input.entries.length === 0) return []
  const chain =
    input.entries[0]?.transaction.chain ?? input.task.drop?.chain ?? ''
  if (chain === '') return [...input.entries]

  const policy = chainSendPolicy(chain)
  const fcfs = input.task.fcfs ?? defaultFcfsConfig()
  let head
  try {
    head = await readHeadFeeContext(chain)
  } catch {
    return [...input.entries]
  }
  const feePlan = planFcfsFees({
    baseFeePerGas: head.baseFeePerGas,
    observedPriorityFee: head.maxPriorityFeePerGas,
    ordering: policy.ordering,
    config: fcfs,
    overrideMaxFee: gweiToWei(input.task.maxFee),
    overridePriorityFee: gweiToWei(input.task.priorityFee),
  })
  const wallets = new Map(input.wallets.map((wallet) => [wallet.id, wallet]))

  return mapLimit(
    input.entries,
    FCFS_WALLET_CONCURRENCY,
    async (entry): Promise<PreparedMintEntry> => {
      if (!input.isCurrent()) return entry
      const wallet = wallets.get(entry.walletId)
      if (!wallet) return entry
      const gasLimit =
        entry.gasLimit ??
        (entry.builtLocally ? DEFAULT_SEADROP_PUBLIC_GAS_LIMIT : undefined)
      if (gasLimit === undefined) return entry
      try {
        const value = BigInt(entry.transaction.value)
        const [nonce, balance] = await Promise.all([
          readPendingNonce(chain, entry.from),
          readNativeBalance(chain, entry.from),
        ])
        if (!input.isCurrent()) return entry
        const reservation = checkBalanceReservation({
          balanceWei: balance,
          valueWei: value,
          gasLimit,
          maxFeePerGas: feePlan.maxFeePerGas,
        })
        if (!reservation.ok) return entry
        const signed = await signPreparedTransaction({
          wallet,
          chainSlug: chain,
          to: entry.transaction.to as `0x${string}`,
          data: entry.transaction.data as `0x${string}`,
          value,
          gasLimit,
          maxFeePerGas: feePlan.maxFeePerGas,
          maxPriorityFeePerGas: feePlan.maxPriorityFeePerGas,
          nonce,
        })
        return { ...entry, gasLimit, signed }
      } catch {
        return entry
      }
    }
  )
}
