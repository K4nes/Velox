import { useEffect, useMemo, useState } from 'react'
import { Scan } from 'lucide-react'

import { CollectionScanBar } from '@/components/collection-scan-bar'
import { usePageStore } from '@/hooks/use-page-store'
import { usePortfolioHandoff } from '@/hooks/use-portfolio-handoff'
import { useBulkSellScan } from '@/hooks/scan/use-bulk-sell-scan'
import { useCollectionOffers } from '@/hooks/data/use-collection-offers'
import { useInstantSellRun } from '@/hooks/run/use-instant-sell-run'
import { useWalletGroups } from '@/hooks/data/use-wallets'
import {
  explainSalesBlockers,
  nextOfferExpirySec,
  planSales,
} from '@/lib/offers/instant-sell'
import type { SellStepState } from '@/lib/offers/sell-run'
import { sellStepsByToken } from '@/lib/offers/sell-run'
import { Inventory } from '@/pages/instant-sell/inventory'
import type { InventoryRow } from '@/pages/instant-sell/inventory'
import { SellRail } from '@/pages/instant-sell/sell-rail'
import { instantSellStore } from '@/pages/instant-sell/store'

const NO_STEPS = new Map<string, SellStepState>()

// setTimeout saturates above 2^31-1 ms and would then fire at once.
const MAX_TIMER_MS = 2_147_000_000

function currentSecond(): number {
  return Math.floor(Date.now() / 1000)
}

