import { SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { WalletSelect } from '@/components/wallet-select'
import type { WalletGroup } from '@/components/wallet-select'
import { amountLabel } from '@/lib/mint/amount'
import { allowanceAmountLabel } from '@/lib/mint/allowance'
import {
  countdownLabel,
  mintModes,
} from '@/lib/mint/mint-task'
import type { Task, TaskPatch, TaskView } from '@/lib/mint/mint-task'
import { cn } from '@/lib/utils'

type MintPanelProps = {
  active: Task
  view: TaskView
  groups: WalletGroup[]
  walletsError: string | null
  canPickWallets: boolean
  locked: boolean
  isMinting: boolean
  showTokenId: boolean
  onWallets: (ids: string[]) => void
  onTokenId: (tokenId: string) => void
  onStage: (uuid: string) => void
  onPatch: (patch: TaskPatch) => void
  onStart: () => void
  onStop: () => void
  onArm: () => void
  onDisarm: () => void
}

function SummaryLine({
  label,
  value,
  emphasis = false,
}: {
  label: string
  value: string | number
  emphasis?: boolean
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-between',
        emphasis ? 'mt-1 border-t pt-2 font-semibold' : 'py-1'
      )}
    >
      <span>{label}</span>
      <span
        className={cn(
          'tabular-nums',
          emphasis ? 'text-success' : 'text-muted-foreground'
        )}
      >
        {value}
      </span>
    </div>
  )
}

