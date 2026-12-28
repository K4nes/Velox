import { useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import type {
  HandoffLocationState,
  PortfolioActionHandoff,
} from '@/lib/navigation/handoff'
import { readPortfolioActionHandoff } from '@/lib/navigation/handoff'

type PortfolioHandoffOptions = {
  busy: boolean
  onReceive: (handoff: PortfolioActionHandoff) => void
  selectionReady?: boolean
  onApplySelection?: (selectedTokenKeys: string[]) => void
}

// A handoff from the portfolio action menu seeds the form once and then clears
// the history state, so a reload does not re-apply it. An in-flight run wins:
// the handoff waits for it rather than overwriting its scan.
export function usePortfolioHandoff({
  busy,
  onReceive,
  selectionReady,
  onApplySelection,
}: PortfolioHandoffOptions): void {
  const location = useLocation()
  const navigate = useNavigate()
  const pendingRef = useRef<string[]>([])

  const handoff = useMemo(
    () =>
      readPortfolioActionHandoff(
        (location.state as HandoffLocationState | null) ?? null
      ),
    [location.state]
  )

  useEffect(() => {
    if (handoff === null || busy) return
    onReceive(handoff)
    pendingRef.current = handoff.selectedTokenKeys
    void navigate(location.pathname, { replace: true, state: null })
  }, [handoff, busy, location.pathname, navigate, onReceive])

  useEffect(() => {
    if (!selectionReady || pendingRef.current.length === 0) return
    if (!onApplySelection) return
    const keys = pendingRef.current
    pendingRef.current = []
    onApplySelection(keys)
  }, [selectionReady, onApplySelection])
}
