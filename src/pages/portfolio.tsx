import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Image as ImageIcon, Scan } from 'lucide-react'
import { CollectionScanBar } from '@/components/collection-scan-bar'
import { HeldInventoryHeader, scanAnnouncement } from '@/components/held-inventory-header'
import { IntentActions } from '@/components/motion/intent-surface'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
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
import { TokenImage } from '@/components/token-image'
import { usePortfolioScan } from '@/hooks/scan/use-portfolio-scan'
import { useWalletGroups } from '@/hooks/data/use-wallets'
import { usePageStore } from '@/hooks/use-page-store'
import { portfolioStore } from '@/pages/portfolio/store'
import {
  countRarityTiers,
  portfolioStats,
  rarityFilterOf,
  rarityTierOf,
  searchHoldings,
  sortHoldings,
} from '@/lib/inventory/portfolio'
import type { CollapsedWallet, WalletScan } from '@/lib/inventory/holdings'
import type {
  HoldingSort,
  RarityTier,
  RarityTierFilter,
  ScanningHolding,
} from '@/lib/inventory/portfolio'
import { onExternalLinkClick } from '@/lib/external-open'
import { createHandoffState } from '@/lib/navigation/handoff'
import { cn } from '@/lib/utils'

const TIER_FILTERS: readonly { key: RarityTierFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'legendary', label: 'Legendary' },
  { key: 'epic', label: 'Epic' },
  { key: 'rare', label: 'Rare' },
  { key: 'common', label: 'Common' },
]

const TIER_LABELS: Record<RarityTier, string> = {
  legendary: 'Legendary',
  epic: 'Epic',
  rare: 'Rare',
  common: 'Common',
}

const TIER_TEXT: Record<RarityTier, string> = {
  legendary: 'text-rarity-legendary',
  epic: 'text-rarity-epic',
  rare: 'text-rarity-rare',
  common: 'text-muted-foreground',
}

const SORTS: readonly { value: HoldingSort; label: string }[] = [
  { value: 'rarest', label: 'Rarest first' },
  { value: 'commonest', label: 'Commonest first' },
]

const NO_HOLDINGS: ScanningHolding[] = []
const NO_WALLETS: WalletScan[] = []
const NO_COLLAPSED: CollapsedWallet[] = []

function shortenAddress(address: string): string {
  return address.length > 10
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : address
}

function formatAmount(value: number): string {
  return value.toLocaleString('en-US', {
    maximumFractionDigits: Math.abs(value) < 1 ? 6 : 4,
  })
}

function RarityRank({
  row,
  maxRank,
}: {
  row: ScanningHolding
  maxRank: number | null
}) {
  switch (row.rarity.status) {
    case 'ranked': {
      const tier = rarityTierOf(row.rarity.rank, maxRank)

      return (
        <div className="flex flex-col gap-0.5">
          <span
            className={cn(
              'text-[13px] font-medium tabular-nums',
              tier === null ? null : TIER_TEXT[tier]
            )}
          >
            #{row.rarity.rank}
          </span>
          <span className="text-muted-foreground text-xs">
            {tier === null ? '—' : TIER_LABELS[tier]}
          </span>
        </div>
      )
    }
    case 'pending':
      return (
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] font-medium">—</span>
          <span className="text-muted-foreground text-xs">Loading…</span>
        </div>
      )
    case 'unranked':
      return (
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] font-medium">—</span>
          <span className="text-muted-foreground text-xs">No rank</span>
        </div>
      )
    case 'missing':
      return (
        <div className="flex flex-col gap-0.5">
          <span className="text-[13px] font-medium">—</span>
          <span className="text-muted-foreground text-xs">Not found</span>
        </div>
      )
    case 'failed':
      return (
        <div className="flex flex-col gap-0.5" title={row.rarity.message}>
          <span className="text-[13px] font-medium">—</span>
          <span className="text-muted-foreground text-xs">Unavailable</span>
        </div>
      )
  }
}

