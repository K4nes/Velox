import { useSwapBatch } from '@/hooks/data/use-swap-batch'
import { useSwapPreview } from '@/hooks/data/use-swap-preview'
import { useSwapRun } from '@/hooks/run/use-swap-run'
import { usePageStore } from '@/hooks/use-page-store'
import { useWalletGroups } from '@/hooks/data/use-wallets'
import {
  explainSwapBlockers,
  withAmountText,
  withMaxAmount,
} from '@/lib/swap/swap-spec'
import type { SwapBatchJob } from '@/lib/swap/swap-batch'
import type { SwapSpec } from '@/lib/swap/swap-spec'
import { SwapComposer } from '@/pages/swap/composer'
import { SwapRail } from '@/pages/swap/rail'
import { SwapWallets } from '@/pages/swap/wallets'
import { swapStore } from '@/pages/swap/store'

// Keeps the first record of each address: two records of one address spend the
// same balance twice.
function dedupeWalletIds(
  ids: readonly string[],
  jobs: readonly SwapBatchJob[]
): string[] {
  const addressOf = new Map(
    jobs.map((job) => [job.walletId, job.address.toLowerCase()] as const)
  )
  const seen = new Set<string>()
  const kept: string[] = []
  for (const id of ids) {
    const address = addressOf.get(id)
    if (address !== undefined) {
      if (seen.has(address)) continue
      seen.add(address)
    }
    kept.push(id)
  }
  return kept
}

export function SwapPage() {
  const { groups } = useWalletGroups()
  const { walletIds, spec, amounts } = usePageStore(swapStore)

  const batch = useSwapBatch(spec, walletIds, amounts, swapStore)
  // Two records of one address would double-spend: keep the rows visible but
  // never quote the batch, so no extra request leaves before the operator picks
  // one record per wallet.
  const duplicates = (batch.value?.duplicateWallets ?? 0) > 0
  // `display` survives an amount edit, so the warning bar does not flicker
  // while the next batch resolves.
  const duplicateCount = batch.display?.duplicateWallets ?? 0
  const preview = useSwapPreview(
    spec,
    duplicates ? null : (batch.value?.jobs[0] ?? null),
    swapStore
  )
  const run = useSwapRun({
    batch: batch.value,
    onSettled: batch.refresh,
    store: swapStore,
  })

  const blockedReason = explainSwapBlockers({
    spec,
    walletIds,
    amounts,
    pending: batch.pending,
    batch: batch.value,
  })

  function removeDuplicates() {
    swapStore.set({
      walletIds: dedupeWalletIds(walletIds, batch.display?.jobs ?? []),
    })
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6 lg:h-[calc(100svh-3rem)] lg:flex-none lg:min-h-0 lg:overflow-hidden">
      <SwapComposer
        groups={groups}
        walletIds={walletIds}
        onWalletIdsChange={(ids) => swapStore.set({ walletIds: ids })}
        spec={spec}
        onSpecChange={(next: SwapSpec) => swapStore.set({ spec: next })}
        disabled={run.running}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <SwapWallets
          batch={batch.display}
          amounts={amounts}
          states={run.states}
          pending={batch.pending}
          disabled={run.running}
          duplicateCount={duplicateCount}
          onRemoveDuplicates={removeDuplicates}
          canRetry={batch.value !== null}
          onRetry={() => void run.start()}
          onAmountChange={(walletId, text) =>
            swapStore.set({
              amounts: withAmountText(swapStore.get().amounts, walletId, text),
            })
          }
          onMaxAmount={(walletId) =>
            swapStore.set({
              amounts: withMaxAmount(swapStore.get().amounts, walletId),
            })
          }
        />
        <SwapRail
          spec={spec}
          walletCount={walletIds.length}
          batch={batch.value}
          preview={preview.value}
          summary={run.summary}
          receivedTo={run.receivedTo}
          error={run.error ?? batch.error}
          blockedReason={blockedReason}
          running={run.running}
          onExecute={run.start}
        />
      </div>
    </div>
  )
}
