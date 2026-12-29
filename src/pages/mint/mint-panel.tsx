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
import { PanelHeader } from '@/components/panel-header'
import { SegmentedControl } from '@/components/segmented-control'
import { chainSendPolicy } from '@/lib/chain/chain-policy'
import { amountLabel } from '@/lib/mint/amount'
import { allowanceAmountLabel } from '@/lib/mint/allowance'
import { defaultFcfsConfig } from '@/lib/mint/fcfs'
import type { FcfsConfig, FcfsRoute } from '@/lib/mint/fcfs'
import {
  countdownLabel,
  mintModes,
  stageStatusFor,
} from '@/lib/mint/mint-task'
import type { Task, TaskPatch, TaskView } from '@/lib/mint/mint-task'
import { readStoredChain } from '@/lib/wallet/wallet-model'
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
  canRetryFailed: boolean
  onWallets: (ids: string[]) => void
  onTokenId: (tokenId: string) => void
  onStage: (uuid: string) => void
  onPatch: (patch: TaskPatch) => void
  onStart: () => void
  onStop: () => void
  onArm: () => void
  onDisarm: () => void
  onRetryFailed: () => void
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
  canRetryFailed,
  onWallets,
  onTokenId,
  onStage,
  onPatch,
  onStart,
  onStop,
  onArm,
  onDisarm,
  onRetryFailed,
}: MintPanelProps) {
  const {
    stageItems,
    selectedStage,
    isLiveStage,
    blockNow,
    quantityLimit,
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

  const failedCount = view.activeRuns.filter(
    (run) =>
      !run.checkFailed &&
      stageStatusFor(run, active.stageUuid, view.stageNotOpen) === 'failed'
  ).length

  const chainSlug = active.drop?.chain ?? readStoredChain() ?? 'ethereum'
  const policy = chainSendPolicy(chainSlug)
  const isFcfs = active.mintMode === 'fcfs'
  const fcfs = active.fcfs ?? defaultFcfsConfig(policy.ordering)
  const patchFcfs = (patch: Partial<FcfsConfig>) =>
    onPatch({ fcfs: { ...fcfs, ...patch } })
  const numberField = (raw: string, fallback: number) => {
    const parsed = Number.parseInt(raw, 10)
    return Number.isFinite(parsed) ? parsed : fallback
  }

  const unitSize = view.mintStage?.unitSize ?? 1
  const capFact =
    quantityLimit > 0
      ? `Max ${quantityLimit} per wallet`
      : active.drop?.source === 'scatter' &&
          selectedStage !== null &&
          selectedStage.maxPerWallet === ''
        ? 'No stated cap'
        : null
  const unitFact = unitSize > 1 ? `${unitSize} NFTs per unit` : null
  const quantityHint =
    [capFact, unitFact].filter((fact): fact is string => fact !== null).join(', ') ||
    null

  return (
    <Card className="min-h-0 gap-0 py-0 @container">
      <PanelHeader title="Mint Configuration" />

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
        <div className="flex flex-col gap-1.5">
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

        <div className="flex flex-col gap-1.5">
          <label htmlFor="mint-stage" className="text-xs font-medium">
            Stage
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
          <div className="flex flex-col gap-1.5">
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

        <div className="flex flex-col gap-1.5">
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
            <span id="mint-mode-label" className="text-xs font-medium">
              Mint mode
            </span>
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                disabled={locked}
                className="text-muted-foreground hover:text-foreground gap-1.5 px-1.5"
              >
                <SlidersHorizontal className="size-4" />
                {isFcfs
                  ? active.advancedGas
                    ? 'Hide FCFS Settings'
                    : 'FCFS Settings'
                  : active.advancedGas
                    ? 'Hide Advanced'
                    : 'Advanced Gas'}
              </Button>
            </CollapsibleTrigger>
          </div>
          <SegmentedControl
            options={mintModes.map((mode) => ({
              value: mode.id,
              label: mode.name,
            }))}
            value={active.mintMode}
            onValueChange={(mintMode) => {
              if (mintMode === active.mintMode) return
              onPatch(
                mintMode === 'fcfs'
                  ? { mintMode, fcfs: defaultFcfsConfig(policy.ordering) }
                  : { mintMode }
              )
            }}
            ariaLabelledBy="mint-mode-label"
            disabled={locked}
            fullWidth
          />
          {isFcfs ? (
            <p className="text-muted-foreground text-[11px]">{policy.summary}</p>
          ) : null}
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
            {isFcfs ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-2">
                    <label htmlFor="fcfs-tip-boost" className="text-xs font-medium">
                      Tip Boost (%)
                    </label>
                    <Input
                      id="fcfs-tip-boost"
                      type="number"
                      min={0}
                      step={1}
                      placeholder="0"
                      disabled={
                        locked || isMinting || policy.ordering === 'arrival-fcfs'
                      }
                      value={fcfs.tipBoostPct}
                      onChange={(event) =>
                        patchFcfs({
                          tipBoostPct: Math.max(
                            0,
                            numberField(event.target.value, 0)
                          ),
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label htmlFor="fcfs-fee-blocks" className="text-xs font-medium">
                      Fee Blocks
                    </label>
                    <Input
                      id="fcfs-fee-blocks"
                      type="number"
                      min={1}
                      max={12}
                      step={1}
                      disabled={locked || isMinting}
                      value={fcfs.maxFeeBlocks}
                      onChange={(event) =>
                        patchFcfs({
                          maxFeeBlocks: Math.min(
                            12,
                            Math.max(1, numberField(event.target.value, 1))
                          ),
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label htmlFor="fcfs-bump-pct" className="text-xs font-medium">
                      Bump (%)
                    </label>
                    <Input
                      id="fcfs-bump-pct"
                      type="number"
                      min={10}
                      max={100}
                      step={1}
                      disabled={locked || isMinting}
                      value={fcfs.bumpPct}
                      onChange={(event) =>
                        patchFcfs({
                          bumpPct: Math.min(
                            100,
                            Math.max(10, numberField(event.target.value, 10))
                          ),
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label
                      htmlFor="fcfs-max-replacements"
                      className="text-xs font-medium"
                    >
                      Max Replacements
                    </label>
                    <Input
                      id="fcfs-max-replacements"
                      type="number"
                      min={0}
                      max={10}
                      step={1}
                      disabled={locked || isMinting}
                      value={fcfs.maxReplacements}
                      onChange={(event) =>
                        patchFcfs({
                          maxReplacements: Math.min(
                            10,
                            Math.max(0, numberField(event.target.value, 0))
                          ),
                        })
                      }
                    />
                  </div>
                </div>
                {policy.ordering === 'arrival-fcfs' ? (
                  <p className="text-muted-foreground text-[11px]">
                    Arrival order: extra fee does not reorder.
                  </p>
                ) : null}
                <div className="flex flex-col gap-2">
                  <label htmlFor="fcfs-max-spend" className="text-xs font-medium">
                    Max Spend Cap (ETH)
                  </label>
                  <Input
                    id="fcfs-max-spend"
                    inputMode="decimal"
                    placeholder="No cap"
                    disabled={locked || isMinting}
                    value={fcfs.maxTotalSpendEth}
                    onChange={(event) =>
                      patchFcfs({ maxTotalSpendEth: event.target.value })
                    }
                  />
                </div>
                {policy.supportsPrivateRelay ? (
                  <>
                    <div className="flex flex-col gap-2">
                      <label htmlFor="fcfs-route" className="text-xs font-medium">
                        Route
                      </label>
                      <Select
                        value={fcfs.route}
                        onValueChange={(route) =>
                          patchFcfs({ route: route as FcfsRoute })
                        }
                        disabled={locked || isMinting}
                      >
                        <SelectTrigger id="fcfs-route" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Auto</SelectItem>
                          <SelectItem value="public">Public</SelectItem>
                          <SelectItem value="private">Private</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {fcfs.route === 'auto' || fcfs.route === 'private' ? (
                      <div className="flex flex-col gap-2">
                        <label
                          htmlFor="fcfs-private-rpc"
                          className="text-xs font-medium"
                        >
                          Private RPC URL
                        </label>
                        <Input
                          id="fcfs-private-rpc"
                          inputMode="url"
                          placeholder="https://rpc.flashbots.net/fast"
                          disabled={locked || isMinting}
                          value={fcfs.privateRpcUrl}
                          onChange={(event) =>
                            patchFcfs({ privateRpcUrl: event.target.value })
                          }
                        />
                      </div>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}
          </CollapsibleContent>
        </Collapsible>
      </div>

      <div className="flex shrink-0 flex-col gap-3 border-t p-4">
        <div className="flex flex-col text-xs">
          {isFcfs ? <SummaryLine label="Mode" value="FCFS" /> : null}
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
        ) : failedCount > 0 && startRefusal === null ? (
          <Button
            className="h-10 w-full"
            onClick={onRetryFailed}
            disabled={!canRetryFailed}
            title={canRetryFailed ? undefined : (startRefusal ?? undefined)}
          >
            Retry failed ({failedCount})
          </Button>
        ) : (
          <Button
            className="h-10 w-full"
            onClick={() => (isLiveStage ? onStart() : onArm())}
            disabled={!canStartMint}
            title={startRefusal ?? undefined}
          >
            Start mint
          </Button>
        )}
      </div>
    </Card>
  )
}
