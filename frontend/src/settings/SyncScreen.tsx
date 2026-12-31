import { useState, useEffect } from 'react'
import type { SyncManager, SyncState } from '../offline/SyncManager'
import { formatDateTime } from '../lib/formatDate'
import { en } from '../i18n/en'
import { navigate } from '../app/router'
import SettingsRow from '../components/ui/SettingsRow'

type Props = {
  manager: SyncManager
}

export default function SyncScreen({ manager }: Props) {
  const [state, setState] = useState<SyncState>(() => manager.getState())

  useEffect(() => manager.subscribe(setState), [manager])

  const phaseText: Record<string, string> = {
    idle: en.sync.idle,
    syncing: en.sync.syncing,
    synced: en.sync.synced,
    offline: en.sync.offline,
    error: en.sync.error,
  }

  const formatted = state.lastSyncedAt ? formatDateTime(state.lastSyncedAt) : ''

  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-2xl font-bold text-accent-text">{en.sync.title}</h1>

      <div
        role="status"
        aria-live="polite"
        data-testid="sync-details"
        className="flex flex-col gap-2 rounded-lg border border-text/15 bg-card p-4 text-sm"
      >
        <p className="m-0 text-text-muted">{phaseText[state.phase]}</p>

        {formatted && (
          <p className="m-0 text-text-muted">{en.sync.lastSynced.replace('{date}', formatted)}</p>
        )}

        {state.memoryOnly && <p className="m-0 text-warning-text">{en.sync.memoryOnly}</p>}

        <button
          type="button"
          onClick={() => {
            void manager.syncNow()
          }}
          disabled={state.phase === 'syncing'}
          aria-busy={state.phase === 'syncing' || undefined}
          className="inline-flex min-h-11 self-start items-center justify-center rounded-lg border border-text/25 bg-canvas px-4 py-3 text-center text-text hover:bg-card disabled:opacity-50"
        >
          {state.phase === 'error' ? en.sync.retry : en.sync.syncNow}
        </button>
      </div>

      <div className="flex flex-col divide-y divide-text/10 rounded-lg bg-card">
        <SettingsRow label={en.me.outbox} chevron onClick={() => navigate('/outbox')} />
        <SettingsRow
          label={en.me.pendingScans}
          chevron
          onClick={() => navigate('/pending-scans')}
        />
      </div>
    </div>
  )
}
