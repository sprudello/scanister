/**
 * Pending banner (E2-S7): shows a summary of offline-saved items waiting to sync.
 * Subscribes to outbox and pending scan changes, refreshes counts on events,
 * and navigates to the appropriate screen when clicked.
 */

import { useState, useEffect, useRef } from 'react'
import { listOutboxItems, OUTBOX_CHANGED_EVENT } from '../offline/Outbox'
import { listPendingScans, PENDING_SCANS_CHANGED_EVENT } from '../offline/PendingScans'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { navigate } from './router'
import { en } from '../i18n/en'

export default function PendingBanner({ active = true }: { active?: boolean }) {
  const [outboxCount, setOutboxCount] = useState(0)
  const [scansCount, setScansCount] = useState(0)
  // Monotonic request id so only the latest refresh applies its counts.
  const requestIdRef = useRef(0)

  useEffect(() => {
    let cancelled = false

    /** Refresh both counts from the stores. */
    async function refresh(): Promise<void> {
      const requestId = ++requestIdRef.current
      try {
        const [outboxItems, pendingScans] = await Promise.all([
          listOutboxItems().catch(() => []),
          listPendingScans().catch(() => []),
        ])
        if (cancelled || requestId !== requestIdRef.current) return
        setOutboxCount(outboxItems.length)
        setScansCount(pendingScans.length)
      } catch {
        // Errors are swallowed; counts stay at their previous values.
      }
    }

    // Initial load.
    void refresh()

    // Subscribe to all relevant events.
    const handleOutboxChanged = () => void refresh()
    const handlePendingScansChanged = () => void refresh()
    const handleCatalogueUpdated = () => void refresh()
    const handleOnline = () => void refresh()
    const handleOffline = () => void refresh()
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refresh()
      }
    }

    window.addEventListener(OUTBOX_CHANGED_EVENT, handleOutboxChanged)
    window.addEventListener(PENDING_SCANS_CHANGED_EVENT, handlePendingScansChanged)
    window.addEventListener(CATALOGUE_UPDATED_EVENT, handleCatalogueUpdated)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      cancelled = true
      window.removeEventListener(OUTBOX_CHANGED_EVENT, handleOutboxChanged)
      window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, handlePendingScansChanged)
      window.removeEventListener(CATALOGUE_UPDATED_EVENT, handleCatalogueUpdated)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  // Hooks always run above; only the render is gated by `active`.
  if (!active) {
    return null
  }

  const total = outboxCount + scansCount
  if (total === 0) {
    return null
  }

  /** Navigate to the appropriate screen based on what is waiting. */
  function handleClick(): void {
    if (outboxCount > 0) {
      navigate('/outbox')
    } else {
      navigate('/pending-scans')
    }
  }

  return (
    <div className="mx-auto max-w-[480px] px-6 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-warning-text">
        <span role="status">
          {en.pending.waitingForNetwork.replace('{count}', String(total))}{' '}
          <span className="text-xs">
            {en.pending.outboxCount.replace('{count}', String(outboxCount))} ·{' '}
            {en.pending.scansCount.replace('{count}', String(scansCount))}
          </span>
        </span>
        <button
          type="button"
          onClick={handleClick}
          className="min-h-11 rounded-lg border border-yellow-500/30 bg-transparent px-4 py-2 text-center text-warning-text hover:bg-yellow-500/20"
        >
          {en.pending.viewWaiting}
        </button>
      </div>
    </div>
  )
}
