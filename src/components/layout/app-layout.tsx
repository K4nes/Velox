import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { AppContextMenu } from './app-context-menu'
import { AppHeader } from './app-header'
import { AppSidebar } from './app-sidebar'

function RouteFallback() {
  return <div className="flex flex-1 flex-col gap-4 p-6" aria-busy="true" />
}

export function AppLayout() {
  const { pathname } = useLocation()

  return (
    <AppContextMenu>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset id="main-content" tabIndex={-1} className="min-w-0 outline-none">
          <AppHeader />
          <div key={pathname} className="animate-route-enter flex min-h-0 flex-1 flex-col">
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </AppContextMenu>
  )
}
