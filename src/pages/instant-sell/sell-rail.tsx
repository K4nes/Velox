import { Gavel, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { EmptyState } from '@/components/empty-state'
import { HoldConfirmButton } from '@/components/motion/hold-confirm-button'
import { PanelHeader } from '@/components/panel-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import type { OffersState } from '@/hooks/data/use-collection-offers'
import { formatAmount, formatExpiry } from '@/lib/core/format'
import type {
  OfferLadder,
  SalesPlan,
} from '@/lib/offers/instant-sell'
import type { SellRunSummary } from '@/lib/offers/sell-run'
import { cn } from '@/lib/utils'

function formatAge(sec: number, now: number): string {
  const diff = Math.max(0, now - sec)
  if (diff < 60) return 'just now'
  if (diff >= 3_600) return `${Math.floor(diff / 3_600)}h ago`
  return `${Math.floor(diff / 60)}m ago`
}

function useNowSec(anchorSec: number | null): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => {
    if (anchorSec === null) return
    const ageMs = Math.max(0, Date.now() - anchorSec * 1000)
    const delay = 60_000 - (ageMs % 60_000)
    const timer = window.setTimeout(
      () => setNow(Math.floor(Date.now() / 1000)),
      delay
    )
    return () => window.clearTimeout(timer)
  }, [anchorSec, now])

  return now
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
        {label}
      </dt>
      <dd className="text-[13px] font-medium tabular-nums">{value}</dd>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
        {label}
      </dt>
      <dd className="text-[13px] font-medium tabular-nums">{value}</dd>
    </div>
  )
}

