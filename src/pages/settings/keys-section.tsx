import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Copy, Eye, EyeOff, Plus, Trash2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { IntentActions, IntentSurface } from '@/components/motion/intent-surface'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { Credential } from '@/lib/chain/connections'
import type { ProbeResult } from '@/lib/chain/connection-probes'
import { writeClipboardText } from '@/lib/clipboard/clipboard'

type KeysSectionProps = {
  testable: boolean
  connectionName: string
  credentials: Credential[]
  autoFallback: boolean
  probes: Record<string, { value: string; result: ProbeResult }>
  busy: Set<string>
  onPatch: (update: (credentials: Credential[]) => Credential[]) => void
  onValueChange: (credentialId: string, value: string) => void
  onAutoFallback: (value: boolean) => void
  onTest: (credential: Credential) => void
}

export function KeysSection({
  testable,
  connectionName,
  credentials,
  autoFallback,
  probes,
  busy,
  onPatch,
  onValueChange,
  onAutoFallback,
  onTest,
}: KeysSectionProps) {
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  const [focusedId, setFocusedId] = useState<string | null>(null)
  // Pressing the index arms dragging and the drag handlers clear it, so a drag
  // inside the key input still selects text.
  const [armedId, setArmedId] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const inputs = useRef(new Map<string, HTMLInputElement>())

  useEffect(() => {
    if (focusId === null) {
      return
    }
    const input = inputs.current.get(focusId)
    if (input === undefined) {
      return
    }
    input.focus()
    input.select()
    setFocusId(null)
  }, [focusId, credentials])

  function addKey() {
    const id = crypto.randomUUID()
    onPatch((list) => [...list, { id, value: '' }])
    setFocusId(id)
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= credentials.length) {
      return
    }
    onPatch((list) => {
      const next = [...list]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  function toggleReveal(id: string) {
    setRevealed((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  function replaceKey(id: string) {
    setRevealed((current) => new Set(current).add(id))
    setFocusedId(id)
    setFocusId(id)
  }

  async function copy(credential: Credential, label: string) {
    try {
      await writeClipboardText(credential.value)
      toast.success(`${label} copied`)
    } catch {
      toast.error('Could not copy to the clipboard')
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 className="text-[13px] font-semibold">API keys</h3>
          <Badge variant="secondary">{credentials.length}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <label
                htmlFor="auto-fallback"
                className="cursor-pointer text-[11px] font-medium text-muted-foreground"
              >
                Auto-fallback
              </label>
            </TooltipTrigger>
            <TooltipContent>
              Use the next key when one is rejected or rate-limited
            </TooltipContent>
          </Tooltip>
          <Switch
            id="auto-fallback"
            aria-label="Auto-fallback"
            checked={autoFallback}
            onCheckedChange={onAutoFallback}
          />
        </div>
      </div>

      {credentials.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No keys yet. Add one to start using {connectionName}.
        </p>
      ) : (
        <div className="divide-y overflow-hidden rounded-lg border">
          {credentials.map((credential, index) => {
            const label = `Key ${index + 1}`
            const entry = probes[credential.id]
            const probe =
              entry !== undefined && entry.value === credential.value.trim()
                ? entry.result
                : undefined
            const busyWithProbe = busy.has(`key:${credential.id}`)
            const visible =
              revealed.has(credential.id) || focusedId === credential.id
            const failed = probe !== undefined && !probe.ok

            return (
              <IntentSurface
                key={credential.id}
                draggable={armedId === credential.id}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', String(index))
                  setDraggingId(credential.id)
                }}
                onDragEnd={() => {
                  setArmedId(null)
                  setDraggingId(null)
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const from = Number.parseInt(
                    event.dataTransfer.getData('text/plain'),
                    10
                  )
                  setDraggingId(null)
                  setArmedId(null)
                  if (Number.isInteger(from)) {
                    move(from, index)
                  }
                }}
                className={cn(
                  'velox-intent-surface flex h-11 items-center gap-2 px-2',
                  draggingId === credential.id && 'opacity-60'
                )}
              >
                <span
                  title="Drag to reorder"
                  onMouseDown={() => setArmedId(credential.id)}
                  onMouseUp={() => setArmedId(null)}
                  className="w-5 shrink-0 cursor-grab select-none font-mono text-[11px] text-muted-foreground tabular-nums active:cursor-grabbing"
                >
                  {String(index + 1).padStart(2, '0')}
                </span>

                <div className="flex w-[112px] shrink-0 items-center gap-1.5">
                  <span className="truncate text-xs font-medium">{label}</span>
                  {index === 0 && !autoFallback ? (
                    <Badge className="h-5 px-1.5 text-[11px]">Selected</Badge>
                  ) : null}
                </div>

                <Input
                  ref={(node) => {
                    if (node === null) {
                      inputs.current.delete(credential.id)
                    } else {
                      inputs.current.set(credential.id, node)
                    }
                  }}
                  type="text"
                  value={
                    visible ? credential.value : maskValue(credential.value)
                  }
                  onFocus={() => setFocusedId(credential.id)}
                  onBlur={() => setFocusedId(null)}
                  onChange={(event) =>
                    onValueChange(credential.id, event.target.value)
                  }
                  aria-label={`${label} value`}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  className="h-8 min-w-0 flex-1 font-mono text-xs"
                />

                {probe === undefined ? null : probe.ok ? (
                  <ProbeBadge probe={probe} />
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    <Badge
                      variant="destructive"
                      title={probe.error}
                      className="shrink-0 text-[11px]"
                    >
                      {failedProbeLabel(probe)}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="px-1.5 text-[11px] text-muted-foreground"
                      onClick={() => replaceKey(credential.id)}
                    >
                      Replace key
                    </Button>
                    {testable ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="px-1.5 text-[11px]"
                        disabled={
                          busyWithProbe || credential.value.trim() === ''
                        }
                        onClick={() => onTest(credential)}
                      >
                        Retest
                      </Button>
                    ) : null}
                  </div>
                )}

                <div className="flex shrink-0 items-center gap-0.5">
                  {testable && !failed ? (
                    <RowAction
                      label={`Test ${label}`}
                      disabled={
                        busyWithProbe || credential.value.trim() === ''
                      }
                      onClick={() => onTest(credential)}
                    >
                      {busyWithProbe ? <Spinner className="size-3" /> : <Zap />}
                    </RowAction>
                  ) : null}
                  <RowAction
                    label={visible ? `Hide ${label}` : `Reveal ${label}`}
                    onClick={() => toggleReveal(credential.id)}
                  >
                    {visible ? <EyeOff /> : <Eye />}
                  </RowAction>
                  <RowAction
                    label={`Copy ${label}`}
                    onClick={() => void copy(credential, label)}
                  >
                    <Copy />
                  </RowAction>
                  <RowAction
                    label={`Remove ${label}`}
                    onClick={() =>
                      onPatch((list) =>
                        list.filter((entry) => entry.id !== credential.id)
                      )
                    }
                  >
                    <Trash2 />
                  </RowAction>
                </div>

                <IntentActions className="flex shrink-0 items-center gap-0.5">
                  <RowAction
                    label={`Move ${label} up`}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <span aria-hidden className="text-[13px] leading-none">
                      ↑
                    </span>
                  </RowAction>
                  <RowAction
                    label={`Move ${label} down`}
                    disabled={index === credentials.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <span aria-hidden className="text-[13px] leading-none">
                      ↓
                    </span>
                  </RowAction>
                </IntentActions>
              </IntentSurface>
            )
          })}
        </div>
      )}

      <Button
        variant="outline"
        className="w-full border-dashed"
        onClick={addKey}
      >
        <Plus />
        Add key
      </Button>
    </section>
  )
}

type RowActionProps = {
  label: string
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}

function RowAction({ label, onClick, disabled = false, children }: RowActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className="text-muted-foreground"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function maskValue(value: string): string {
  const trimmed = value.trim()
  if (trimmed === '') {
    return ''
  }
  // Four characters or fewer are the whole secret, so mask all of it.
  if (trimmed.length <= 4) {
    return '••••'
  }
  if (trimmed.length <= 10) {
    return `••••${trimmed.slice(-4)}`
  }
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`
}

function failedProbeLabel(probe: Extract<ProbeResult, { ok: false }>): string {
  if (probe.status === 401 || probe.status === 403) {
    return `Rejected · ${probe.status}`
  }
  if (probe.status === null && /tim(?:ed)?\s*out|no answer/i.test(probe.error)) {
    return 'Timeout'
  }
  return probe.status === null || probe.status < 400
    ? 'Failed'
    : `Failed · ${probe.status}`
}

function ProbeBadge({
  probe,
}: {
  probe: Extract<ProbeResult, { ok: true }>
}) {
  if (probe.warning !== null) {
    return (
      <Badge
        variant="outline"
        title={probe.detail}
        className="shrink-0 border-warning/40 bg-warning/10 text-[11px] text-warning"
      >
        Rate limited
      </Badge>
    )
  }

  return (
    <Badge
      variant="outline"
      title={probe.warning ?? probe.detail}
      className="shrink-0 border-success/30 bg-success/10 font-mono text-[11px] text-success"
    >
      {probe.latencyMs} ms
    </Badge>
  )
}