export function InstantSellPage() {
  const scan = useBulkSellScan(instantSellStore)
  const fields = usePageStore(instantSellStore)
  const offers = useCollectionOffers(scan.collection, instantSellStore)
  const [hoveredOfferKey, setHoveredOfferKey] = useState<string | null>(null)

  // A settled token keeps only what it still holds. The store survives the
  // page, so a partial fill is not lost by visiting another route and back.
  const soldByToken = fields.soldUnits

  const run = useInstantSellRun({
    onSold: (sold) => {
      const current = instantSellStore.get().soldUnits
      const next = { ...current }
      for (const entry of sold) {
        next[entry.key] = (next[entry.key] ?? 0) + entry.units
      }
      instantSellStore.set({ soldUnits: next })

      const held = new Map(
        scan.selection.map((token) => [token.key, token.quantity])
      )
      const complete = sold
        .filter(
          (entry) => (next[entry.key] ?? 0) >= (held.get(entry.key) ?? Infinity)
        )
        .map((entry) => entry.key)
      if (complete.length > 0) scan.deselect(complete)
    },
    onSettled: offers.refresh,
    store: instantSellStore,
  })
  const { groups } = useWalletGroups()

  // One clock for the plan, advanced when an offer stops being live: a periodic
  // tick would re-render the table through the minutes in between for nothing.
  // The clock is a dependency too, because a fire under the timer's cap leaves
  // the next expiry unchanged and still has to arm the rest of the wait.
  const [nowSec, setNowSec] = useState(currentSecond)
  const nextExpirySec = nextOfferExpirySec(offers.ladder, nowSec)

  useEffect(() => {
    if (nextExpirySec === null) return
    const delay = Math.min(nextExpirySec * 1000 - Date.now(), MAX_TIMER_MS)
    const timer = window.setTimeout(
      () => setNowSec(currentSecond()),
      Math.max(delay, 0)
    )
    return () => window.clearTimeout(timer)
  }, [nextExpirySec, nowSec])

  usePortfolioHandoff({
    busy: scan.running || run.running,
    onReceive: (handoff) => {
      resetSoldUnits()
      changeUrl(handoff.collectionInput)
      changeWallets(handoff.walletIds)
    },
  })

  const planSelection = useMemo(
    () =>
      scan.selection.flatMap((token) => {
        const quantity = Math.max(
          0,
          Math.floor(token.quantity) - (soldByToken[token.key] ?? 0)
        )
        return quantity < 1 ? [] : [{ ...token, quantity }]
      }),
    [scan.selection, soldByToken]
  )

  const plan = useMemo(
    () =>
      planSales({
        selected: planSelection,
        ladder: offers.ladder,
        nowSec,
      }),
    [planSelection, offers.ladder, nowSec]
  )

  const statuses = useMemo(
    () => (run.progress ? sellStepsByToken(run.progress) : NO_STEPS),
    [run.progress]
  )

  const selectedSet = useMemo(
    () => new Set(scan.selectedKeys),
    [scan.selectedKeys]
  )

  const offersState = offers.state

  const rows = useMemo(() => {
    const best = offers.ladder?.offers[0] ?? null

    return scan.rows.map((token): InventoryRow => {
      const selected = selectedSet.has(token.key)
      const assigned = plan.assigned.get(token.key) ?? null
      const remaining = Math.max(
        0,
        Math.floor(token.quantity) - (soldByToken[token.key] ?? 0)
      )
      let blocked: InventoryRow['blocked'] = null

      if (remaining < 1) {
        blocked = 'sold'
      } else if (Math.floor(token.quantity) < 1) {
        blocked = 'sub-unit'
      } else if (selected) {
        blocked = plan.uncovered.get(token.key) ?? null
      } else if (!offers.ladder) {
        blocked =
          offersState.status === 'loading'
            ? 'loading'
            : offersState.status === 'failed'
              ? 'unavailable'
              : 'no-bid'
      } else if (offers.ladder.remainingUnits < 1) {
        blocked = 'depth-exhausted'
      }

      return {
        token,
        best,
        assigned,
        blocked,
        selected,
        soldUnits: Math.min(
          Math.floor(token.quantity),
          soldByToken[token.key] ?? 0
        ),
        remainingUnits: remaining,
        status: statuses.get(token.key),
      }
    })
  }, [scan.rows, selectedSet, plan, statuses, offers.ladder, offersState.status, soldByToken])

  const visibleSelectable = rows.filter(
    (row) => row.remainingUnits >= 1 && (row.selected || row.blocked === null)
  )
  const allVisibleSelected =
    visibleSelectable.length > 0 &&
    visibleSelectable.every((row) => row.selected)
  const someVisibleSelected =
    !allVisibleSelected && visibleSelectable.some((row) => row.selected)

  function toggleVisible() {
    if (visibleSelectable.length === 0) return

    const keys = new Set(visibleSelectable.map((row) => row.token.key))
    const everySelected = visibleSelectable.every((row) => row.selected)
    scan.selectKeys(
      everySelected
        ? scan.selectedKeys.filter((key) => !keys.has(key))
        : [...new Set([...scan.selectedKeys, ...keys])]
    )
  }

  const coveredSelectableKeys = rows
    .filter((row) => row.remainingUnits >= 1 && row.blocked === null)
    .map((row) => row.token.key)

  function selectCovered() {
    if (coveredSelectableKeys.length === 0) return
    scan.selectKeys([...new Set([...scan.selectedKeys, ...coveredSelectableKeys])])
  }

  const bookChanged = useMemo(() => {
    const expired = plan.targets.some(
      (target) => target.offer.expiresAtSec <= nowSec
    )
    const failedStale =
      run.progress?.steps.some(
        (step) =>
          step.status === 'failed' && /expired|changed/i.test(step.error)
      ) ?? false
    return expired || failedStale
  }, [plan.targets, nowSec, run.progress])

  const blockedReason = explainSalesBlockers({
    collection: scan.collection,
    offers: {
      status: offersState.status,
      book: offersState.status === 'idle' ? null : offersState.book,
    },
    ladder: offers.ladder,
    selected: planSelection,
    plan,
  })

  function resetSoldUnits() {
    if (Object.keys(instantSellStore.get().soldUnits).length > 0) {
      instantSellStore.set({ soldUnits: {} })
    }
  }

  function check() {
    run.reset()
    resetSoldUnits()
    void scan.scan()
  }

  function changeUrl(next: string) {
    if (scan.running) return
    resetSoldUnits()
    scan.changeUrl(next)
  }

  function changeWallets(ids: string[]) {
    if (scan.running) return
    resetSoldUnits()
    scan.changeWallets(ids)
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6 lg:h-[calc(100svh-3rem)] lg:flex-none lg:min-h-0 lg:overflow-hidden">
      <CollectionScanBar
        inputId="collection-url"
        url={scan.url}
        onUrlChange={changeUrl}
        urlDisabled={scan.running || run.running}
        groups={groups}
        selectedWallets={scan.selectedWallets}
        onWalletsChange={changeWallets}
        walletsDisabled={scan.running || run.running}
        walletLabelId="instant-wallet-label"
        actionLabel="Check"
        actionIcon={<Scan />}
        actionDisabled={!scan.canScan || run.running}
        busy={scan.running}
        onAction={check}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <Inventory
          state={scan.state}
          rows={rows}
          totalRows={scan.totalRows}
          query={scan.query}
          onQueryChange={scan.setQuery}
          allVisibleSelected={allVisibleSelected}
          someVisibleSelected={someVisibleSelected}
          onToggleVisible={toggleVisible}
          running={run.running}
          onToggleToken={scan.toggleToken}
          currencySymbol={
            plan.currency?.symbol ?? offers.ladder?.currency.symbol ?? 'ETH'
          }
          coveredCount={coveredSelectableKeys.length}
          onSelectCovered={selectCovered}
          hoveredOfferKey={hoveredOfferKey}
        />

        <SellRail
          offers={offersState}
          ladders={offers.ladders}
          ladder={offers.ladder}
          currency={offers.currency}
          onCurrencyChange={offers.setCurrency}
          onRefresh={offers.refresh}
          plan={plan}
          selectedCount={planSelection.length}
          summary={run.summary}
          error={run.error}
          blockedReason={blockedReason}
          running={run.running}
          onAccept={() => void run.start(plan.targets)}
          hoveredOfferKey={hoveredOfferKey}
          onHoverOffer={setHoveredOfferKey}
          bookChanged={bookChanged}
        />
      </div>
    </div>
  )
}