export function MintPanel({
  active,
  view,
  groups,
  walletsError,
  canPickWallets,
  locked,
  isMinting,
  showTokenId,
  onWallets,
  onTokenId,
  onStage,
  onPatch,
  onStart,
  onStop,
  onArm,
  onDisarm,
}: MintPanelProps) {
  const {
    stageItems,
    selectedStage,
    isLiveStage,
    blockNow,
    quantityLimit,
    quantityHint,
    mintQuantity,
    quantityReady,
    mintWalletCount,
    canStartMint,
    stagePriceWei,
    totalWei,
    mintStage,
    allowanceUnits,
    allowanceTotals,
    startRefusal,
    totalNfts,
  } = view

  return (
    <Card className="min-h-0 gap-0 py-0 @container">
      <h2 className="flex h-12 shrink-0 items-center border-b px-4 text-[13px] font-semibold">Mint Configuration</h2>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium">Wallets</span>
          <WalletSelect
            groups={groups}
            selected={active.wallets}
            onSelectedChange={onWallets}
            disabled={!canPickWallets}
            className="w-full justify-start [&>span]:truncate"
          />
          {walletsError ? (
            <p role="alert" className="text-destructive text-xs">
              Wallet list unavailable. {walletsError}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="mint-stage" className="text-xs font-medium">
            Mint Stage
          </label>
          <Select
            value={selectedStage?.uuid ?? ''}
            onValueChange={onStage}
            disabled={stageItems.length === 0 || isMinting}
          >
            <SelectTrigger id="mint-stage" className="w-full">
              <SelectValue
                placeholder={
                  !active.drop
                    ? 'Check a collection first'
                    : stageItems.length === 0
                      ? 'No stage scheduled'
                      : 'Select a stage'
                }
              />
            </SelectTrigger>
            <SelectContent>
              {stageItems.map((stage) => (
                <SelectItem key={stage.uuid} value={stage.uuid}>
                  {stage.label || '—'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {showTokenId ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="token-id" className="text-xs font-medium">
              Token ID
            </label>
            <Input
              id="token-id"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="ERC-1155 edition"
              disabled={locked || isMinting}
              value={active.tokenId}
              onChange={(event) =>
                onTokenId(event.target.value.replace(/\D/g, ''))
              }
            />
            <p className="text-muted-foreground text-[11px]">
              Leave empty for an ERC-721 collection.
            </p>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <label htmlFor="quantity" className="text-xs font-medium">
            Quantity
          </label>
          <Input
            id="quantity"
            type="number"
            min={1}
            max={quantityLimit || undefined}
            step={1}
            disabled={locked || !active.checked || isMinting}
            value={active.quantity}
            onChange={(event) => onPatch({ quantity: event.target.value })}
          />
          {quantityHint ? (
            <p className="text-muted-foreground text-[11px]">{quantityHint}</p>
          ) : null}
        </div>

        <Collapsible
          open={active.advancedGas}
          onOpenChange={(open) => onPatch({ advancedGas: open })}
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">Mint Mode</span>
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                disabled={locked}
                className="text-primary gap-1.5 px-1.5"
              >
                <SlidersHorizontal className="size-4" />
                {active.advancedGas ? 'Hide Advanced' : 'Advanced Gas'}
              </Button>
            </CollapsibleTrigger>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {mintModes.map((mode) => {
              const selectedMode = active.mintMode === mode.id
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={selectedMode}
                  disabled={locked || mode.id === 'fcfs'}
                  title={mode.id === 'fcfs' ? 'Not available yet' : undefined}
                  onClick={() => onPatch({ mintMode: mode.id })}
                  className={cn(
                    'h-9 rounded-lg border text-sm font-medium transition-colors',
                    'focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
                    'disabled:pointer-events-none disabled:opacity-50',
                    selectedMode
                      ? 'border-primary/60 bg-primary/10 text-primary'
                      : 'border-border text-foreground hover:bg-muted/50'
                  )}
                >
                  {mode.name}
                </button>
              )
            })}
          </div>
          <CollapsibleContent className="flex flex-col gap-3 [mask-image:none]! [-webkit-mask-image:none]!">
            <div className="grid grid-cols-2 gap-2 @[20rem]:grid-cols-3">
              <div className="flex flex-col gap-2">
                <label htmlFor="gas-limit" className="text-xs font-medium">
                  Gas Limit
                </label>
                <Input
                  id="gas-limit"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="250000"
                  disabled={locked || isMinting}
                  value={active.gasLimit}
                  onChange={(event) => onPatch({ gasLimit: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="max-fee" className="text-xs font-medium">
                  Max Fee (Gwei)
                </label>
                <Input
                  id="max-fee"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Auto"
                  disabled={locked || isMinting}
                  value={active.maxFee}
                  onChange={(event) => onPatch({ maxFee: event.target.value })}
                />
              </div>
              <div className="col-span-2 flex flex-col gap-2 @[20rem]:col-span-1">
                <label htmlFor="priority-fee" className="text-xs font-medium">
                  Priority Fee (Gwei)
                </label>
                <Input
                  id="priority-fee"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Auto"
                  disabled={locked || isMinting}
                  value={active.priorityFee}
                  onChange={(event) => onPatch({ priorityFee: event.target.value })}
                />
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>

      <div className="flex shrink-0 flex-col gap-3 border-t p-4">
        <div className="bg-muted rounded-lg border px-3 py-2 text-sm">
          <SummaryLine
            label="Quantity per Wallet"
            value={quantityReady ? mintQuantity : '—'}
          />
          <SummaryLine
            label="Unit Price"
            value={
              allowanceUnits.length > 0
                ? allowanceUnits
                    .map((unit) => allowanceAmountLabel(unit, unit.amount))
                    .join(' + ')
                : stagePriceWei !== null
                  ? amountLabel(stagePriceWei, mintStage)
                  : '—'
            }
          />
          <SummaryLine
            label={`Total NFTs (${mintWalletCount} ${mintWalletCount === 1 ? 'Wallet' : 'Wallets'})`}
            value={totalNfts !== null ? totalNfts : '—'}
          />
          <SummaryLine
            label="Estimated Cost"
            value={
              allowanceUnits.length > 0
                ? allowanceUnits
                    .map((unit, index) =>
                      allowanceAmountLabel(unit, allowanceTotals[index] ?? 0n)
                    )
                    .join(' + ')
                : totalWei !== null
                  ? amountLabel(totalWei, mintStage)
                  : stagePriceWei !== null
                    ? `0 ${mintStage?.currency?.symbol ?? 'ETH'}`
                    : '—'
            }
            emphasis
          />
        </div>

        {active.arm ? (
          <div className="flex flex-col gap-2">
            <div className="bg-muted flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
              <span className="text-muted-foreground">Mint opens in</span>
              <span className="font-semibold tabular-nums">
                {countdownLabel(active.arm.startMs - blockNow)}
              </span>
            </div>
            <Button
              className="h-10 w-full"
              variant="outline"
              onClick={onDisarm}
              disabled={isMinting}
            >
              Cancel
            </Button>
          </div>
        ) : isMinting ? (
          <Button
            className="h-10 w-full"
            variant="outline"
            onClick={onStop}
          >
            Stop
          </Button>
        ) : (
          <Button
            className="h-10 w-full"
            onClick={() => (isLiveStage ? onStart() : onArm())}
            disabled={!canStartMint}
            title={startRefusal ?? undefined}
          >
            Start Mint
          </Button>
        )}
      </div>
    </Card>
  )
}
