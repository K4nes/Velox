import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from 'cn'

export type ClippedTabOption = {
  id: string
  label: string
}

type ClippedTabsProps = {
  options: ClippedTabOption[]
  value: string
  onChange: (value: string) => void
  className?: string
}

export function ClippedTabs({
  options,
  value,
  onChange,
  className,
}: ClippedTabsProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [clipPath, setClipPath] = useState('inset(0 100% 0 0 round 8px)')
  const [ready, setReady] = useState(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    const activeIndex = options.findIndex((option) => option.id === value)
    const activeEl = buttonRefs.current[activeIndex]
    if (!container || !activeEl) return

    const containerWidth = container.offsetWidth
    if (containerWidth <= 0) return

    const left = activeEl.offsetLeft
    const right = Math.max(0, containerWidth - (left + activeEl.offsetWidth))
    setClipPath(`inset(0px ${right}px 0px ${left}px round 8px)`)

    const frame = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(frame)
  }, [options, value])

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={cn(
        'relative inline-flex items-center gap-1 rounded-[12px] bg-secondary p-1',
        className,
      )}
    >
      {options.map((option, index) => (
        <button
          key={option.id}
          ref={(el) => {
            buttonRefs.current[index] = el
          }}
          type="button"
          role="tab"
          aria-selected={option.id === value}
          onClick={() => onChange(option.id)}
          className="velox-pressable relative z-10 h-9 rounded-[8px] px-4 text-[14px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {option.label}
        </button>
      ))}
      <div
        aria-hidden="true"
        style={{ clipPath }}
        className={cn(
          'pointer-events-none absolute inset-1 z-20 flex items-center gap-1',
          ready &&
            'motion-safe:transition-[clip-path] motion-safe:duration-250 motion-safe:ease-[var(--ease-in-out)]',
        )}
      >
        {options.map((option) => (
          <span
            key={option.id}
            className="inline-flex h-9 items-center justify-center rounded-[8px] bg-primary px-4 text-[14px] font-medium text-primary-foreground"
          >
            {option.label}
          </span>
        ))}
      </div>
    </div>
  )
}
