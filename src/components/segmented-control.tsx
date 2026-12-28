import { cn } from '@/lib/utils'

export function SegmentedControl<T extends string>({
  options,
  value,
  onValueChange,
  ariaLabelledBy,
  ariaLabel,
  disabled = false,
  fullWidth = false,
  className,
}: {
  options: readonly {
    value: T
    label: string
    disabled?: boolean
    title?: string
  }[]
  value: T
  onValueChange: (value: T) => void
  ariaLabelledBy?: string
  ariaLabel?: string
  disabled?: boolean
  fullWidth?: boolean
  className?: string
}) {
  return (
    <div
      role="group"
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      className={cn(
        'bg-muted h-8 items-center gap-0.5 rounded-lg p-[3px]',
        fullWidth ? 'grid' : 'inline-flex',
        className
      )}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            disabled={disabled || option.disabled}
            title={option.title}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'h-full rounded-md px-2.5 text-xs font-medium transition-colors',
              'focus-visible:ring-ring/50 focus-visible:ring-[1px] focus-visible:outline-none',
              'disabled:pointer-events-none disabled:opacity-50',
              selected
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
