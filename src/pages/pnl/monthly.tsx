import { useMemo } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Area } from '@/components/dither-kit/area'
import { AreaChart } from '@/components/dither-kit/area-chart'
import { Tooltip } from '@/components/dither-kit/tooltip'
import { XAxis } from '@/components/dither-kit/x-axis'
import { YAxis } from '@/components/dither-kit/y-axis'
import { IntentActions } from '@/components/motion/intent-surface'
import { PanelHeader } from '@/components/panel-header'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { usePageStore } from '@/hooks/use-page-store'
import { usePnlRecords } from '@/hooks/data/use-pnl-records'
import { pnlMonthlyStore } from '@/pages/pnl/store'
import { toMessage } from '@/lib/core/message'
import { put } from '@/lib/db/db'
import {
  dailyDeltas,
  dailyNetSeries,
  dayKey,
  formatNetPnl,
  isComplete,
  monthNet,
  netWei,
  recordUsd,
  recordsInMonth,
  type PnlRecord,
} from '@/lib/pnl/pnl-records'
import { formatEth } from '@/lib/pnl/pnl-trades'
import { cn } from '@/lib/utils'

const sortOptions = ['Newest First', 'Oldest First']

const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
})

const recordDateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export function PnlMonthlyPage() {
  const { records, loading, error, remove, reload } = usePnlRecords()
  const { month, selectedDay, query, sort } = usePageStore(pnlMonthlyStore)
  const setMonth = (next: Date) => pnlMonthlyStore.set({ month: next })
  const setSelectedDay = (next: Date | undefined) =>
    pnlMonthlyStore.set({ selectedDay: next })
  const setQuery = (next: string) => pnlMonthlyStore.set({ query: next })
  const setSort = (next: string) => pnlMonthlyStore.set({ sort: next })

  const monthRecords = recordsInMonth(records, month)
  const totals = monthNet(records, month)
  const { days, partial } = dailyNetSeries(records, month)
  const day = selectedDay ? dayKey(selectedDay) : null
  const dayLabel = selectedDay ? dayFormat.format(selectedDay) : null
  const search = query.trim().toLowerCase()

  const dayRows =
    day === null ? monthRecords : monthRecords.filter((record) => record.day === day)
  const dayNet = useMemo(() => {
    if (day === null) return null
    return dailyDeltas(records)
      .filter((delta) => delta.day === day)
      .reduce((sum, delta) => sum + delta.wei, 0n)
  }, [records, day])
  // A day holding only a partial read drops out of the delta series, so it has
  // no measured change; printing 0.0000 would claim one.
  const dayComplete = dayRows.some(isComplete)
  const dayPartial = dayRows.some((record) => !isComplete(record))
  const rows = dayRows
    .filter((record) => matchesQuery(record, search))
    .sort((a, b) =>
      sort === sortOptions[0]
        ? b.createdAt - a.createdAt
        : a.createdAt - b.createdAt
    )

  const selectMonth = (next: Date) => {
    setMonth(new Date(next.getFullYear(), next.getMonth(), 1))
    setSelectedDay(undefined)
  }

  const shiftMonth = (offset: number) => {
    selectMonth(new Date(month.getFullYear(), month.getMonth() + offset, 1))
  }

  function deleteRecord(record: PnlRecord) {
    remove(record.id)
    toast.success(`Deleted ${record.name} record`, {
      action: {
        label: 'Undo',
        onClick: () => {
          put('pnl-records', record)
            .then(reload)
            .catch((failure: unknown) => {
              toast.error(toMessage(failure))
            })
        },
      },
    })
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-6">
      {totals.incomparable ? (
        <p className="text-xs text-muted-foreground">
          Wallet selection changed between checks; this month mixes baselines.
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="flex min-h-[336px] flex-col gap-0 py-0">
          <PanelHeader
            title="Net PnL"
            subtitle="Cumulative · ETH"
            actions={
              <div className="flex flex-col items-end">
                <span className="text-[11px] font-medium text-muted-foreground tracking-[0.6px] uppercase">
                  Month net
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="text-xs font-medium">
                    {totals.partial ? '—' : `${formatEth(totals.wei)} ETH`}
                  </span>
                  {totals.partial ? (
                    <span className="text-[11px] text-muted-foreground">
                      partial read
                    </span>
                  ) : totals.usd === '—' ? null : (
                    <span className="text-[11px] text-muted-foreground">
                      {totals.usd}
                    </span>
                  )}
                </span>
              </div>
            }
          />
          {monthRecords.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-[13px] text-muted-foreground">
              No PnL records yet.
            </div>
          ) : partial && !monthRecords.some(isComplete) ? (
            <div className="flex flex-1 items-center justify-center text-[13px] text-muted-foreground">
              No complete checks this month.
            </div>
          ) : (
            <div className="min-h-0 flex-1">
              <AreaChart
                data={days}
                config={{
                  net: {
                    label: 'Net PnL',
                    color: totals.wei < 0n ? 'red' : 'cyan',
                  },
                }}
                bloom="aura"
                className="h-full w-full"
              >
                <XAxis dataKey="day" tickFormatter={String} />
                <YAxis tickFormatter={(value: number) => value.toFixed(2)} />
                <Tooltip
                  labelKey="day"
                  valueFormatter={(value: number) =>
                    `${value.toFixed(4)} ETH`
                  }
                />
                <Area dataKey="net" variant="gradient" />
              </AreaChart>
            </div>
          )}
        </Card>

        <Card className="flex min-h-[336px] flex-col gap-0 py-0">
          <PanelHeader
            title={
              <span aria-live="polite">
                {month.toLocaleDateString('en-US', {
                  month: 'long',
                  year: 'numeric',
                })}
              </span>
            }
            actions={
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            }
          />
          <div className="flex min-h-0 flex-1 items-center justify-center p-2.5">
            <div className="w-full max-w-[280px] rounded-lg bg-muted/40 p-2 ring-1 ring-foreground/10">
              <Calendar
                mode="single"
                month={month}
                onMonthChange={selectMonth}
                selected={selectedDay}
                onSelect={(date: Date | undefined) => {
                  setSelectedDay(date)
                  if (
                    date &&
                    (date.getFullYear() !== month.getFullYear() ||
                      date.getMonth() !== month.getMonth())
                  ) {
                    setMonth(new Date(date.getFullYear(), date.getMonth(), 1))
                  }
                }}
                hideNavigation
                className="w-full bg-transparent p-0"
                classNames={{
                  month_caption: 'hidden',
                  week: 'mt-0 flex w-full',
                  weekday:
                    'flex h-8 flex-1 items-center justify-center text-[11px] font-medium text-muted-foreground select-none',
                  day: 'group/day relative flex h-[38px] w-full items-center justify-center p-0 select-none [&[data-today=true]>button]:bg-muted',
                  today: 'bg-transparent',
                  day_button:
                    'size-[30px] rounded-md border-0 text-xs group-data-[focused=true]/day:ring-transparent focus-visible:ring-foreground/70! data-[selected-single=true]:border data-[selected-single=true]:border-border data-[selected-single=true]:bg-secondary! data-[selected-single=true]:font-semibold data-[selected-single=true]:text-foreground',
                }}
              />
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-between gap-3 border-t px-4 py-3">
            <div className="flex min-w-0 flex-col">
              <span className="text-[11px] font-medium tracking-[0.6px] text-muted-foreground uppercase">
                Selected day
              </span>
              <span className="truncate text-[13px] font-medium">
                {dayLabel ?? 'No day selected'}
              </span>
            </div>
            {dayLabel === null ? (
              <span className="text-[11px] text-muted-foreground">
                Pick a day to filter the table
              </span>
            ) : dayRows.length === 0 ? (
              <span className="text-[11px] text-muted-foreground">
                No checks on this day
              </span>
            ) : (
              <div className="flex shrink-0 flex-col items-end">
                <span
                  className={cn(
                    'text-xs font-medium tabular-nums',
                    dayComplete &&
                      dayNet !== null &&
                      dayNet > 0n &&
                      'text-pnl-positive-surface',
                    dayComplete &&
                      dayNet !== null &&
                      dayNet < 0n &&
                      'text-pnl-negative-surface',
                  )}
                >
                  {dayComplete && dayNet !== null
                    ? `${dayNet > 0n ? '+' : ''}${formatEth(dayNet)} ETH`
                    : '—'}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {dayRows.length} {dayRows.length === 1 ? 'check' : 'checks'}
                  {dayPartial ? ' · partial read' : ''}
                </span>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card className="flex flex-1 flex-col gap-0 overflow-hidden py-0">
        <PanelHeader
          title="Monthly records"
          badge={
            dayLabel ? (
              <button
                type="button"
                onClick={() => setSelectedDay(undefined)}
                aria-label={`Clear ${dayLabel} filter`}
                className="text-foreground hover:bg-muted inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border bg-muted/60 px-3 text-xs font-medium transition-colors"
              >
                {dayLabel}
                <X className="size-3.5" />
              </button>
            ) : undefined
          }
          actions={
            <div className="flex shrink-0 items-center gap-2">
              <div className="relative w-60 shrink-0">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search collection..."
                  aria-label="Search collection"
                  className="pl-8"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <Select value={sort} onValueChange={setSort}>
                <SelectTrigger className="w-[158px]" aria-label="Sort collections">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" sideOffset={4}>
                  {sortOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
        />

        {error ? (
          <p className="px-4 pb-2 text-xs text-muted-foreground">{error}</p>
        ) : null}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Collection</TableHead>
              <TableHead className="w-[146px]">Net PnL (ETH)</TableHead>
              <TableHead className="w-[136px]">USD Value</TableHead>
              <TableHead className="w-[109px]">Date</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={5}
                  className="h-10 text-center text-[13px] text-muted-foreground"
                >
                  {emptyMessage(loading, day !== null && dayRows.length === 0, search !== '')}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((record) => (
                <TableRow
                  key={record.id}
                  className="velox-intent-surface hover:bg-transparent"
                >
                  <TableCell className="px-3">
                    <div className="flex items-center gap-2.5">
                      {record.imageUrl ? (
                        <img
                          src={record.imageUrl}
                          alt=""
                          className="size-8 rounded-lg border object-cover"
                        />
                      ) : (
                        <div className="flex size-8 items-center justify-center rounded-lg border bg-muted">
                          <ImageIcon className="size-3.5 text-muted-foreground" />
                        </div>
                      )}
                      <div className="flex flex-col">
                        <span className="text-[13px] font-medium">
                          {record.name}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {isComplete(record) ? record.chain : `${record.chain} · partial read`}
                        </span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell
                    className={cn(
                      'px-3 text-[13px] font-medium',
                      netWei(record) > 0n && 'text-pnl-positive-surface',
                      netWei(record) < 0n && 'text-pnl-negative-surface',
                    )}
                  >
                    {formatNetPnl(record)}
                  </TableCell>
                  <TableCell className="px-3 text-[13px]">
                    {recordUsd(record)}
                  </TableCell>
                  <TableCell className="px-3 text-[13px] text-muted-foreground">
                    {recordDateFormat.format(record.createdAt)}
                  </TableCell>
                  <TableCell className="w-10 px-3">
                    <IntentActions className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete ${record.name} record`}
                        onClick={(event) => {
                          if (event.detail > 1) {
                            return
                          }
                          deleteRecord(record)
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </IntentActions>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}

function matchesQuery(record: PnlRecord, query: string): boolean {
  if (query.length === 0) return true
  const fields = [record.name, record.slug, record.chain]
  return fields.some((field) => field.toLowerCase().includes(query))
}

function emptyMessage(loading: boolean, filtered: boolean, searched: boolean): string {
  if (loading) return 'Loading records…'
  if (filtered) return 'No PnL records on this day.'
  return searched ? 'No collections match your search.' : 'No PnL records yet.'
}
