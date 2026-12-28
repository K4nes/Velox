import { useState } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { EligibilityStatusBadge } from './eligibility-result-table'
import {
  formatSnapshotDate,
  summarizeSnapshot,
} from '@/lib/mint/snapshots'
import type { EligibilitySnapshot } from '@/lib/mint/snapshots'

type SnapshotCardProps = {
  snapshot: EligibilitySnapshot
  selected: boolean
  onSelect: (id: string) => void
}

export function SnapshotCard({
  snapshot,
  selected,
  onSelect,
}: SnapshotCardProps) {
  const name = snapshot.drop.name || snapshot.slug
  const summary = summarizeSnapshot(snapshot)

  return (
    <button
      type="button"
      data-snapshot-id={snapshot.id}
      aria-pressed={selected}
      onClick={() => onSelect(snapshot.id)}
      className={cn(
        'flex w-full flex-col gap-3 rounded-xl bg-card p-4 text-left text-card-foreground ring-1 ring-foreground/10 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'ring-2 ring-ring'
      )}
    >
      <span className="flex items-center gap-2">
        {snapshot.imageUrl ? (
          <img
            src={snapshot.imageUrl}
            alt=""
            className="size-6 shrink-0 rounded-sm object-cover"
            onError={(event) => {
              event.currentTarget.style.display = 'none'
            }}
          />
        ) : null}
        <span className="truncate text-[13px] font-semibold">{name}</span>
        <Badge variant="secondary" className="ml-auto">
          {snapshot.marketplace}
        </Badge>
      </span>
      <span className="flex flex-col gap-1 text-xs text-muted-foreground">
        <span className="flex justify-between gap-2">
          <span>Chain</span>
          <span className="text-foreground">{snapshot.chainName}</span>
        </span>
        <span className="flex justify-between gap-2">
          <span>Saved</span>
          <span className="text-foreground">
            {formatSnapshotDate(snapshot.createdAt)}
          </span>
        </span>
        <span className="flex justify-between gap-2">
          <span>Wallets</span>
          <span className="text-foreground">{summary.wallets}</span>
        </span>
        <span className="flex justify-between gap-2">
          <span>Eligible</span>
          <span className="text-foreground">{summary.eligible}</span>
        </span>
      </span>
    </button>
  )
}

type SnapshotDetailProps = {
  snapshot: EligibilitySnapshot
  onRefresh: () => void
  onSend: () => void
  onDelete: () => void
  refreshing: boolean
  busy: boolean
  deleting: boolean
  refreshError: string | null
}

export function SnapshotDetail({
  snapshot,
  onRefresh,
  onSend,
  onDelete,
  refreshing,
  busy,
  deleting,
  refreshError,
}: SnapshotDetailProps) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const name = snapshot.drop.name || snapshot.slug
  const eligibleCount = snapshot.rows.filter((row) =>
    row.stages.some((stage) => stage.eligible)
  ).length

  return (
    <div className="flex w-full shrink-0 flex-col lg:w-[300px]">
      <Card className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden py-0">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          {snapshot.imageUrl ? (
            <img
              src={snapshot.imageUrl}
              alt=""
              className="size-6 shrink-0 rounded-sm object-cover"
              onError={(event) => {
                event.currentTarget.style.display = 'none'
              }}
            />
          ) : null}
          <h2 className="truncate text-[13px] font-semibold">{name}</h2>
          <Badge variant="secondary" className="ml-auto">
            {snapshot.marketplace}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2.5 text-xs">
          <span className="text-muted-foreground">{snapshot.chainName}</span>
          <span className="text-muted-foreground">
            {formatSnapshotDate(snapshot.createdAt)}
          </span>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 text-[11px]">
          <h3 className="text-muted-foreground font-medium tracking-wide uppercase">
            Wallets
          </h3>
          <span className="text-muted-foreground">
            {eligibleCount} of {snapshot.rows.length} eligible
          </span>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
          {snapshot.rows.map((row) => {
            const eligible = row.stages.some((stage) => stage.eligible)
            const stages = snapshot.stageColumns
              .map((column) => {
                const stage = row.stages.find(
                  (entry) => entry.stageUuid === column.uuid
                )
                return `${column.label}: ${stage?.eligible ? 'Eligible' : 'Not eligible'}`
              })
              .join(' · ')
            return (
              <li
                key={row.walletId}
                className="flex items-start justify-between gap-2 py-2"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-xs font-medium">
                    {row.label}
                  </span>
                  <span className="text-muted-foreground truncate text-[11px]">
                    {row.address}
                  </span>
                  {row.error ? (
                    <span className="text-destructive text-[11px] break-words">
                      {row.error}
                    </span>
                  ) : stages ? (
                    <span className="text-muted-foreground text-[11px]">
                      {stages}
                    </span>
                  ) : null}
                </div>
                <EligibilityStatusBadge eligible={eligible} />
              </li>
            )
          })}
        </ul>
        <div className="mt-auto flex shrink-0 flex-col gap-2 border-t p-4">
          {refreshError ? (
            <p role="alert" className="text-destructive text-xs">
              {refreshError}
            </p>
          ) : null}
          <Button
            className="h-10 w-full"
            disabled={eligibleCount === 0}
            onClick={onSend}
          >
            Send {eligibleCount} to Mint
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              className="flex-1"
              aria-busy={refreshing}
              disabled={busy}
              onClick={onRefresh}
            >
              <RefreshCw
                className={refreshing ? 'animate-spin' : undefined}
              />
              Refresh
            </Button>
            <Button
              variant="ghost"
              aria-busy={deleting}
              disabled={busy}
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 />
              Delete snapshot
            </Button>
          </div>
        </div>
      </Card>
      <ConfirmDialog
        open={confirmOpen}
        title="Delete snapshot"
        description={`Delete the saved snapshot for ${name}? This cannot be undone.`}
        confirmLabel="Delete snapshot"
        busy={deleting}
        onConfirm={() => {
          setConfirmOpen(false)
          onDelete()
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}
