import { Scan } from 'lucide-react'
import { useCallback, useMemo } from 'react'

import { CollectionScanBar } from '@/components/collection-scan-bar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useBulkSellScan } from '@/hooks/scan/use-bulk-sell-scan'
import { useCancelRun } from '@/hooks/run/use-cancel-run'
import { useListingRun } from '@/hooks/run/use-listing-run'
import { useWalletGroups } from '@/hooks/data/use-wallets'
import { usePageStore } from '@/hooks/use-page-store'
import { usePortfolioHandoff } from '@/hooks/use-portfolio-handoff'
import type { PortfolioActionHandoff } from '@/lib/navigation/handoff'
import { ActiveListings, CancelRail } from '@/pages/bulk-sell/cancel-rail'
import { Inventory } from '@/pages/bulk-sell/inventory'
import { ListingRail } from '@/pages/bulk-sell/listing-rail'
import { bulkSellCancelStore, bulkSellStore } from '@/pages/bulk-sell/store'
import type { BulkSellTab } from '@/pages/bulk-sell/state'

export function BulkSellPage() {
  const scan = useBulkSellScan(bulkSellStore)
  const fields = usePageStore(bulkSellStore)
  const run = useListingRun({
    selected: scan.selection,
    collection: scan.collection,
    onListed: scan.deselect,
    store: bulkSellStore,
  })
  // One identity per scan, because the cancel tab re-reads whenever this list
  // changes and a fresh array on every render would refetch on every render.
  const wallets = useMemo(
    () =>
      scan.state.status === 'ready'
        ? scan.state.scans.map((entry) => entry.wallet)
        : [],
    [scan.state]
  )
  const cancel = useCancelRun({
    collection: scan.collection,
    wallets,
    active: fields.tab === 'cancel',
    store: bulkSellCancelStore,
  })
  const { groups } = useWalletGroups()

  // Tokens the portfolio named before this route's scan produced the rows they
  // refer to. The selection lands once the scan settles, or is dropped when no
  // row matches.
  usePortfolioHandoff({
    busy: scan.running || run.running || cancel.running,
    onReceive: useCallback((received: PortfolioActionHandoff) => {
      bulkSellStore.set({
        tab: 'create',
        url: received.collectionInput,
        walletIds: received.walletIds,
        tokens: [],
        state: { status: 'idle' },
        selectedKeys: [],
      })
    }, []),
    selectionReady: scan.state.status === 'ready',
    onApplySelection: useCallback(
      (keys: string[]) => {
        const selectable = new Set(
          scan.rows
            .filter((row) => Math.floor(row.quantity) >= 1)
            .map((row) => row.key)
        )
        scan.selectKeys(keys.filter((key) => selectable.has(key)))
      },
      [scan]
    ),
  })

  function check() {
    run.reset()
    void scan.scan()
  }

  function changeTab(tab: BulkSellTab) {
    bulkSellStore.set({ tab })
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6 lg:h-[calc(100svh-3rem)] lg:flex-none lg:min-h-0 lg:overflow-hidden">
      <Tabs
        value={fields.tab}
        onValueChange={(next) =>
          changeTab(next === 'cancel' ? 'cancel' : 'create')
        }
        className="flex min-h-0 flex-1 flex-col gap-4"
      >
        <TabsList className="grid h-9 w-full shrink-0 grid-cols-2 self-start sm:w-[320px]">
          <TabsTrigger value="create" className="focus-visible:ring-[1px]">
            Create listings
          </TabsTrigger>
          <TabsTrigger value="cancel" className="focus-visible:ring-[1px]">
            Cancel listings
          </TabsTrigger>
        </TabsList>

        <CollectionScanBar
          inputId="collection-url"
          url={scan.url}
          onUrlChange={scan.changeUrl}
          urlDisabled={scan.running || run.running || cancel.running}
          groups={groups}
          selectedWallets={scan.selectedWallets}
          onWalletsChange={scan.changeWallets}
          walletsDisabled={scan.running || run.running || cancel.running}
          walletLabelId="bulk-wallet-label"
          actionIcon={<Scan />}
          actionDisabled={!scan.canScan || run.running || cancel.running}
          busy={scan.running}
          onAction={check}
        />

        <TabsContent value="create" className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
            <Inventory
              state={scan.state}
              rows={scan.rows}
              totalRows={scan.totalRows}
              query={scan.query}
              onQueryChange={scan.setQuery}
              selectedKeys={scan.selectedKeys}
              tokenStates={run.tokenStates}
              running={run.running}
              onToggleToken={scan.toggleToken}
              onToggleAll={scan.toggleAll}
              onRetry={() => void run.start()}
              canRetry={!run.running && run.blockedReason === null}
            />

            <ListingRail
              price={run.price}
              onPriceChange={run.setPrice}
              durationDays={run.durationDays}
              onDurationChange={run.setDuration}
              itemCount={scan.selection.length}
              symbol={scan.collection?.listingCurrency.symbol ?? 'ETH'}
              decimals={scan.collection?.listingCurrency.decimals ?? 18}
              estimatedTotals={run.estimatedTotals}
              summary={run.summary}
              error={run.error}
              blockedReason={run.blockedReason}
              running={run.running}
              onCreate={() => void run.start()}
            />
          </div>
        </TabsContent>

        <TabsContent value="cancel" className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
            <ActiveListings
              read={cancel.read}
              listings={cancel.listings}
              selectedKeys={cancel.selectedKeys}
              steps={cancel.steps}
              running={cancel.running}
              currency={
                scan.collection?.listingCurrency ?? {
                  address: '',
                  symbol: 'ETH',
                  decimals: 18,
                }
              }
              onToggleOrder={cancel.toggleOrder}
              onToggleAll={cancel.toggleAll}
              onRetry={() => void cancel.reload()}
            />

            <CancelRail
              read={cancel.read}
              pending={cancel.pending}
              summary={cancel.summary}
              error={cancel.error}
              running={cancel.running}
              currency={
                scan.collection?.listingCurrency ?? {
                  address: '',
                  symbol: 'ETH',
                  decimals: 18,
                }
              }
              onCancel={() => void cancel.cancel()}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
