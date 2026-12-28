import { Scan } from 'lucide-react'

import { CollectionScanBar } from '@/components/collection-scan-bar'
import { usePortfolioHandoff } from '@/hooks/use-portfolio-handoff'
import { useTransferRun } from '@/hooks/run/use-transfer-run'
import { useTransferScan } from '@/hooks/scan/use-transfer-scan'
import { Inventory } from '@/pages/transfer/inventory'
import { TransferRail } from '@/pages/transfer/rail'
import { transferStore } from '@/pages/transfer/store'

export function TransferPage() {
  const scan = useTransferScan(transferStore)
  const run = useTransferRun({
    wallets: scan.wallets,
    selections: scan.selection,
    chain: scan.collection?.chain ?? null,
    onSpent: scan.applySpent,
    onDeselect: scan.deselect,
    store: transferStore,
  })
  // A row is selectable only after its standard probe answers, so the
  // selection waits for the probes rather than dropping every token.
  const selectionReady =
    scan.state.status === 'ready' &&
    !scan.rows.some((row) => row.blocked === 'checking')

  usePortfolioHandoff({
    busy: scan.running || run.running,
    onReceive: (handoff) => {
      transferStore.set({
        url: handoff.collectionInput,
        walletIds: handoff.walletIds,
        state: { status: 'idle' },
        tokens: [],
        query: '',
        selectedKeys: [],
        amounts: new Map(),
        spent: new Map(),
      })
    },
    selectionReady,
    onApplySelection: (keys) => {
      const selectable = new Set(
        scan.rows
          .filter((row) => row.selectable)
          .map((row) => row.token.key)
      )
      for (const key of keys) {
        if (selectable.has(key) && !scan.selectedKeys.includes(key)) {
          scan.toggleToken(key)
        }
      }
    },
  })

  function check() {
    run.reset()
    void scan.scan()
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6 lg:h-[calc(100svh-3rem)] lg:flex-none lg:min-h-0 lg:overflow-hidden">
      <CollectionScanBar
        inputId="collection-url"
        url={scan.url}
        onUrlChange={scan.changeUrl}
        urlDisabled={scan.running || run.running}
        groups={scan.groups}
        selectedWallets={scan.selectedWallets}
        onWalletsChange={scan.changeWallets}
        walletsDisabled={scan.running || run.running}
        walletLabelId="transfer-wallet-label"
        actionLabel="Check"
        actionIcon={<Scan />}
        actionDisabled={!scan.canScan || run.running}
        busy={scan.running}
        onAction={check}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-4 xl:flex-row">
        <Inventory
          state={scan.state}
          rows={scan.rows}
          totalRows={scan.totalRows}
          query={scan.query}
          onQueryChange={scan.setQuery}
          selectedKeys={scan.selectedKeys}
          tokenStates={run.tokenStates}
          running={run.running}
          chainError={scan.chainError}
          truncated={scan.truncated}
          onToggleToken={scan.toggleToken}
          onToggleAll={scan.toggleAll}
        />

        <TransferRail
          groups={scan.groups}
          wallets={scan.wallets}
          pickerSelection={run.pickerSelection}
          onPickWallet={run.pickWallet}
          destinationText={run.destinationText}
          onDestinationChange={run.changeDestination}
          destination={run.destination}
          selections={scan.selection}
          selectionGroups={scan.selectionGroups}
          chain={scan.collection?.chain ?? null}
          summary={run.summary}
          error={run.error}
          blockedReason={run.blockedReason}
          running={run.running}
          onTransfer={() => void run.start()}
          onAmountChange={scan.setAmount}
          onRemoveToken={scan.removeToken}
          onRemoveGroup={scan.removeGroup}
        />
      </div>
    </div>
  )
}
