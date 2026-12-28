import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type {
  EligibilityTableState,
  StageColumn,
} from '@/lib/opensea/eligibility'
import type { Marketplace } from '@/lib/collection-source'

export function EligibilityStatusBadge({ eligible }: { eligible: boolean }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        eligible
          ? 'bg-success/10 text-success'
          : 'bg-muted text-muted-foreground'
      )}
    >
      {eligible ? 'Eligible' : 'Not eligible'}
    </Badge>
  )
}

export function EligibilityResultSummary({
  name,
  imageUrl,
  marketplace,
  chain,
}: {
  name: string
  imageUrl: string
  marketplace: Marketplace
  chain: string
}) {
  if (!name || !chain) {
    return null
  }

  return (
    <>
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          className="size-6 shrink-0 rounded-sm object-cover"
          onError={(event) => {
            event.currentTarget.style.display = 'none'
          }}
        />
      ) : null}
      <span className="truncate text-[13px] font-semibold">{name}</span>
      <Badge variant="secondary">{marketplace}</Badge>
      <span className="text-muted-foreground truncate text-xs">{chain}</span>
    </>
  )
}

export function EligibilityResultTable({
  state,
  stageColumns,
}: {
  state: EligibilityTableState
  stageColumns: StageColumn[]
}) {
  const columnCount = 3 + Math.max(stageColumns.length, 1)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Table>
        <TableHeader className="[&_tr]:bg-muted [&_tr]:hover:bg-muted">
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Wallet Profile</TableHead>
            <TableHead>Address</TableHead>
            {stageColumns.length > 0 ? (
              stageColumns.map((column) => (
                <TableHead key={column.uuid} className="text-center whitespace-normal">
                  {column.label}
                </TableHead>
              ))
            ) : (
              <TableHead>Mint Stage</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {state.status === 'error' ? (
            <TableRow className="hover:bg-transparent">
              <TableCell
                colSpan={columnCount}
                className="text-destructive h-24 text-center"
              >
                {state.message}
              </TableCell>
            </TableRow>
          ) : state.status === 'empty' ? (
            <TableRow className="hover:bg-transparent">
              <TableCell
                colSpan={columnCount}
                className="text-muted-foreground h-24 text-center"
              >
                {state.message}
              </TableCell>
            </TableRow>
          ) : (
            state.rows.map((row, index) => (
              <TableRow key={row.walletId} className="hover:bg-transparent">
                <TableCell className="px-3 text-xs tabular-nums">
                  {index + 1}
                </TableCell>
                <TableCell className="px-3 text-[13px] font-medium">
                  {row.label}
                </TableCell>
                <TableCell className="text-muted-foreground px-3 text-xs">
                  {row.address}
                </TableCell>
                {row.error ? (
                  <TableCell
                    colSpan={Math.max(stageColumns.length, 1)}
                    className="px-3 text-xs"
                  >
                    <span className="text-destructive">{row.error}</span>
                  </TableCell>
                ) : stageColumns.length > 0 ? (
                  stageColumns.map((column) => {
                    const stage = row.stages.find(
                      (entry) => entry.stageUuid === column.uuid
                    )
                    return (
                      <TableCell
                        key={column.uuid}
                        className="px-3 text-center text-xs"
                      >
                        {stage ? (
                          <EligibilityStatusBadge eligible={stage.eligible} />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )
                  })
                ) : (
                  <TableCell className="text-muted-foreground px-3 text-xs">
                    —
                  </TableCell>
                )}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
