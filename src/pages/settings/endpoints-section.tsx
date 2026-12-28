import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { chainBySlug, chains } from '@/config/chains'
import { IntentActions, IntentSurface } from '@/components/motion/intent-surface'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { Credential, Endpoint, RpcProvider } from '@/lib/chain/connections'
import {
  endpointAcceptsKey,
  endpointTemplate,
  hasUsableCredentials,
  providerChains,
} from '@/lib/chain/connections'

type EndpointsSectionProps = {
  provider: RpcProvider
  endpoints: Endpoint[]
  credentials: Credential[]
  busy: Set<string>
  onPatch: (update: (endpoints: Endpoint[]) => Endpoint[]) => void
}

export function EndpointsSection({
  provider,
  endpoints,
  credentials,
  busy,
  onPatch,
}: EndpointsSectionProps) {
  const [open, setOpen] = useState(false)
  const covered = new Set(endpoints.map((endpoint) => endpoint.chain))
  const known = providerChains(provider)
  const uncovered = chains.filter(
    (chain) =>
      !covered.has(chain.slug) && (known.size === 0 || known.has(chain.slug))
  )
  const hasKey = hasUsableCredentials(credentials)

  function addEndpoint(chain: Endpoint['chain']) {
    onPatch((list) => [
      ...list,
      {
        id: crypto.randomUUID(),
        chain,
        url: endpointTemplate(provider, chain),
        probe: null,
      },
    ])
    setOpen(false)
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= endpoints.length) {
      return
    }
    onPatch((list) => {
      if (to < 0 || to >= list.length) {
        return list
      }
      const next = [...list]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="text-[13px] font-semibold">Endpoints</h3>
        <Badge variant="secondary">{endpoints.length}</Badge>
      </div>

      {endpoints.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No endpoints yet. Add one per chain you use.
        </p>
      ) : (
        <div className="divide-y overflow-hidden rounded-lg border">
          {endpoints.map((endpoint, index) => {
            const label = chainBySlug(endpoint.chain)?.name ?? endpoint.chain
            const needsKey = endpointAcceptsKey(endpoint, provider) && !hasKey
            const template = endpointTemplate(provider, endpoint.chain)

            return (
              <IntentSurface
                key={endpoint.id}
                className="velox-intent-surface flex h-11 items-center gap-2 px-2"
              >
                <span className="w-[140px] shrink-0 truncate text-[11px] font-medium">
                  {label}
                </span>
                <span
                  className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
                  title={template.replace('{key}', '••••')}
                >
                  {template.replace('{key}', '••••')}
                </span>
                <EndpointLatency
                  endpoint={endpoint}
                  needsKey={needsKey}
                  busy={busy.has(`endpoint:${endpoint.id}`)}
                />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${label} endpoint`}
                      onClick={() =>
                        onPatch((list) =>
                          list.filter((entry) => entry.id !== endpoint.id)
                        )
                      }
                      className="text-muted-foreground"
                    >
                      <X />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Remove endpoint</TooltipContent>
                </Tooltip>
                <IntentActions className="flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Move ${label} endpoint up`}
                    title={`Move ${label} endpoint up`}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                    className="text-muted-foreground"
                  >
                    <span aria-hidden className="text-[13px] leading-none">
                      ↑
                    </span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Move ${label} endpoint down`}
                    title={`Move ${label} endpoint down`}
                    disabled={index === endpoints.length - 1}
                    onClick={() => move(index, index + 1)}
                    className="text-muted-foreground"
                  >
                    <span aria-hidden className="text-[13px] leading-none">
                      ↓
                    </span>
                  </Button>
                </IntentActions>
              </IntentSurface>
            )
          })}
        </div>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-full border-dashed">
            <Plus />
            Add endpoint
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-56 p-1.5">
          {uncovered.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              Every supported chain already has an endpoint.
            </p>
          ) : (
            <div className="flex flex-col">
              {uncovered.map((chain) => (
                <Button
                  key={chain.slug}
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => addEndpoint(chain.slug)}
                >
                  {chain.name}
                </Button>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </section>
  )
}

type EndpointLatencyProps = {
  endpoint: Endpoint
  needsKey: boolean
  busy: boolean
}

function EndpointLatency({ endpoint, needsKey, busy }: EndpointLatencyProps) {
  if (needsKey) {
    return (
      <span className="w-20 shrink-0 text-right text-[11px] text-muted-foreground">
        Needs a key
      </span>
    )
  }

  if (busy) {
    return (
      <span className="flex w-20 shrink-0 justify-end">
        <Spinner className="size-3 text-muted-foreground" />
      </span>
    )
  }

  const probe = endpoint.probe
  if (probe === null) {
    return (
      <span className="w-20 shrink-0 text-right font-mono text-[11px] text-muted-foreground">
        —
      </span>
    )
  }

  if (probe.status === 'ok') {
    return (
      <span
        title={`Checked ${new Date(probe.at).toLocaleString()}`}
        className="w-20 shrink-0 text-end font-mono text-[11px] text-success"
      >
        {probe.latencyMs} ms
      </span>
    )
  }

  const timeout = /tim(?:ed)?\s*out|no answer/i.test(probe.error)
  return (
    <span className="flex w-20 shrink-0 justify-end">
      <Badge
        variant="destructive"
        title={`${probe.error} (checked ${new Date(probe.at).toLocaleString()})`}
        className="shrink-0 text-[11px]"
      >
        {timeout ? 'Timeout' : 'Failed'}
      </Badge>
    </span>
  )
}