export function SellRail({
  offers,
  ladders,
  ladder,
  currency,
  onCurrencyChange,
  onRefresh,
  plan,
  selectedCount,
  summary,
  error,
  blockedReason,
  running,
  onAccept,
  hoveredOfferKey,
  onHoverOffer,
  bookChanged,
}: {
  offers: OffersState
  ladders: readonly OfferLadder[]
  ladder: OfferLadder | null
  currency: string | null
  onCurrencyChange: (address: string) => void
  onRefresh: () => void
  plan: SalesPlan
  selectedCount: number
  summary: SellRunSummary | null
  error: string | null
  blockedReason: string | null
  running: boolean
  onAccept: () => void
  hoveredOfferKey: string | null
  onHoverOffer: (offerKey: string | null) => void
  bookChanged: boolean
}) {
  const fetchedAtSec =
    offers.status === 'idle' ? null : (offers.book?.fetchedAtSec ?? null)
  const now = useNowSec(fetchedAtSec)
  const symbol = plan.currency?.symbol ?? 'ETH'
  const decimals = plan.currency?.decimals ?? 18
  const runSymbol = summary?.symbol ?? symbol
  const runDecimals = summary?.decimals ?? decimals
  const covered = plan.targets.length
  const activeAddress = ladder?.currency.address ?? currency
  const average = covered > 0 ? plan.totals.netWei / BigInt(covered) : 0n

  return (
    <div className="flex min-h-0 w-full shrink-0 flex-col gap-4 lg:w-[300px]">
      <Card className="shrink-0 gap-3 p-4">
        <h2 className="text-[13px] font-semibold">Net proceeds</h2>

        <div className="flex items-end gap-1.5">
          <span className="text-[28px] leading-none font-semibold tabular-nums">
            {formatAmount(plan.totals.netWei, decimals)}
          </span>
          <span className="text-muted-foreground text-xs font-medium">
            {symbol}
          </span>
        </div>

        <Separator />

        <dl className="flex flex-col gap-2">
          <SummaryRow
            label="Gross proceeds"
            value={`${formatAmount(plan.totals.grossWei, decimals)} ${symbol}`}
          />
          <SummaryRow
            label="Fees"
            value={
              plan.totals.feeWei > 0n
                ? `-${formatAmount(plan.totals.feeWei, decimals)} ${symbol}`
                : `0 ${symbol}`
            }
          />
        </dl>

        <Separator />

        <dl className="flex flex-col gap-2">
          <SummaryRow
            label="Net proceeds"
            value={`${formatAmount(plan.totals.netWei, decimals)} ${symbol}`}
          />
        </dl>

        <Separator />

        <dl className="grid grid-cols-3 gap-3">
          <Stat label="Selected" value={String(selectedCount)} />
          <Stat label="Covered" value={String(covered)} />
          <Stat label="Avg bid" value={formatAmount(average, decimals)} />
        </dl>
      </Card>

      <Card className="flex max-h-[60svh] min-h-0 flex-1 flex-col gap-0 overflow-hidden py-0 lg:max-h-none">
        <PanelHeader
          title="Active OpenSea Offers"
          actions={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Reload offers"
              onClick={onRefresh}
              disabled={running}
            >
              <RefreshCw
                className={
                  offers.status === 'loading' ? 'animate-spin' : undefined
                }
              />
            </Button>
          }
        />

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4">
          {bookChanged ? (
            <div className="flex items-center justify-between gap-2 rounded-[10px] border px-3 py-2">
              <span className="text-xs font-medium">Offer book changed</span>
              <Button
                variant="outline"
                size="sm"
                onClick={onRefresh}
                disabled={running}
              >
                Refresh offers
              </Button>
            </div>
          ) : null}

          {offers.status !== 'idle' && offers.book ? (
            <p className="text-muted-foreground text-[11px]">
              Last update {formatAge(offers.book.fetchedAtSec, now)}
              {offers.book.truncated ? ' · first 1,000 bids' : ''}
            </p>
          ) : null}

          {ladders.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              {ladders.map((entry) => {
                const top = entry.offers[0]
                const active = entry.currency.address === activeAddress
                return (
                  <Button
                    key={entry.currency.address}
                    type="button"
                    variant={active ? 'secondary' : 'outline'}
                    aria-pressed={active}
                    className="h-auto flex-col items-start gap-0 px-2 py-1.5"
                    disabled={running}
                    onClick={() => onCurrencyChange(entry.currency.address)}
                  >
                    <span className="text-xs font-medium">
                      {entry.currency.symbol}
                    </span>
                    <span className="text-muted-foreground text-[11px] tabular-nums">
                      {formatAmount(top.netWei, entry.currency.decimals)}
                    </span>
                  </Button>
                )
              })}
            </div>
          ) : null}

          {offers.status === 'failed' ? (
            <div className="flex flex-col gap-2">
              <p role="alert" className="text-destructive text-xs">
                {offers.message}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={onRefresh}
                disabled={running}
              >
                Retry
              </Button>
            </div>
          ) : null}

          {offers.status === 'loading' && offers.book === null ? (
            <div className="flex items-center gap-2 p-2">
              <Spinner className="text-muted-foreground size-3.5" />
              <span className="text-muted-foreground text-xs">
                Loading offers…
              </span>
            </div>
          ) : ladder ? (
            <div
              className={cn(
                'flex flex-col gap-1.5',
                offers.status === 'loading' && 'opacity-60'
              )}
            >
              {ladder.offers.map((offer) => {
                const expiry = formatExpiry(offer.expiresAtSec, now)
                const active = hoveredOfferKey === offer.id
                return (
                  <div
                    key={offer.id}
                    tabIndex={0}
                    onPointerEnter={() => onHoverOffer(offer.id)}
                    onPointerLeave={() => onHoverOffer(null)}
                    onFocus={() => onHoverOffer(offer.id)}
                    onBlur={() => onHoverOffer(null)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-[10px] border border-l-2 p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-accent border-l-foreground'
                        : 'border-l-transparent'
                    )}
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-[13px] font-medium tabular-nums">
                        {formatAmount(offer.netWei, ladder.currency.decimals)}{' '}
                        {ladder.currency.symbol}
                      </span>
                      <span className="text-muted-foreground text-[11px]">
                        {expiry === 'expired'
                          ? 'Expired offer'
                          : `expires ${expiry}`}
                      </span>
                    </div>
                    <Badge variant="secondary">×{offer.remaining}</Badge>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="m-auto">
              <EmptyState
                icon={Gavel}
                title={
                  offers.status === 'idle'
                    ? 'Scan a collection to load offers'
                    : 'No active collection offers'
                }
                description={
                  offers.status === 'idle'
                    ? 'Pick a collection and scan the wallets that hold it.'
                    : 'No collection offers found for this collection.'
                }
              />
            </div>
          )}
        </div>

        <div className="mt-auto shrink-0 border-t p-4">
          {error ? (
            <p role="alert" className="text-destructive mb-2 text-xs">
              {error}
            </p>
          ) : null}

          {summary && summary.total > 0 ? (
            <p className="text-muted-foreground mb-2 text-xs">
              {summary.sold} of {summary.total} sold
              {' · '}
              {formatAmount(summary.netWei, runDecimals)} {runSymbol}
              {summary.failed > 0 ? ` · ${summary.failed} failed` : ''}
            </p>
          ) : null}

          {plan.uncovered.size > 0 && ladder !== null ? (
            <p className="text-muted-foreground mb-2 text-xs">
              {plan.uncovered.size} selected{' '}
              {plan.uncovered.size === 1 ? 'token has' : 'tokens have'} no bid
              in {symbol}
            </p>
          ) : null}

          <HoldConfirmButton
            durationMs={1200}
            label={
              running
                ? 'Accepting offers…'
                : covered === 0
                  ? 'Hold to accept offers'
                  : `Hold to accept ${covered} offer${covered === 1 ? '' : 's'}`
            }
            icon={
              running ? (
                <Spinner data-icon="inline-start" />
              ) : undefined
            }
            disabled={running || blockedReason !== null}
            onConfirm={onAccept}
          />
        </div>
      </Card>
    </div>
  )
}
