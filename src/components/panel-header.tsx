import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function PanelHeader({
  title,
  titleId,
  badge,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode
  titleId?: string
  badge?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex h-12 shrink-0 items-center justify-between gap-3 border-b px-4',
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <h2 id={titleId} className="truncate text-[13px] font-semibold">
          {title}
        </h2>
        {badge}
        {subtitle ? (
          <span className="truncate text-xs text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  )
}
