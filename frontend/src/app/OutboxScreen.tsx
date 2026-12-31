/**
 * Outbox screen (E2-S3): shows mutations waiting to sync, lets the user retry
 * failed items or flush everything manually.
 */

import { useState, useEffect } from 'react'
import { listOutboxItems, retryOutboxItem, flushOutbox, removeOutboxItem } from '../offline/Outbox'
import type { OutboxRecord } from '../offline/schema'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { formatDate } from '../lib/formatDate'
import { en } from '../i18n/en'

type Props = {
  onBack?: () => void
  onSynced?: () => void
}

/** Map error codes to friendly messages. */
function friendlyError(code: string | null | undefined): string {
  if (!code) return en.outbox.errors.generic
  const known = en.outbox.errors[code as keyof typeof en.outbox.errors]
  return typeof known === 'string' ? known : en.outbox.errors.generic
}

/** Back button shown in all states (standalone iOS PWA has no browser back). */
function BackHeader({ onBack }: { onBack?: () => void }) {
  if (!onBack) return null
  return (
    <Button variant="ghost" onClick={onBack} aria-label={en.outbox.back}>
      ← {en.outbox.back}
    </Button>
  )
}

export default function OutboxScreen({ onBack, onSynced }: Props) {
  const [items, setItems] = useState<OutboxRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)

  /** Load outbox items via promise callbacks (no synchronous setState in effect). */
  useEffect(() => {
    let cancelled = false
    listOutboxItems()
      .then((list) => {
        if (!cancelled) setItems(list)
      })
      .catch(() => {
        if (!cancelled) setError(en.outbox.loadFailed)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  /** Reload items after a retry/flush/delete action (called from event handlers). */
  async function reload() {
    try {
      const list = await listOutboxItems()
      setItems(list)
    } catch {
      setError(en.outbox.loadFailed)
    }
  }

  /** Retry a single item and flush. */
  async function handleRetry(clientMutationId: string) {
    try {
      setBusy(true)
      await retryOutboxItem(clientMutationId)
      const summary = await flushOutbox({ force: true })
      await reload()
      if (summary.applied + summary.replayed > 0 && onSynced) {
        onSynced()
      }
    } catch (err: unknown) {
      setError(en.outbox.flushFailed)
      console.error('Failed to retry outbox item:', err)
    } finally {
      setBusy(false)
    }
  }

  /** Flush all waiting items. */
  async function handleSyncAll() {
    try {
      setBusy(true)
      const summary = await flushOutbox({ force: true })
      await reload()
      if (summary.applied + summary.replayed > 0 && onSynced) {
        onSynced()
      }
    } catch (err: unknown) {
      setError(en.outbox.flushFailed)
      console.error('Failed to flush outbox:', err)
    } finally {
      setBusy(false)
    }
  }

  /** Delete an item from the outbox. */
  async function handleDelete(clientMutationId: string) {
    try {
      setBusy(true)
      await removeOutboxItem(clientMutationId)
      await reload()
    } catch (err: unknown) {
      setError(en.outbox.deleteFailed)
      console.error('Failed to delete outbox item:', err)
    } finally {
      setBusy(false)
      setConfirmingDeleteId(null)
    }
  }

  const firstFailedId = items.find((i) => i.status === 'failed')?.clientMutationId ?? null

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <BackHeader onBack={onBack} />
        <LoadingState message={en.outbox.loading} />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <BackHeader onBack={onBack} />
        <ErrorState
          message={error}
          onRetry={() => {
            setError(null)
            setReloadKey((k) => k + 1)
          }}
        />
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <BackHeader onBack={onBack} />
        <p className="text-text-muted">{en.outbox.empty}</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <BackHeader onBack={onBack} />

      <h2 className="m-0 text-xl font-bold">{en.outbox.title}</h2>

      <div className="flex flex-col gap-3">
        {items.map((item) => (
          <Card key={item.clientMutationId} className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1">
                <p className="font-bold">{item.name ?? en.outbox.types[item.type]}</p>
                <p className="text-sm text-text-muted">{en.outbox.types[item.type]}</p>
                {(() => {
                  const dateStr = item.scanTime ?? item.createdAt
                  if (!dateStr) return null
                  const formatted = formatDate(dateStr)
                  if (!formatted) return null
                  const template =
                    item.type === 'CREATE_FIND' || item.type === 'CREATE_EDITION_FIND'
                      ? en.outbox.scanTime
                      : en.outbox.createdTime
                  return (
                    <p className="text-sm text-text-muted">
                      {template.replace('{date}', formatted)}
                    </p>
                  )
                })()}
              </div>
              <div className="flex flex-col items-end gap-1">
                {item.status === 'pending' && (
                  <span className="text-sm text-text-muted">{en.outbox.statusPending}</span>
                )}
                {item.status === 'sending' && (
                  <span className="text-sm text-accent-text">{en.outbox.statusSending}</span>
                )}
                {item.status === 'failed' && (
                  <span className="text-sm font-bold text-danger">{en.outbox.statusFailed}</span>
                )}
              </div>
            </div>

            {item.error && <p className="text-sm text-danger">{friendlyError(item.error)}</p>}

            {item.status === 'failed' && item.clientMutationId !== firstFailedId && (
              <p className="text-sm text-text-muted">{en.outbox.resolveEarlierFirst}</p>
            )}

            {item.status === 'failed' && item.clientMutationId === firstFailedId && (
              <Button
                variant="secondary"
                onClick={() => void handleRetry(item.clientMutationId)}
                disabled={busy}
                loading={busy}
              >
                {en.outbox.retry}
              </Button>
            )}

            {!busy && confirmingDeleteId !== item.clientMutationId && (
              <Button
                variant="ghost"
                onClick={() => setConfirmingDeleteId(item.clientMutationId)}
                aria-label={`${en.outbox.delete} ${item.name ?? en.outbox.types[item.type]}`}
              >
                {en.outbox.delete}
              </Button>
            )}

            {confirmingDeleteId === item.clientMutationId && (
              <>
                <p className="text-sm text-text-muted">{en.outbox.deleteConfirm}</p>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => void handleDelete(item.clientMutationId)}
                    disabled={busy}
                    loading={busy}
                  >
                    {en.outbox.confirmDelete}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setConfirmingDeleteId(null)}
                    disabled={busy}
                  >
                    {en.outbox.cancelDelete}
                  </Button>
                </div>
              </>
            )}
          </Card>
        ))}
      </div>

      <Button
        variant="primary"
        onClick={() => void handleSyncAll()}
        disabled={busy || items.length === 0}
        loading={busy}
      >
        {en.outbox.syncAll}
      </Button>
    </div>
  )
}
