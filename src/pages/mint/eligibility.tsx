import { useNavigate } from 'react-router-dom'
import { Bookmark } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CollectionScanBar } from '@/components/collection-scan-bar'
import { EmptyState } from '@/components/empty-state'
import { PanelHeader } from '@/components/panel-header'
import {
  EligibilityResultSummary,
  EligibilityResultTable,
} from './eligibility-result-table'
import { SnapshotCard, SnapshotDetail } from './snapshot-card'
import { useEligibilityCheck } from '@/hooks/scan/use-eligibility-check'
import { mintEligibilityStore } from '@/pages/mint/store'
import { useSnapshotLibrary } from '@/hooks/data/use-snapshot-library'
import { useWalletGroups } from '@/hooks/data/use-wallets'
import { createHandoffState } from '@/lib/navigation/handoff'
import type { EligibilityRow } from '@/lib/opensea/eligibility'

export function MintEligibilityPage() {
  const navigate = useNavigate()
  const library = useSnapshotLibrary()
  const check = useEligibilityCheck(
    mintEligibilityStore,
    library.clearSaveError
  )
  const { groups, error: walletsError } = useWalletGroups()
  const activeSnapshot = library.selectedSnapshot ?? library.snapshots[0] ?? null

  const eligibleWalletIds = (rows: EligibilityRow[]) =>
    rows
      .filter((row) => row.stages.some((stage) => stage.eligible))
      .map((row) => row.walletId)
  const checkEligibleIds = check.checked
    ? eligibleWalletIds(check.checked.rows)
    : []
  const checkTotal = check.checked?.rows.length ?? 0
  const snapshotEligibleIds = activeSnapshot
    ? eligibleWalletIds(activeSnapshot.rows)
    : []

  function sendToMint(collectionInput: string, walletIds: string[]) {
    if (!collectionInput || walletIds.length === 0) return
    navigate('/mint/tasks', {
      state: createHandoffState({
        kind: 'mint-tasks',
        collectionInput,
        walletIds,
      }),
    })
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6">
      <Tabs defaultValue="check" className="flex flex-1 flex-col gap-4">
        <TabsList className="w-[248px]">
          <TabsTrigger value="check" className="flex-1">
            Eligibility
          </TabsTrigger>
          <TabsTrigger value="snapshot" className="flex-1">
            Snapshots
          </TabsTrigger>
        </TabsList>

        <TabsContent value="check" className="flex flex-1 flex-col gap-4">
          <CollectionScanBar
            inputId="eligibility-collection-url"
            label="Collection URL or slug (OpenSea / Scatter)"
            placeholder="https://opensea.io/collection/… or https://scatter.art/…"
            url={check.url}
            onUrlChange={check.changeUrl}
            urlDisabled={check.running}
            groups={groups}
            selectedWallets={check.selectedWallets}
            onWalletsChange={check.changeWallets}
            walletsDisabled={check.running}
            walletLabelId="eligibility-wallet-label"
            walletError={walletsError}
            actionLabel="Check"
            actionDisabled={
              check.running ||
              check.selectedWallets.length === 0 ||
              !check.url.trim()
            }
            busy={check.running}
            onAction={() => void check.check()}
          />
          <Card className="flex flex-1 flex-col gap-0 overflow-hidden py-0">
            <PanelHeader
              title={
                check.checked ? (
                  <EligibilityResultSummary
                    name={check.checked.drop.name}
                    imageUrl={check.checked.imageUrl}
                    marketplace={check.checked.marketplace}
                    chain={check.checked.chainName}
                  />
                ) : (
                  'Results'
                )
              }
              badge={
                check.checked ? (
                  <Badge variant="secondary" className="shrink-0">
                    {checkEligibleIds.length} of {checkTotal}
                  </Badge>
                ) : undefined
              }
              actions={
                <>
                  {library.saveError ? (
                    <span className="text-destructive text-xs">
                      {library.saveError}
                    </span>
                  ) : null}
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (check.checked) void library.save(check.checked)
                    }}
                    disabled={!check.checked || library.saving}
                  >
                    {library.saving ? 'Saving…' : 'Save snapshot'}
                  </Button>
                  <Button
                    variant="default"
                    disabled={checkEligibleIds.length === 0}
                    onClick={() =>
                      sendToMint(check.url.trim(), checkEligibleIds)
                    }
                  >
                    Send {checkEligibleIds.length} to Mint
                  </Button>
                </>
              }
            />
            <EligibilityResultTable
              state={check.tableState}
              stageColumns={check.checked?.stageColumns ?? []}
            />
          </Card>
        </TabsContent>

        <TabsContent value="snapshot" className="flex flex-1 flex-col gap-4">
          {library.loading ? (
            <p className="text-muted-foreground text-xs">Loading snapshots…</p>
          ) : library.snapshotsError ? (
            <p className="text-destructive text-xs">{library.snapshotsError}</p>
          ) : (
            <>
              {library.deleteError ? (
                <p role="alert" className="text-destructive text-xs">
                  {library.deleteError}
                </p>
              ) : null}
              {library.snapshots.length === 0 ? (
                <EmptyState
                  icon={Bookmark}
                  title="No snapshots yet"
                  description="Run a check, then save it from the Eligibility tab."
                />
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
                  <div className="grid min-w-0 flex-1 content-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {library.snapshots.map((snapshot) => (
                      <SnapshotCard
                        key={snapshot.id}
                        snapshot={snapshot}
                        selected={activeSnapshot?.id === snapshot.id}
                        onSelect={library.setSelectedSnapshotId}
                      />
                    ))}
                  </div>
                  {activeSnapshot ? (
                    <SnapshotDetail
                      snapshot={activeSnapshot}
                      onRefresh={() => void library.refresh(activeSnapshot)}
                      onSend={() =>
                        sendToMint(activeSnapshot.slug, snapshotEligibleIds)
                      }
                      onDelete={() => void library.remove(activeSnapshot.id)}
                      refreshing={library.refreshingId === activeSnapshot.id}
                      busy={
                        library.refreshingId !== null ||
                        library.deletingId !== null
                      }
                      deleting={library.deletingId === activeSnapshot.id}
                      refreshError={
                        library.refreshError?.id === activeSnapshot.id
                          ? library.refreshError.message
                          : null
                      }
                    />
                  ) : null}
                </div>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
