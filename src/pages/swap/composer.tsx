import { ArrowLeftRight } from 'lucide-react'

import { SegmentedControl } from '@/components/segmented-control'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { WalletSelect } from '@/components/wallet-select'
import type { WalletGroup } from '@/components/wallet-select'
import { chains } from '@/config/chains'
import type { ChainSlug } from '@/config/chains'
import { assetKey, assetOptions } from '@/config/swap-assets'
import {
  SLIPPAGE_OPTIONS,
  withDestinationAsset,
  withDestinationChain,
  withOriginAsset,
  withOriginChain,
  withSlippage,
} from '@/lib/swap/swap-spec'
import type { SwapSpec } from '@/lib/swap/swap-spec'

export function SwapComposer({
  groups,
  walletIds,
  onWalletIdsChange,
  spec,
  onSpecChange,
  disabled,
}: {
  groups: WalletGroup[]
  walletIds: string[]
  onWalletIdsChange: (ids: string[]) => void
  spec: SwapSpec
  onSpecChange: (spec: SwapSpec) => void
  disabled: boolean
}) {
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="grid grid-cols-1 items-end gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="swap-origin-chain" className="text-xs font-medium">
              Origin chain
            </label>
            <Select
              value={spec.from.chain}
              onValueChange={(value) =>
                onSpecChange(withOriginChain(spec, value as ChainSlug))
              }
              disabled={disabled}
            >
              <SelectTrigger id="swap-origin-chain" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {chains.map((chain) => (
                  <SelectItem key={chain.slug} value={chain.slug}>
                    {chain.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="swap-sell-asset" className="text-xs font-medium">
              Sell asset
            </label>
            <Select
              value={assetKey(spec.from.ref)}
              onValueChange={(value) =>
                onSpecChange(withOriginAsset(spec, value))
              }
              disabled={disabled}
            >
              <SelectTrigger id="swap-sell-asset" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {assetOptions(spec.from.chain).map((asset) => (
                  <SelectItem
                    key={assetKey(asset.ref)}
                    value={assetKey(asset.ref)}
                  >
                    {`${asset.symbol} · ${asset.name}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Reverse swap direction"
            title="Reverse swap direction"
            disabled={disabled}
            onClick={() =>
              onSpecChange({ ...spec, from: spec.to, to: spec.from })
            }
          >
            <ArrowLeftRight className="size-3.5" />
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="swap-destination-chain"
              className="text-xs font-medium"
            >
              Destination chain
            </label>
            <Select
              value={spec.to.chain}
              onValueChange={(value) =>
                onSpecChange(withDestinationChain(spec, value as ChainSlug))
              }
              disabled={disabled}
            >
              <SelectTrigger id="swap-destination-chain" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {chains.map((chain) => (
                  <SelectItem key={chain.slug} value={chain.slug}>
                    {chain.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="swap-buy-asset" className="text-xs font-medium">
              Buy asset
            </label>
            <Select
              value={assetKey(spec.to.ref)}
              onValueChange={(value) =>
                onSpecChange(withDestinationAsset(spec, value))
              }
              disabled={disabled}
            >
              <SelectTrigger id="swap-buy-asset" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {assetOptions(spec.to.chain).map((asset) => (
                  <SelectItem
                    key={assetKey(asset.ref)}
                    value={assetKey(asset.ref)}
                  >
                    {`${asset.symbol} · ${asset.name}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="bg-muted/30 flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5">
        <div
          className="flex flex-1 items-center gap-2.5 sm:flex-initial"
          role="group"
          aria-labelledby="swap-wallet-label"
        >
          <span
            id="swap-wallet-label"
            className="text-muted-foreground shrink-0 text-xs font-medium"
          >
            Wallet
          </span>
          <WalletSelect
            groups={groups}
            selected={walletIds}
            onSelectedChange={onWalletIdsChange}
            disabled={disabled}
            aria-labelledby="swap-wallet-label"
            className="w-full sm:w-[240px]"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <span
            id="swap-slippage-label"
            className="text-muted-foreground shrink-0 text-xs font-medium"
          >
            Slippage tolerance
          </span>
          <SegmentedControl
            options={SLIPPAGE_OPTIONS.map((option) => ({
              value: option.label,
              label: option.label,
            }))}
            value={
              SLIPPAGE_OPTIONS.find(
                (option) => option.bps === spec.slippageBps
              )?.label ?? SLIPPAGE_OPTIONS[0].label
            }
            onValueChange={(label) => {
              const option = SLIPPAGE_OPTIONS.find(
                (entry) => entry.label === label
              )
              if (option !== undefined) {
                onSpecChange(withSlippage(spec, option.bps))
              }
            }}
            ariaLabelledBy="swap-slippage-label"
            disabled={disabled}
          />
        </div>
      </div>
    </Card>
  )
}
