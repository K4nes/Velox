import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import { ChevronRight } from 'reicon-react'
import { cn } from 'cn'
import { ReiconFrame } from '@/components/reicon-frame'

export type DesktopMenuItem = {
  id: string
  label: string
  onSelect?: () => void
  children?: Array<{
    id: string
    label: string
    onSelect: () => void
  }>
}

type Point = { x: number; y: number }

function sign(p1: Point, p2: Point, p3: Point) {
  return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y)
}

function pointInTriangle(pt: Point, v1: Point, v2: Point, v3: Point) {
  const d1 = sign(pt, v1, v2)
  const d2 = sign(pt, v2, v3)
  const d3 = sign(pt, v3, v1)
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNeg && hasPos)
}

type DesktopSubmenuProps = {
  items: DesktopMenuItem[]
  openDelayMs?: number
  closeDelayMs?: number
  className?: string
}

export function DesktopSubmenu({
  items,
  openDelayMs = 120,
  closeDelayMs = 220,
  className,
}: DesktopSubmenuProps) {
  const [openId, setOpenId] = useState<string | null>(null)
  const submenuRef = useRef<HTMLDivElement>(null)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const lastPointerRef = useRef<Point | null>(null)

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const isInsideSafeTriangle = useCallback((current: Point): boolean => {
    const prev = lastPointerRef.current
    const submenuEl = submenuRef.current
    if (!prev || !submenuEl) return false
    const rect = submenuEl.getBoundingClientRect()
    const topCorner: Point = { x: rect.left, y: rect.top }
    const bottomCorner: Point = { x: rect.left, y: rect.bottom }
    return pointInTriangle(current, prev, topCorner, bottomCorner)
  }, [])

  const scheduleSwitch = useCallback(
    (nextId: string | null) => {
      clearTimers()
      if (nextId === openId) return
      if (nextId) {
        openTimerRef.current = window.setTimeout(() => {
          setOpenId(nextId)
          openTimerRef.current = null
        }, openDelayMs)
      } else {
        closeTimerRef.current = window.setTimeout(() => {
          setOpenId(null)
          closeTimerRef.current = null
        }, closeDelayMs)
      }
    },
    [clearTimers, closeDelayMs, openDelayMs, openId],
  )

  const handleParentPointerMove = useCallback(
    (event: PointerEvent<HTMLButtonElement>, item: DesktopMenuItem) => {
      const point = { x: event.clientX, y: event.clientY }
      const targetId = item.children ? item.id : null

      if (openId && openId !== targetId && isInsideSafeTriangle(point)) {
        // Pointer is heading toward the open submenu; keep it open instead of switching.
        clearTimers()
        closeTimerRef.current = window.setTimeout(() => {
          setOpenId(targetId)
          closeTimerRef.current = null
        }, closeDelayMs)
        return
      }

      lastPointerRef.current = point
      scheduleSwitch(targetId)
    },
    [clearTimers, closeDelayMs, isInsideSafeTriangle, openId, scheduleSwitch],
  )

  const handleMenuLeave = useCallback(() => {
    clearTimers()
    closeTimerRef.current = window.setTimeout(() => {
      setOpenId(null)
      closeTimerRef.current = null
    }, closeDelayMs)
  }, [clearTimers, closeDelayMs])

  const activeParent = items.find((item) => item.id === openId && item.children)

  return (
    <div
      role="menu"
      onPointerLeave={handleMenuLeave}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          clearTimers()
          setOpenId(null)
        }
      }}
      className={cn('relative inline-flex items-start gap-2', className)}
    >
      <div className="flex w-56 flex-col gap-1 rounded-[16px] bg-popover p-2">
        {items.map((item) => {
          const isOpen = openId === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              aria-haspopup={item.children ? 'menu' : undefined}
              aria-expanded={item.children ? isOpen : undefined}
              onPointerMove={(event) => handleParentPointerMove(event, item)}
              onClick={() => {
                if (item.children) {
                  clearTimers()
                  setOpenId(isOpen ? null : item.id)
                } else {
                  item.onSelect?.()
                  setOpenId(null)
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' && item.children) {
                  event.preventDefault()
                  clearTimers()
                  setOpenId(item.id)
                }
              }}
              className={cn(
                'velox-pressable flex h-10 w-full items-center justify-between rounded-[8px] px-3 text-left text-[14px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isOpen
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
            >
              <span>{item.label}</span>
              {item.children && <ReiconFrame icon={ChevronRight} />}
            </button>
          )
        })}
      </div>

      {activeParent?.children && (
        <div
          ref={submenuRef}
          role="menu"
          onPointerEnter={clearTimers}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault()
              clearTimers()
              setOpenId(null)
            }
          }}
          className="flex w-56 flex-col gap-1 rounded-[16px] bg-popover p-2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-150"
        >
          {activeParent.children.map((child) => (
            <button
              key={child.id}
              type="button"
              role="menuitem"
              onClick={() => {
                child.onSelect()
                setOpenId(null)
              }}
              className="velox-pressable flex h-10 w-full items-center rounded-[8px] px-3 text-left text-[14px] font-normal text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {child.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
