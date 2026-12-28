import { Tags } from 'lucide-react'

import { BodyMessage } from '@/components/body-message'
import { PanelHeader } from '@/components/panel-header'
import { RunStatusCell } from '@/components/run-status-cell'
import { SummaryRow } from '@/components/summary-row'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { ActiveListingsState, CancelListing } from '@/hooks/run/use-cancel-run'
import type { ListingCurrency } from '@/lib/opensea/index'
import { formatAmount, formatExpiry, shortAddress } from '@/lib/core/format'
import {
  CANCEL_STEP_LABEL,
  CANCEL_STEP_TONE,
} from '@/lib/listings/cancel-run'
import type {
  CancelRunSummary,
  CancelStepState,
} from '@/lib/listings/cancel-run'
import { OrderHashNote } from '@/pages/bulk-sell/order-hash-note'

// An order hash is not a transaction hash, so the asset page is the only page this
// app can send the operator to. The chain slug is the API's own, which is the slug
// OpenSea's own URLs use.
function assetUrl(listing: CancelListing): string {
  return `https://opensea.io/assets/${listing.chain}/${listing.contract}/${listing.tokenId}`
}

// A listing priced in another currency keeps its amount out of the total: this
// app never fetched that token's decimals, and a number at the wrong scale reads
// as a smaller price than the operator listed at.
function isPriced(listing: CancelListing, currency: ListingCurrency): boolean {
  return (
    listing.priceWei !== null &&
    listing.currency !== null &&
    listing.currency === currency.address.toLowerCase()
  )
}

function priceLabel(
  listing: CancelListing,
  currency: ListingCurrency
): string {
  if (!isPriced(listing, currency)) return '—'
  return `${formatAmount(listing.priceWei ?? 0n, currency.decimals)} ${currency.symbol}`
}

export type ActiveListingsProps = {
  read: ActiveListingsState
  listings: readonly CancelListing[]
  selectedKeys: readonly string[]
  steps: Map<string, CancelStepState>
  running: boolean
  currency: ListingCurrency
  onToggleOrder: (orderHash: string) => void
  onToggleAll: () => void
  onRetry: () => void
}

