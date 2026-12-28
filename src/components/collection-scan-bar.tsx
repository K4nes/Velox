import type { ReactNode } from 'react'

import {
  COLLECTION_FIELD_LABEL,
  COLLECTION_FIELD_PLACEHOLDER,
} from '@/components/collection-field'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import type { WalletGroup } from '@/components/wallet-select'
import { WalletSelect } from '@/components/wallet-select'
import { cn } from '@/lib/utils'

type CollectionScanBarProps = {
  inputId: string
  url: string
  onUrlChange: (value: string) => void
  label?: string
  placeholder?: string
  urlDisabled?: boolean
  groups: WalletGroup[]
  selectedWallets: string[]
  onWalletsChange: (ids: string[]) => void
  walletsDisabled?: boolean
  singleWallet?: boolean
  walletLabelId?: string
  walletError?: string | null
  actionLabel?: string
  actionIcon?: ReactNode
  actionDisabled: boolean
  busy?: boolean
  onAction: () => void
  footer?: ReactNode
  className?: string
}

export function CollectionScanBar({
  inputId,
  url,
  onUrlChange,
  label = COLLECTION_FIELD_LABEL,
  placeholder = COLLECTION_FIELD_PLACEHOLDER,
  urlDisabled,
  groups,
  selectedWallets,
  onWalletsChange,
  walletsDisabled,
  singleWallet,
  walletLabelId,
  walletError,
  actionLabel = 'Check',
  actionIcon,
  actionDisabled,
  busy = false,
  onAction,
  footer,
  className,
}: CollectionScanBarProps) {
  const labelId = walletLabelId ?? `${inputId}-wallet-label`

  return (
    <Card
      className={cn(
        'shrink-0 gap-3 p-4 lg:flex-row lg:items-end',
        className
      )}
    >
      <div className="flex flex-1 flex-col gap-1.5">
        <label htmlFor={inputId} className="text-xs font-medium">
          {label}
        </label>
        <Input
          id={inputId}
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
          placeholder={placeholder}
          disabled={urlDisabled}
        />
      </div>

      <div
        className="flex flex-col gap-1.5 lg:w-[280px]"
        role="group"
        aria-labelledby={labelId}
      >
        <span id={labelId} className="text-xs font-medium">
          Wallet
        </span>
        <WalletSelect
          groups={groups}
          selected={selectedWallets}
          onSelectedChange={onWalletsChange}
          single={singleWallet}
          disabled={walletsDisabled}
          aria-labelledby={labelId}
          className="w-full"
        />
        {walletError ? (
          <p role="alert" className="text-destructive text-xs">
            Wallet list unavailable. {walletError}
          </p>
        ) : null}
      </div>

      <Button
        variant="outline"
        className="shrink-0"
        onClick={onAction}
        disabled={actionDisabled}
      >
        {busy ? <Spinner data-icon="inline-start" /> : actionIcon}
        {actionLabel}
      </Button>

      {footer}
    </Card>
  )
}