function IdentityBarSkeleton() {
  return (
    <Card
      aria-busy="true"
      className="flex min-h-16 flex-row flex-wrap items-center justify-between gap-4 px-4 py-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        <Skeleton className="size-9 shrink-0 rounded-lg" />
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
      <div className="flex items-center gap-7">
        {['owned', 'best', 'floor', 'wallets'].map((key) => (
          <div key={key} className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-12" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </Card>
  )
}

export function PortfolioPage() {
  const navigate = useNavigate()
  const scan = usePortfolioScan(portfolioStore)
  const { groups, error: walletsError } = useWalletGroups()
  const { query, tier, sort } = usePageStore(portfolioStore)
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  )

  const snapshot = scan.state.status === 'scanning' ? scan.state.snapshot : null
  const result = scan.state.status === 'ready' ? scan.state.result : null
  const collection = result?.collection ?? snapshot?.collection ?? null
  const stats = result?.stats ?? snapshot?.stats ?? null
  const ethUsd = result?.ethUsd ?? snapshot?.ethUsd ?? null
  const wallets = result?.wallets ?? snapshot?.wallets ?? NO_WALLETS
  const collapsed = result?.collapsed ?? snapshot?.collapsed ?? NO_COLLAPSED
  const holdings = result?.holdings ?? snapshot?.holdings ?? NO_HOLDINGS
  const maxRank = collection?.rarity?.maxRank ?? null

  const searched = useMemo(
    () => searchHoldings(holdings, query),
    [holdings, query]
  )
  const tiers = useMemo(
    () => countRarityTiers(searched, maxRank),
    [searched, maxRank]
  )
  const visible = useMemo(
    () =>
      sortHoldings(
        tier === 'all'
          ? searched
          : searched.filter((row) => rarityFilterOf(row, maxRank) === tier),
        sort
      ),
    [searched, tier, maxRank, sort]
  )
  const summary = useMemo(
    () => portfolioStats({ holdings, wallets, maxRank }),
    [holdings, wallets, maxRank]
  )

  const heldIds = useMemo(
    () => new Set(holdings.map((row) => row.id)),
    [holdings]
  )
  const selectedKeys = useMemo(
    () => [...selectedIds].filter((id) => heldIds.has(id)),
    [selectedIds, heldIds]
  )
  const visibleSelected = visible.filter((row) =>
    selectedIds.has(row.id)
  ).length
  const headerChecked: boolean | 'indeterminate' =
    visible.length > 0 && visibleSelected === visible.length
      ? true
      : visibleSelected > 0
        ? 'indeterminate'
        : false

  function toggleToken(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleVisible() {
    setSelectedIds((current) => {
      const next = new Set(current)
      const allSelected =
        visible.length > 0 && visible.every((row) => current.has(row.id))
      for (const row of visible) {
        if (allSelected) next.delete(row.id)
        else next.add(row.id)
      }
      return next
    })
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  function clearFilters() {
    portfolioStore.set({ query: '', tier: 'all' })
  }

  function goToPortfolioAction(path: string, tokenKeys: readonly string[]) {
    navigate(path, {
      state: createHandoffState({
        kind: 'portfolio-action',
        collectionInput: scan.url.trim() || collection?.slug || '',
        walletIds: scan.selectedWallets,
        selectedTokenKeys: [...tokenKeys],
      }),
    })
  }

  const emptyTableMessage =
    scan.tableState.status === 'ready'
      ? scan.running
        ? 'Scanning… no matching tokens yet.'
        : 'No held tokens match the filters.'
      : scan.running &&
          (scan.tableState.status === 'idle' ||
            scan.tableState.status === 'empty' ||
            scan.tableState.status === 'error')
        ? 'Scanning…'
        : scan.tableState.message
  const trimmedQuery = query.trim()
  const isFilteredEmpty = holdings.length > 0 && visible.length === 0
  const filteredEmptyMessage = trimmedQuery
    ? `No tokens match "${trimmedQuery}"`
    : 'No tokens match the current filter'
  const contractLabel = collection
    ? shortenAddress(collection.contractAddress)
    : '—'
  const supplyLabel =
    collection?.totalSupply != null
      ? collection.totalSupply.toLocaleString('en-US')
      : '—'
  const floorLabel =
    stats?.floorPrice != null
      ? `${formatAmount(stats.floorPrice)} ${stats.floorSymbol}`.trim()
      : '—'

  const failedWallets = wallets.filter(
    (wallet) => wallet.error !== null
  ).length
  const duplicateCount = collapsed.reduce(
    (sum, entry) => sum + entry.labels.length,
    0
  )
  const walletParts = [`${wallets.length} scanned`]
  if (failedWallets > 0) walletParts.push(`${failedWallets} failed`)
  if (duplicateCount > 0) {
    walletParts.push(
      `${duplicateCount} duplicate${duplicateCount === 1 ? '' : 's'}`
    )
  }

  const rankParts = [
    summary.pending > 0 ? `${summary.pending} pending` : null,
    summary.unranked > 0 ? `${summary.unranked} unranked` : null,
    summary.unavailable > 0 ? `${summary.unavailable} unavailable` : null,
  ].filter((part): part is string => part !== null)

  const totalFloor =
    stats?.floorPrice != null ? summary.units * stats.floorPrice : null
  const floorValue =
    totalFloor !== null
      ? `${formatAmount(totalFloor)} ${stats?.floorSymbol ?? ''}`.trim()
      : '—'
  const floorUsd =
    totalFloor !== null && ethUsd !== null
      ? Math.round(totalFloor * ethUsd)
      : null
  const floorSecondary =
    floorUsd !== null && floorUsd > 0 && stats?.floorSymbol === 'ETH'
      ? `≈ $${floorUsd.toLocaleString('en-US')}`
      : ''

  const metrics = [
    {
      label: 'Owned',
      value: formatAmount(summary.units),
      secondary: `${summary.rows.toLocaleString('en-US')} ${summary.rows === 1 ? 'token' : 'tokens'}`,
      title: `Ranked ${summary.ranked}/${summary.rows}${rankParts.length > 0 ? ` · ${rankParts.join(', ')}` : ''}`,
    },
    {
      label: 'Best',
      value: summary.bestRank !== null ? `#${summary.bestRank}` : '—',
      secondary:
        summary.bestTier !== null
          ? TIER_LABELS[summary.bestTier]
          : summary.bestRank !== null
            ? 'Tier unavailable'
            : 'No ranked tokens',
      title: '',
    },
    {
      label: 'Floor',
      value: floorValue,
      secondary: floorSecondary,
      title: floorLabel,
    },
    {
      label: 'Wallets',
      value: summary.walletsHolding.toLocaleString('en-US'),
      secondary: walletParts.join(', '),
      title: '',
    },
  ]
  const shownMetrics =
    scan.tableState.status === 'error'
      ? metrics.map((metric) => ({ ...metric, value: '—', secondary: '' }))
      : metrics

  return (
    <div className="flex flex-1 flex-col gap-4 p-6 lg:h-[calc(100svh-3rem)] lg:flex-none lg:min-h-0 lg:overflow-hidden">
      <div className="flex min-h-0 flex-col gap-4 overflow-auto">
        <CollectionScanBar
          inputId="collection-url"
          url={scan.url}
          onUrlChange={scan.changeUrl}
          urlDisabled={scan.running}
          groups={groups}
          selectedWallets={scan.selectedWallets}
          onWalletsChange={scan.changeWallets}
          walletsDisabled={scan.running}
          walletLabelId="wallets-label"
          walletError={walletsError}
          actionIcon={<Scan />}
          actionDisabled={
            scan.running ||
            !scan.url.trim() ||
            scan.selectedWallets.length === 0
          }
          onAction={() => void scan.scan()}
        />

        {scan.running ? (
          <IdentityBarSkeleton />
        ) : collection === null ? null : (
          <Card className="flex min-h-16 flex-row flex-wrap items-center justify-between gap-4 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="bg-muted flex size-9 shrink-0 items-center justify-center rounded-lg">
                {collection.imageUrl ? (
                  <img
                    src={collection.imageUrl}
                    alt=""
                    className="size-9 rounded-lg object-cover"
                  />
                ) : (
                  <ImageIcon
                    aria-hidden
                    className="text-muted-foreground size-4"
                  />
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-heading truncate text-sm font-semibold">
                    {collection.name || collection.slug}
                  </h2>
                  <Badge
                    variant="outline"
                    className="px-1.5 text-xs tracking-[0.6px] uppercase"
                  >
                    {collection.chain}
                  </Badge>
                </div>
                <p className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-mono" title={collection.contractAddress}>
                    {contractLabel}
                  </span>
                  <span aria-hidden>·</span>
                  <span title={`Collection supply ${supplyLabel}`}>
                    Supply {supplyLabel}
                  </span>
                </p>
              </div>
            </div>

            <dl className="flex flex-wrap items-center gap-7">
              {shownMetrics.map((metric) => (
                <div
                  key={metric.label}
                  className="flex flex-col gap-0.5"
                  title={metric.title || undefined}
                >
                  <dt className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
                    {metric.label}
                  </dt>
                  <dd className="text-card-foreground text-sm font-semibold tabular-nums whitespace-nowrap">
                    {metric.value}
                    {metric.secondary ? (
                      <span className="text-muted-foreground ml-1.5 text-xs font-normal">
                        {metric.secondary}
                      </span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        )}

        {collection === null ? null : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {collection.rarity !== null ? (
              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Filter by rarity tier"
              >
                {TIER_FILTERS.map((option) => {
                  const active = option.key === tier

                  return (
                    <Button
                      key={option.key}
                      variant="ghost"
                      aria-pressed={active}
                      onClick={() => portfolioStore.set({ tier: option.key })}
                      className={cn(
                        'px-2.5 font-medium',
                        active
                          ? 'bg-muted text-foreground'
                          : 'text-muted-foreground'
                      )}
                    >
                      {option.label} ({tiers[option.key]})
                    </Button>
                  )
                })}
              </div>
            ) : null}

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Select
                value={sort}
                onValueChange={(value) =>
                  portfolioStore.set({ sort: value as HoldingSort })
                }
              >
                <SelectTrigger
                  aria-label="Sort held tokens"
                  className="w-60 px-3"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" sideOffset={4}>
                  {SORTS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>
      <Card className="flex min-h-56 flex-1 flex-col gap-0 overflow-hidden py-0">
        <HeldInventoryHeader
          count={visible.length}
          query={query}
          onQueryChange={(next) => portfolioStore.set({ query: next })}
          inputId="token-search"
          announcement={scanAnnouncement({
            scanning: scan.running,
            settled: scan.tableState,
          })}
          actions={
            selectedKeys.length > 0 ? (
              <div
                className="flex items-center gap-2"
                role="group"
                aria-label="Selected token actions"
              >
                <span className="text-muted-foreground text-xs font-medium tabular-nums">
                  {selectedKeys.length} selected
                </span>
                <Button
                  size="sm"
                  onClick={() =>
                    goToPortfolioAction('/bulk-sell', selectedKeys)
                  }
                >
                  Bulk sell
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    goToPortfolioAction('/instant-sell', selectedKeys)
                  }
                >
                  Instant sell
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => goToPortfolioAction('/transfer', selectedKeys)}
                >
                  Transfer
                </Button>
                <Button size="sm" variant="ghost" onClick={clearSelection}>
                  Clear
                </Button>
              </div>
            ) : null
          }
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          <Table aria-label="Held NFT inventory">
            <TableHeader className="[&_tr]:bg-muted [&_tr]:hover:bg-muted">
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Select every token in this view"
                    checked={headerChecked}
                    disabled={scan.running || visible.length === 0}
                    onCheckedChange={toggleVisible}
                  />
                </TableHead>
                <TableHead>Token</TableHead>
                <TableHead className="w-[200px]">Owner wallet</TableHead>
                <TableHead className="w-[180px]">Rarity rank</TableHead>
                <TableHead className="w-[132px]">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isFilteredEmpty ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5} className="h-24 text-center">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <p className="text-muted-foreground text-sm">
                        {filteredEmptyMessage}
                      </p>
                      <Button size="sm" onClick={clearFilters}>
                        Clear filter
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ) : visible.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={5}
                    className={cn(
                      'h-24 text-center',
                      scan.tableState.status === 'error' && !scan.running
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                    )}
                  >
                    {emptyTableMessage}
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((holding) => {
                  const selected = selectedIds.has(holding.id)

                  return (
                    <TableRow
                      key={holding.id}
                      data-state={selected ? 'selected' : undefined}
                      className="velox-intent-surface h-[60px]"
                    >
                      <TableCell className="px-3">
                        <Checkbox
                          aria-label={`Select token #${holding.tokenId}`}
                          checked={selected}
                          disabled={scan.running}
                          onCheckedChange={() => toggleToken(holding.id)}
                        />
                      </TableCell>
                      <TableCell className="px-3">
                        <div className="flex items-center gap-2.5">
                          <TokenImage src={holding.imageUrl} alt="" />
                          {holding.openseaUrl ? (
                            <a
                              href={holding.openseaUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sm font-medium hover:underline"
                              onClick={onExternalLinkClick(
                                holding.openseaUrl
                              )}
                            >
                              {holding.name || `#${holding.tokenId}`}
                            </a>
                          ) : (
                            <span className="text-sm font-medium">
                              {holding.name || `#${holding.tokenId}`}
                            </span>
                          )}
                          {holding.quantity !== 1 ? (
                            <Badge
                              variant="secondary"
                              className="h-5 px-1.5 text-xs"
                            >
                              ×{formatAmount(holding.quantity)}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="px-3">
                        <div
                          className="flex flex-col gap-0.5"
                          title={holding.owner.address}
                        >
                          <span className="text-[13px] font-medium">
                            {holding.owner.label}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {shortenAddress(holding.owner.address)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="px-3">
                        <RarityRank row={holding} maxRank={maxRank} />
                      </TableCell>
                      <TableCell className="w-[132px] px-3">
                        <IntentActions className="flex items-center justify-end gap-1.5">
                          <Button
                            size="xs"
                            onClick={() =>
                              goToPortfolioAction('/bulk-sell', [holding.id])
                            }
                          >
                            Sell
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              goToPortfolioAction('/transfer', [holding.id])
                            }
                          >
                            Transfer
                          </Button>
                        </IntentActions>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  )
}
