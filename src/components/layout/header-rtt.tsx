import { useEffect, useSyncExternalStore, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  getRttSnapshot,
  probeActiveChainRtt,
  subscribeRtt,
} from '@/lib/chain/rtt-telemetry'
import type { RttSnapshot } from '@/lib/chain/rtt-telemetry'
import { cn } from '@/lib/utils'

const PROBE_INTERVAL_MS = 30_000

function toneFor(snap: RttSnapshot): string {
  if (snap.updatedAt === null) return 'text-muted-foreground'
  if (snap.fastestMs === null) {
    return snap.probing ? 'text-muted-foreground' : 'text-destructive'
  }
  if (snap.fastestMs < 60) return 'text-success'
  if (snap.fastestMs < 150) return 'text-warning'
  return 'text-destructive'
}

function transportFor(snap: RttSnapshot): { label: string; className: string } {
  if (snap.wsState === 'ws') {
    return { label: 'WS', className: 'text-success' }
  }
  if (snap.wsState === 'fallback') {
    return { label: 'WS Fallback', className: 'text-warning' }
  }
  return { label: 'HTTP', className: 'text-muted-foreground' }
}

export function HeaderRtt() {
  const snap = useSyncExternalStore(subscribeRtt, getRttSnapshot)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    void probeActiveChainRtt()
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      void probeActiveChainRtt()
    }, PROBE_INTERVAL_MS)
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'wallet-chain') {
        void probeActiveChainRtt()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      clearInterval(timer)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const transport = transportFor(snap)
  const rttText =
    snap.fastestMs !== null
      ? `${snap.fastestMs} ms`
      : snap.probing
        ? '…'
        : 'Offline'

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="RPC latency"
          className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-secondary px-2.5 text-[11px] font-medium tabular-nums hover:border-ring"
        >
          <span className="text-muted-foreground">{snap.shortName}</span>
          <span className="text-border" aria-hidden="true">
            ·
          </span>
          <span className={cn('font-mono font-semibold', toneFor(snap))}>
            {rttText}
          </span>
          <span
            className={cn(
              'rounded border px-1 py-0.5 text-[10px] font-semibold',
              transport.className
            )}
          >
            {transport.label}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2.5 p-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold">
            {snap.chainName} · RPC &amp; WS
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Re-ping"
            title="Re-ping"
            className="size-6"
            onClick={() => void probeActiveChainRtt(snap.chainSlug)}
            disabled={snap.probing}
          >
            <RefreshCw
              className={cn('size-3', snap.probing && 'animate-spin')}
            />
          </Button>
        </div>
        {snap.endpoints.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            No RPC configured for this chain.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {snap.endpoints.map((row, index) => (
              <li
                key={`${row.host}-${row.role}-${index}`}
                className="flex items-center justify-between gap-2 rounded-md bg-secondary px-2.5 py-1.5"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="text-[11px] font-semibold">{row.label}</span>
                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                    {row.host}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="rounded border px-1 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {row.role}
                  </span>
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      row.ok ? 'text-foreground' : 'text-destructive'
                    )}
                  >
                    {row.rttMs !== null ? `${row.rttMs} ms` : 'Err'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
