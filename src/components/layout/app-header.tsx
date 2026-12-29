import { useEffect } from 'react'
import { useMatches } from 'react-router-dom'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { HeaderRtt } from './header-rtt'

type RouteHandle = { title?: string }

export function AppHeader() {
  const title = useMatches()
    .map((match) => (match.handle as RouteHandle | undefined)?.title)
    .filter(Boolean)
    .at(-1)

  useEffect(() => {
    document.title = title ? `${title} — Velox` : 'Velox'
  }, [title])

  return (
    <header className="flex h-12 items-center gap-2 border-b px-3">
      <SidebarTrigger />
      <span className="truncate font-heading text-sm font-semibold">{title}</span>
      <div className="ml-auto flex items-center">
        <HeaderRtt />
      </div>
    </header>
  )
}
