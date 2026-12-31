import { useState, useEffect } from 'react'
import type { SyncManager, SyncState } from '../offline/SyncManager'
import { formatDate } from '../lib/formatDate'
import { en } from '../i18n/en'

type Props = {
  manager: SyncManager
}

export default function SyncStatus({ manager }: Props) {
  const [state, setState] = useState<SyncState>(() => manager.getState())

  useEffect(() => {
    return manager.subscribe(setState)
  }, [manager])

  const phaseText: Record<string, string> = {
    idle: en.sync.idle,
    syncing: en.sync.syncing,
    synced: en.sync.synced,
    offline: en.sync.offline,
    error: en.sync.error,
  }

  const formattedDate = state.lastSyncedAt ? formatDate(state.lastSyncedAt) : ''

  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-[480px] px-6 pt-2">
      <div className="flex flex-col gap-1 rounded-lg border border-text/15 bg-card p-3 text-sm">
        <p className="text-text-muted">{phaseText[state.phase]}</p>

        {formattedDate && (
          <p className="text-text-muted">{en.sync.lastSynced.replace('{date}', formattedDate)}</p>
        )}

        {state.memoryOnly && <p className="text-warning-text">{en.sync.memoryOnly}</p>}

        <button
          type="button"
          onClick={() => {
            void manager.syncNow()
          }}
          disabled={state.phase === 'syncing'}
          aria-busy={state.phase === 'syncing' || undefined}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-text/25 bg-canvas px-4 py-3 text-center text-text hover:bg-card disabled:opacity-50"
        >
          {state.phase === 'error' ? en.sync.retry : en.sync.syncNow}
        </button>
      </div>
    </div>
  )
}
