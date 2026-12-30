import { useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { getMerges, undoMerge } from '../api/catalog'
import type { MergeRecord } from '../api/catalog'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import { editionDisplayNameFromParts } from './editionDisplay'
import { formatDate } from '../lib/formatDate'
import { notifyCatalogueMutation } from '../offline/SyncManager'

type Props = {
  editionId: string
  refreshKey?: number
  onUndone?: () => void
  /** Flavour name used to display Standard editions by their flavour name (E11-S3). */
  flavourName?: string
}

type FetchResult = {
  key: string
  merges?: MergeRecord[]
  error?: string
}

/** True when the merge row involves this edition (source, target or canonical). */
function isRelevant(merge: MergeRecord, editionId: string): boolean {
  return (
    merge.sourceEditionId === editionId ||
    merge.targetEditionId === editionId ||
    merge.canonicalEditionId === editionId
  )
}

/**
 * Merge history for an edition (E3-S4). Fetches all recorded merges, keeps the
 * server order (newest first) and shows only rows relevant to this edition.
 * Active, undoable merges can be undone inline with a confirmation step.
 * Mobile-first with ≥44px tap targets.
 */
export default function MergeHistory({ editionId, refreshKey, onUndone, flavourName }: Props) {
  const [reloadKey, setReloadKey] = useState(0)
  const [result, setResult] = useState<FetchResult | null>(null)

  // Undo interaction state: one open confirmation at a time, keyed by merge id.
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [undoingId, setUndoingId] = useState<string | null>(null)
  const [undoError, setUndoError] = useState<string | null>(null)

  const requestKey = `${editionId}:${refreshKey ?? 0}:${reloadKey}`
  const loading = result === null || result.key !== requestKey

  useEffect(() => {
    let cancelled = false

    const fetchMerges = async () => {
      try {
        const data = await getMerges()
        if (!cancelled) {
          setResult({ key: requestKey, merges: data })
        }
      } catch {
        if (!cancelled) {
          setResult({ key: requestKey, error: en.merge.historyLoadFailed })
        }
      }
    }

    fetchMerges()

    return () => {
      cancelled = true
    }
  }, [requestKey, editionId])

  const retry = () => {
    setResult(null)
    setReloadKey((k) => k + 1)
  }

  const handleUndo = async (merge: MergeRecord) => {
    setUndoingId(merge.id)
    setUndoError(null)
    try {
      await undoMerge(merge.id)
      notifyCatalogueMutation()
      // Refresh this list on its own and let the parent reload its detail view.
      setConfirmingId(null)
      setUndoError(null)
      setResult(null)
      setReloadKey((k) => k + 1)
      onUndone?.()
    } catch (err: unknown) {
      const message =
        err instanceof ApiError && err.message ? err.message : en.merge.historyUndoFailed
      setUndoError(message)
    } finally {
      setUndoingId(null)
    }
  }

  const merges = loading ? [] : (result?.merges ?? []).filter((m) => isRelevant(m, editionId))

  return (
    <Card className="flex flex-col gap-2" data-testid="merge-history">
      <h3 className="m-0 text-base font-bold">{en.merge.historyTitle}</h3>

      {loading && <LoadingState message={en.merge.historyLoading} />}

      {!loading && result?.error && <ErrorState message={result.error} onRetry={retry} />}

      {!loading && !result?.error && merges.length === 0 && (
        <p className="m-0 text-sm text-text-muted">{en.merge.historyEmpty}</p>
      )}

      {!loading && !result?.error && merges.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {merges.map((merge) => {
            const undone = merge.undoneAt !== null
            const active = !undone
            const undoable = active && merge.undoable === true
            const isConfirming = confirmingId === merge.id
            const isUndoing = undoingId === merge.id
            const undoBusy = undoingId !== null

            // Display names: a Standard edition shows the flavour name; a Special
            // (or missing/unknown type) keeps its own name.
            const sourceName = editionDisplayNameFromParts(
              merge.sourceEditionName,
              merge.sourceEditionType,
              flavourName,
            )
            const targetName = editionDisplayNameFromParts(
              merge.targetEditionName,
              merge.targetEditionType,
              flavourName,
            )

            return (
              <li
                key={merge.id}
                className="flex flex-col gap-1 border-b border-text/10 pb-2 last:border-b-0"
              >
                <div
                  className="text-sm"
                  aria-label={`${sourceName} ${en.merge.historyMergedInto} ${targetName}`}
                >
                  <span className="font-bold">{sourceName}</span> <span aria-hidden="true">→</span>{' '}
                  <span className="font-bold">{targetName}</span>
                </div>
                <div className="text-sm text-text-muted">
                  {en.merge.historyMergedBy
                    .replace('{name}', merge.mergedByName)
                    .replace('{date}', formatDate(merge.mergedAt))}
                </div>
                <div className="text-sm">
                  {undone && merge.undoneAt ? (
                    <span className="text-text-muted">
                      {en.merge.historyUndone.replace('{date}', formatDate(merge.undoneAt))}
                    </span>
                  ) : (
                    <span>{en.merge.historyActive}</span>
                  )}
                </div>

                {active && undoable && !isConfirming && (
                  <Button
                    variant="secondary"
                    className="self-start text-red-400"
                    disabled={undoBusy}
                    aria-label={`${en.merge.historyUndoLabel.replace('{source}', sourceName).replace('{target}', targetName)}`}
                    onClick={() => {
                      setUndoError(null)
                      setConfirmingId(merge.id)
                    }}
                  >
                    {en.merge.historyUndo}
                  </Button>
                )}

                {active && undoable && isConfirming && (
                  <div className="flex flex-col gap-2">
                    <p className="m-0 text-sm text-text-muted">{en.merge.historyUndoConfirm}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        className="text-red-400"
                        loading={isUndoing}
                        disabled={undoBusy && !isUndoing}
                        aria-label={`${en.merge.historyConfirmUndoLabel.replace('{source}', sourceName).replace('{target}', targetName)}`}
                        onClick={() => {
                          void handleUndo(merge)
                        }}
                      >
                        {isUndoing ? en.merge.historyUndoing : en.merge.historyConfirmUndo}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={undoBusy}
                        onClick={() => {
                          setUndoError(null)
                          setConfirmingId(null)
                        }}
                      >
                        {en.merge.historyCancelling}
                      </Button>
                    </div>
                  </div>
                )}

                {active && !undoable && (
                  <p className="m-0 text-sm text-text-muted">{en.merge.historyNotUndoableHint}</p>
                )}

                {isConfirming && undoError && (
                  <p role="alert" className="m-0 text-sm text-red-400">
                    {undoError}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
