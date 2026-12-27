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
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="min-w-0">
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