export function ActiveListings({
  read,
  listings,
  selectedKeys,
  steps,
  running,
  currency,
  onToggleOrder,
  onToggleAll,
  onRetry,
}: ActiveListingsProps) {
  const nowSec = Math.floor(Date.now() / 1000)

  const selectable = listings.filter(
    (listing) => steps.get(listing.orderHash)?.status !== 'cancelled'
  )
  const selectedVisible = selectable.filter((listing) =>
    selectedKeys.includes(listing.orderHash)
  )
  const headerChecked: boolean | 'indeterminate' =
    selectable.length > 0 && selectedVisible.length === selectable.length
      ? true
      : selectedVisible.length > 0
        ? 'indeterminate'
        : false

  function body() {
    if (read.status === 'loading') {
      return (
        <div className="flex flex-1 items-center justify-center gap-2 p-8">
          <Spinner className="text-muted-foreground size-4" />
          <p className="text-muted-foreground text-sm">Loading active listings…</p>
        </div>
      )
    }

    if (read.status === 'failed') {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8">
          <p role="alert" className="text-destructive text-sm">
            {read.message}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            disabled={running}
          >
            Retry
          </Button>
        </div>
      )
    }

    if (listings.length === 0) {
      return (
        <BodyMessage
          icon={Tags}
          title={
            read.status === 'idle'
              ? 'Scan the collection first'
              : 'No active listings'
          }
          description={
            read.status === 'idle'
              ? 'Active listings load once the selected wallets hold tokens from this collection.'
              : 'None of the selected wallets have an active listing on this collection.'
          }
        />
      )
    }

    return (
      <>
        {read.status === 'ready' && read.failed > 0 ? (
          <p className="text-muted-foreground px-4 pt-3 text-[11px]">
            {read.failed} of the selected wallets could not be read
            {read.failure === null ? '' : ` — ${read.failure}`}
          </p>
        ) : null}
        <Table aria-label="Active listings">
          <TableHeader className="[&_tr]:bg-muted [&_tr]:hover:bg-muted">
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select every active listing"
                  checked={headerChecked}
                  disabled={running || selectable.length === 0}
                  onCheckedChange={onToggleAll}
                />
              </TableHead>
              <TableHead>
                Token
              </TableHead>
              <TableHead className="w-[160px]">
                Wallet
              </TableHead>
              <TableHead>
                Price
              </TableHead>
              <TableHead>
                Expires
              </TableHead>
              <TableHead className="w-[120px]">
                Order hash
              </TableHead>
              <TableHead className="w-[160px]">
                Status
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {listings.map((listing) => {
              const step = steps.get(listing.orderHash)
              const cancelled = step?.status === 'cancelled'
              const live = step?.status === 'signing' || step?.status === 'cancelling'
              const fillWindow =
                step?.status === 'cancelled' && step.validUntilSec !== null
                  ? formatExpiry(step.validUntilSec, nowSec)
                  : null
  
              return (
                <TableRow key={listing.orderHash} className="group/row">
                  <TableCell>
                    <Checkbox
                      aria-label={`Select listing #${listing.tokenId}`}
                      checked={!cancelled && selectedKeys.includes(listing.orderHash)}
                      disabled={running || cancelled}
                      onCheckedChange={() => onToggleOrder(listing.orderHash)}
                    />
                  </TableCell>
                  <TableCell>
                    <span className="text-[13px] font-medium tabular-nums">
                      #{listing.tokenId}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span
                        className="max-w-[160px] truncate text-[13px]"
                        title={listing.label}
                      >
                        {listing.label}
                      </span>
                      <span className="text-muted-foreground font-mono text-xs">
                        {shortAddress(listing.offerer)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="text-[13px] tabular-nums">
                      {priceLabel(listing, currency)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {fillWindow === null
                        ? formatExpiry(listing.expiresAtSec, nowSec)
                        : `fills ${fillWindow}`}
                    </span>
                  </TableCell>
                  <TableCell>
                    <OrderHashNote
                      orderHash={listing.orderHash}
                      openseaUrl={assetUrl(listing)}
                      tokenId={listing.tokenId}
                      revealOnIntent
                    />
                  </TableCell>
                  <TableCell>
                    {step ? (
                      <RunStatusCell
                        tone={CANCEL_STEP_TONE[step.status]}
                        label={CANCEL_STEP_LABEL[step.status]}
                        live={live}
                        error={step.status === 'failed' ? step.error : undefined}
                      />
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </>
    )
  }

  return (
    <Card className="flex min-h-0 min-w-0 flex-1 flex-col gap-0 overflow-hidden py-0">
      <PanelHeader
        title="Active listings"
        badge={
          <Badge variant="secondary">
            {listings.length} {listings.length === 1 ? 'order' : 'orders'}
          </Badge>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {body()}
      </div>
    </Card>
  )
}

export type CancelRailProps = {
  read: ActiveListingsState
  pending: readonly CancelListing[]
  summary: CancelRunSummary | null
  error: string | null
  running: boolean
  currency: ListingCurrency
  onCancel: () => void
}

export function CancelRail({
  read,
  pending,
  summary,
  error,
  running,
  currency,
  onCancel,
}: CancelRailProps) {
  const priced = pending.filter((listing) => isPriced(listing, currency))
  const selectedWei = priced.reduce(
    (total, listing) => total + (listing.priceWei ?? 0n),
    0n
  )
  const byWallet = new Map<string, bigint>()
  for (const listing of priced) {
    byWallet.set(
      listing.label,
      (byWallet.get(listing.label) ?? 0n) + (listing.priceWei ?? 0n)
    )
  }

  return (
    <div className="flex min-h-0 w-full shrink-0 flex-col gap-4 lg:w-[300px]">
      <Card className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden py-0">
        <PanelHeader title="Cancel summary" />

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
          <div className="flex flex-col gap-1.5 text-xs">
            <SummaryRow
              label="Selected"
              value={`${pending.length} listing${pending.length === 1 ? '' : 's'}`}
            />
            <SummaryRow
              label="Selected value"
              value={
                priced.length === 0
                  ? '—'
                  : `${formatAmount(selectedWei, currency.decimals)} ${currency.symbol}`
              }
            />
          </div>

          {byWallet.size > 0 ? (
            <div className="flex flex-col gap-1.5 text-xs">
              <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
                By wallet
              </p>
              {[...byWallet.entries()].map(([label, wei]) => (
                <SummaryRow
                  key={label}
                  label={label}
                  value={`${formatAmount(wei, currency.decimals)} ${currency.symbol}`}
                />
              ))}
            </div>
          ) : null}

          {summary && summary.total > 0 ? (
            <p className="text-muted-foreground text-xs">
              {summary.cancelled} of {summary.total} cancelled
              {summary.failed > 0 ? `, ${summary.failed} failed` : ''}
            </p>
          ) : null}
        </div>

        <div className="mt-auto shrink-0 border-t p-4">
          {error ? (
            <p role="alert" className="text-destructive mb-2 text-xs">
              {error}
            </p>
          ) : null}

          <Button
            className="h-10 w-full"
            onClick={onCancel}
            disabled={running || read.status !== 'ready' || pending.length === 0}
          >
            {running ? (
              <>
                <Spinner data-icon="inline-start" />
                Cancelling…
              </>
            ) : (
              `Cancel ${pending.length} listing${pending.length === 1 ? '' : 's'}`
            )}
          </Button>
        </div>
      </Card>
    </div>
  )
}
