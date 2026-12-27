import { useEffect } from 'react'
import { RouterProvider } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { preloadAllRoutes } from '@/config/routes'
import { useAppUpdate } from '@/hooks/update/use-app-update'
import { openDb } from '@/lib/db/db'
import { router } from '@/router'

function App() {
  useAppUpdate()

  useEffect(() => {
    // Open IndexedDB in parallel with lazy route chunks so storage is warm
    // before the first page finishes mounting.
    void openDb().catch(() => {
      // Individual pages surface storage failures through their own reads.
    })

    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(() => preloadAllRoutes(), {
        timeout: 2000,
      })
      return () => window.cancelIdleCallback(idleId)
    }

    const timerId = window.setTimeout(() => preloadAllRoutes(), 800)
    return () => window.clearTimeout(timerId)
  }, [])

  return (
    <TooltipProvider>
      <RouterProvider router={router} />
      <Toaster position="top-center" />
    </TooltipProvider>
  )
}

export default App
