import type { ComponentPropsWithoutRef } from 'react'
import { cn } from 'cn'

type IntentSurfaceProps = ComponentPropsWithoutRef<'div'> & {
  active?: boolean
}

export function IntentSurface({
  active = false,
  className,
  ...props
}: IntentSurfaceProps) {
  return (
    <div
      data-intent-active={active ? 'true' : undefined}
      className={cn('velox-intent-surface', className)}
      {...props}
    />
  )
}

export function IntentActions({
  className,
  ...props
}: ComponentPropsWithoutRef<'div'>) {
  return (
    <div className={cn('velox-intent-actions', className)} {...props} />
  )
}
