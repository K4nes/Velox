import { TxHashLink } from '@/components/tx-hash-link'
import { Card } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { RUN_LABEL, RUN_TONE, reasonFor } from '@/lib/mint/mint-task'
import type { RunStatus, WalletRun } from '@/lib/mint/mint-task'
import { cn } from '@/lib/utils'
import { ExecutionLogPopover } from './run-log'

type RunTableProps = {
  runs: WalletRun[]
  stageUuid: string
  statusOf: (run: WalletRun) => RunStatus
}

const RUN_COLUMNS = ['Wallet profile', 'Quantity', 'Execution status', 'Tx hash']

export function RunTable({ runs, stageUuid, statusOf }: RunTableProps) {
  return (
    <Card className="min-h-0 gap-0 overflow-hidden py-0">
      <div className="min-h-0 flex-1 [&>[data-slot=table-container]]:h-full">
        <Table>
          <TableHeader className="[&_tr]:bg-muted [&_tr]:hover:bg-muted">
            <TableRow>
              <TableHead>Wallet profile</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead>Execution status</TableHead>
              <TableHead>Tx hash</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={RUN_COLUMNS.length}
                  className="text-muted-foreground h-24 text-center"
                >
                  No data yet
                </TableCell>
              </TableRow>
            ) : (
              runs.map((run) => {
                const rowStatus = statusOf(run)
                const error = reasonFor(run, stageUuid) ?? undefined
                return (
                  <TableRow key={run.walletId} className="hover:bg-transparent">
                    <TableCell className="px-4 py-2.5">
                      <div className="flex min-w-0 flex-col">
                        <span className="text-[13px] font-medium">
                          {run.label}
                        </span>
                        <span
                          className="text-muted-foreground max-w-[220px] truncate font-mono text-[11px]"
                          title={run.address}
                        >
                          {run.address}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 text-right text-xs tabular-nums">
                      {run.caps[stageUuid] === null
                        ? 'No cap'
                        : (run.caps[stageUuid] ?? 0)}
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            'inline-flex h-6 items-center rounded-md border border-border px-2 text-[11px] font-medium',
                            RUN_TONE[rowStatus]
                          )}
                        >
                          {RUN_LABEL[rowStatus]}
                        </span>
                        {error ? (
                          <ExecutionLogPopover
                            label={run.label}
                            address={run.address}
                            error={error}
                          />
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="px-4">
                      {run.txHash && run.mintedStages.at(-1) === stageUuid ? (
                        <TxHashLink chain={run.chain} txHash={run.txHash} />
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
    </Card>
  )
}
