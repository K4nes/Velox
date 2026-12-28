import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { WheelEvent } from 'react'
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { IntentActions, IntentSurface } from '@/components/motion/intent-surface'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

import type { TaskListItem, TaskStatus } from '@/lib/mint/mint-task'

type TaskListProps = {
  items: TaskListItem[]
  activeId: string | null
  busyIds?: string[]
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onAdd: () => void
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  idle: 'not running',
  running: 'running',
  failed: 'failed',
}

export function TaskList({ items, activeId, busyIds, onSelect, onClose, onAdd }: TaskListProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<number | 'last' | null>(null)
  const focused = useRef<{ id: string; index: number } | null>(null)
  const [scrollState, setScrollState] = useState({ left: false, right: false })

  const rows = useMemo(
    () =>
      items.map((item, index) => ({
        item,
        position: `, task ${index + 1} of ${items.length}`,
      })),
    [items]
  )
  const busyCount = items.filter((item) => busyIds?.includes(item.id)).length

  const updateScrollState = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setScrollState((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    )
  }, [])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    updateScrollState()
    const observer = new ResizeObserver(updateScrollState)
    observer.observe(el)
    return () => observer.disconnect()
  }, [rows.length, updateScrollState])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    const activeButton = el.querySelector<HTMLButtonElement>('[data-state="active"]')
    activeButton?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    updateScrollState()
  }, [activeId, rows.length, updateScrollState])

  useLayoutEffect(() => {
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[data-task-select]')
    const present = buttons ? Array.from(buttons) : []

    const focusRow = (index: number) => {
      const row = present[Math.min(index, present.length - 1)]
      if (!row) {
        addRef.current?.focus()
        focused.current = null
        return
      }
      row.focus()
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }

    const target = pendingFocus.current
    if (target !== null) {
      pendingFocus.current = null
      focusRow(target === 'last' ? present.length - 1 : target)
      return
    }

    // A renamed row can unmount while focused: move focus to its neighbour
    // instead of letting it fall back to <body>.
    const previous = focused.current
    if (!previous) return
    if (present.some((row) => row.dataset.taskId === previous.id)) return
    focusRow(previous.index)
  }, [rows])

  function closeAt(index: number) {
    pendingFocus.current = index
    onClose(rows[index].item.id)
  }

  function scrollTabs(direction: -1 | 1) {
    const el = listRef.current
    if (!el) return
    const step = Math.max(180, Math.floor(el.clientWidth * 0.6))
    el.scrollBy({ left: direction * step, behavior: 'smooth' })
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    const el = listRef.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault()
      el.scrollLeft += event.deltaY
    }
  }

  const hasOverflow = scrollState.left || scrollState.right

  return (
    <Card className="shrink-0 flex-row items-center gap-2 px-4 py-2">
      <h2 className="sr-only">Tasks</h2>

      <Tabs
        value={activeId ?? undefined}
        onValueChange={onSelect}
        className="min-w-0 flex-1"
      >
        <TabsList
          ref={listRef}
          onScroll={updateScrollState}
          onWheel={handleWheel}
          className="h-8 w-full justify-start gap-1.5 overflow-x-auto overflow-y-hidden bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {rows.map(({ item, position }, index) => {
            const selected = item.id === activeId
            const busy = busyIds?.includes(item.id) ?? false
            const status = busy ? 'running' : item.status
            return (
              <IntentSurface
                key={item.id}
                active={selected}
                className="relative inline-flex h-full shrink-0 items-center"
              >
                <TabsTrigger
                  value={item.id}
                  data-task-select
                  data-task-id={item.id}
                  aria-keyshortcuts="Delete"
                  onFocus={() => {
                    focused.current = { id: item.id, index }
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Delete') return
                    if (busyIds?.includes(item.id)) return
                    event.preventDefault()
                    closeAt(index)
                  }}
                  className="bg-muted/50 border-border/60 h-8 max-w-[200px] flex-none gap-1.5 rounded-lg border px-3 pr-7 text-xs font-medium text-muted-foreground after:hidden hover:bg-muted hover:text-foreground data-active:border-foreground/25 data-active:bg-background data-active:text-foreground data-active:shadow-xs dark:data-active:border-foreground/25 dark:data-active:bg-background"
                >
                  {busy ? (
                    <Spinner aria-hidden className="size-3 shrink-0" />
                  ) : null}
                  <span className="truncate" title={item.label}>
                    {item.label}
                  </span>
                  <span className="sr-only">{position}</span>
                  <span className="sr-only">{STATUS_LABEL[status]}</span>
                </TabsTrigger>
                <IntentActions className="absolute top-1/2 right-1 -translate-y-1/2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => closeAt(index)}
                    disabled={busy}
                    aria-label={`Close ${item.label}${position}`}
                    className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive size-5 rounded-md"
                  >
                    <X />
                  </Button>
                </IntentActions>
              </IntentSurface>
            )
          })}
        </TabsList>
      </Tabs>

      {hasOverflow ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => scrollTabs(-1)}
            disabled={!scrollState.left}
            aria-label="Scroll tasks left"
          >
            <ChevronLeft />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => scrollTabs(1)}
            disabled={!scrollState.right}
            aria-label="Scroll tasks right"
          >
            <ChevronRight />
          </Button>
        </div>
      ) : null}

      <Button
        ref={addRef}
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => {
          pendingFocus.current = 'last'
          onAdd()
        }}
        aria-label="New task"
        className="h-8 rounded-lg px-2.5 text-xs"
      >
        <Plus />
        New task
      </Button>

      <p role="status" className="sr-only">
        {items.length === 1 ? '1 task' : `${items.length} tasks`}
        {busyCount > 0 ? ` · ${busyCount} running` : ''}
      </p>
    </Card>
  )
}
