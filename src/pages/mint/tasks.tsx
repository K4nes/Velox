import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useMintTasks } from '@/hooks/run/use-mint-tasks'
import {
  acceptsTokenId,
  resolveCollectionSource,
} from '@/lib/collection-source'
import { readMintTasksHandoff } from '@/lib/navigation/handoff'
import type { MintTasksHandoff } from '@/lib/navigation/handoff'
import { mintTasksStore } from '@/pages/mint/store'
import { MintPanel } from './mint-panel'
import { RunTable } from './run-table'
import { TaskList } from './task-list'

export function MintTasksPage() {
  const mint = useMintTasks(mintTasksStore)
  const { active, view } = mint
  const isMintingThisTask = mint.runningIds.includes(active.id)
  // The field belongs to the provider, so it appears from the URL alone, before a
  // check: a typed token must be enterable without a token page.
  const collection = resolveCollectionSource(active.url)
  const showTokenId = collection !== null && acceptsTokenId(collection.source)

  const location = useLocation()
  const navigate = useNavigate()
  const pendingHandoff = useRef<MintTasksHandoff | null>(null)
  const previousActiveId = useRef<string | null>(null)
  const handoffStage = useRef<'idle' | 'created' | 'applied'>('idle')

  // Eligibility hands over a collection and a wallet pick on navigation state. The
  // task is created here and the state cleared, so a re-render or refresh cannot
  // add a second copy of the same handoff.
  useEffect(() => {
    if (handoffStage.current !== 'idle') return
    const handoff = readMintTasksHandoff(location.state)
    if (handoff === null) return
    pendingHandoff.current = handoff
    previousActiveId.current = mint.activeId
    handoffStage.current = 'created'
    mint.addTask()
    navigate(location.pathname, { replace: true, state: null })
    // addTask is store-backed and stable across renders; the handoff is consumed once.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, location.pathname, navigate])

  // The added task only becomes active on the render after addTask, so the
  // handoff fills it once the store has named it.
  useEffect(() => {
    const handoff = pendingHandoff.current
    if (handoff === null || handoffStage.current !== 'created') return
    if (mint.activeId === null || mint.activeId === previousActiveId.current) return
    handoffStage.current = 'applied'
    pendingHandoff.current = null
    mint.changeUrl(handoff.collectionInput)
    mint.setWallets(handoff.walletIds)
  }, [mint])

  const canRetryFailed =
    !mint.locked &&
    !isMintingThisTask &&
    active.status !== 'running' &&
    !active.probing &&
    mint.hasUrl &&
    active.wallets.length > 0

  async function retryFailed() {
    const result = await mint.check()
    if (result !== null) void mint.startMint(undefined, { prepared: result })
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6 lg:h-[calc(100svh-3rem)] lg:flex-none lg:min-h-0 lg:overflow-hidden">
      <TaskList
        items={mint.items}
        activeId={mint.activeId}
        busyIds={mint.runningIds}
        onSelect={mint.setActiveId}
        onClose={mint.closeTask}
        onAdd={mint.addTask}
      />

      <Card className="shrink-0 gap-3 p-4 lg:flex-row lg:items-end">
          <h2 className="sr-only">Collection</h2>
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="collection-url" className="text-xs font-medium">
              Collection URL or slug (OpenSea / Scatter)
            </label>
            <Input
              id="collection-url"
              placeholder="https://opensea.io/collection/… or https://scatter.art/…"
              disabled={mint.locked || isMintingThisTask}
              value={active.url}
              onChange={(event) => mint.changeUrl(event.target.value)}
            />
          </div>
          <Button
            variant="outline"
            className="shrink-0"
            onClick={() => void mint.check()}
            disabled={
              mint.locked ||
              !mint.hasUrl ||
              active.wallets.length === 0 ||
              active.status === 'running' ||
              isMintingThisTask
            }
          >
            {active.status === 'running' ? (
              <Spinner data-icon="inline-start" />
            ) : null}
            Check
          </Button>
        </Card>

        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
          <RunTable
            runs={view.activeRuns}
            stageUuid={active.stageUuid}
            statusOf={mint.stageStatus}
          />

          <MintPanel
            active={active}
            view={view}
            groups={mint.groups}
            walletsError={mint.walletsError}
            canPickWallets={mint.canPickWallets}
            locked={mint.locked}
            isMinting={isMintingThisTask}
            showTokenId={showTokenId}
            canRetryFailed={canRetryFailed}
            onWallets={mint.setWallets}
            onTokenId={mint.changeTokenId}
            onStage={mint.selectStage}
            onPatch={mint.updateActive}
            onStart={() => void mint.startMint()}
            onStop={mint.stopMint}
            onArm={mint.armStage}
            onDisarm={mint.disarmStage}
            onRetryFailed={() => void retryFailed()}
          />
        </div>
    </div>
  )
}
