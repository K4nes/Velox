import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { cn } from 'cn'

type HoldConfirmButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  | 'children'
  | 'className'
  | 'disabled'
  | 'onBlur'
  | 'onConfirm'
  | 'onKeyDown'
  | 'onKeyUp'
  | 'onPointerCancel'
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'style'
  | 'type'
> & {
  label: string
  confirmLabel?: string
  icon?: ReactNode
  durationMs?: number
  disabled?: boolean
  onConfirm: () => void
  className?: string
  ariaLabel?: string
}

export function HoldConfirmButton({
  label,
  confirmLabel,
  icon,
  durationMs = 1200,
  disabled = false,
  onConfirm,
  className,
  ariaLabel,
  ...rest
}: HoldConfirmButtonProps) {
  const [holding, setHolding] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const timerRef = useRef<number | null>(null)
  const resetRef = useRef<number | null>(null)

  const cancelHold = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setHolding(false)
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a disabled button drops pointerup, so the hold must reset here.
    if (disabled) cancelHold()
  }, [cancelHold, disabled])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      if (resetRef.current !== null) window.clearTimeout(resetRef.current)
    }
  }, [])

  const startHold = useCallback(() => {
    if (disabled || holding) return
    setConfirmed(false)
    setHolding(true)
    // Fire from a timer rather than transitionend so rapid re-presses cannot finish early.
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setHolding(false)
      setConfirmed(true)
      onConfirm()
      resetRef.current = window.setTimeout(() => {
        setConfirmed(false)
        resetRef.current = null
      }, 1400)
    }, durationMs)
  }, [disabled, durationMs, holding, onConfirm])

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (!holding || !buttonRef.current) return
      const rect = buttonRef.current.getBoundingClientRect()
      const outside =
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      if (outside) cancelHold()
    },
    [cancelHold, holding],
  )

  const displayLabel = confirmed ? (confirmLabel ?? label) : label

  return (
    <button
      ref={buttonRef}
      {...rest}
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      data-holding={holding ? 'true' : 'false'}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        startHold()
      }}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onPointerMove={handlePointerMove}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault()
          startHold()
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') cancelHold()
      }}
      onBlur={cancelHold}
      style={{ '--hold-duration': `${durationMs}ms` } as CSSProperties}
      className={cn(
        'velox-hold-button velox-pressable relative inline-flex h-10 w-full select-none items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-border bg-secondary px-4 text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40',
        className,
      )}
    >
      <span className="relative z-10 inline-flex items-center gap-2">
        {icon}
        <span>{displayLabel}</span>
      </span>
      <span
        aria-hidden="true"
        className="velox-hold-fill pointer-events-none absolute inset-0 z-20 inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground"
      >
        {icon}
        <span>{displayLabel}</span>
      </span>
    </button>
  )
}
