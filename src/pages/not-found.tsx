import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'

export function NotFoundPage() {
  const { pathname } = useLocation()

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md w-full rounded-xl bg-card p-8 text-center ring-1 ring-foreground/10">
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-border" aria-hidden />
          <span
            className="font-mono text-[13px] font-semibold tracking-[0.3em] text-muted-foreground"
            style={{ fontFamily: "'Geist Mono', 'Geist Mono Variable', monospace" }}
          >
            404
          </span>
          <span className="h-px flex-1 bg-border" aria-hidden />
        </div>
        <p className="mt-4 text-[13px] font-semibold">Page not found</p>
        <code
          className="mt-2 inline-block max-w-full truncate rounded-md bg-muted px-2 py-1 font-mono text-xs text-muted-foreground"
          style={{ fontFamily: "'Geist Mono', 'Geist Mono Variable', monospace" }}
        >
          {pathname}
        </code>
        <div className="mt-6 flex justify-center">
          <Button asChild>
            <Link to="/mint/tasks">Go to Tasks</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
