import { useEffect } from 'react'
import { toast } from 'sonner'
import { toMessage } from '@/lib/core/message'
import { checkForUpdate } from '@/lib/update/update-check'
import type { PendingUpdate, UpdateCheck } from '@/lib/update/update-check'

const TOAST_ID = 'app-update'

let pendingCheck: Promise<UpdateCheck> | undefined
let installing = false

function checkOnce(): Promise<UpdateCheck> {
  if (!pendingCheck) {
    pendingCheck = checkForUpdate()
  }
  return pendingCheck
}

function showProgress(version: string, ratio: number | null): void {
  toast(`Updating Velox ${version}`, {
    id: TOAST_ID,
    description: ratio === null ? 'Downloading the update' : `${Math.round(ratio * 100)}%`,
    duration: Infinity,
    // Sonner merges the toast with this id, so the offer's action and close button
    // survive into the progress state unless they are cleared here.
    action: undefined,
    closeButton: false,
  })
}

// The offer is also the retry surface, so a failed install puts it back with the reason.
function showOffer(update: PendingUpdate, failure: string | null): void {
  toast(`Velox ${update.version} is available`, {
    id: TOAST_ID,
    description:
      failure === null
        ? 'Installs in place. Your wallets, folders and PnL records stay as they are.'
        : `The update did not install. ${failure}`,
    action: {
      label: 'Install',
      onClick: (event) => {
        // Sonner dismisses a toast after an action unless the click is default-prevented.
        event.preventDefault()
        if (installing) return
        showProgress(update.version, null)
        void installUpdate(update)
      },
    },
    closeButton: true,
    duration: Infinity,
  })
}

async function installUpdate(update: PendingUpdate): Promise<void> {
  installing = true
  try {
    await update.install((ratio) => showProgress(update.version, ratio))
  } catch (error) {
    installing = false
    showOffer(update, toMessage(error))
  }
}

export function useAppUpdate(): void {
  useEffect(() => {
    let live = true

    const runCheck = () => {
      checkOnce()
        .then((result) => {
          if (!live || result.kind !== 'available') {
            return
          }

          const update = result.update
          showOffer(update, null)
        })
        .catch(() => {
          // A check that fails is not worth a toast; the next launch tries again.
        })
    }

    // Defer the updater check past first paint so startup CPU and IPC stay free.
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(runCheck, { timeout: 1500 })
      return () => {
        live = false
        window.cancelIdleCallback(idleId)
      }
    }

    const timerId = window.setTimeout(runCheck, 1500)
    return () => {
      live = false
      window.clearTimeout(timerId)
    }
  }, [])
}
