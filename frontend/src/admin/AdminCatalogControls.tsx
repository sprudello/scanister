import { useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { deleteEditionAdmin, getDeletedEditionsAdmin, restoreEditionAdmin } from '../api/catalog'
import type { DeletedEdition } from '../api/catalog'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { editionDisplayName } from '../catalog/editionDisplay'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'
import { notifyCatalogueMutation } from '../offline/SyncManager'

type DeleteEditionControlProps = {
  editionId: string
  editionName: string
  onDeleted: () => void
}

/**
 * Admin soft-delete control for an edition (E3-S5). Shows a secondary danger button
 * that opens an inline confirmation; confirming calls deleteEditionAdmin and then
 * onDeleted. Errors keep the confirmation open so the admin can retry.
 */
export function DeleteEditionControl({
  editionId,
  editionName,
  onDeleted,
}: DeleteEditionControlProps) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleDelete = async () => {
    setDeleting(true)
    setError(null)
    try {
      await deleteEditionAdmin(editionId)
      notifyCatalogueMutation()
      onDeleted()
    } catch (err: unknown) {
      const message =
        err instanceof ApiError && err.message ? err.message : en.catalogAdmin.deleteFailed
      setError(message)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {!confirming && (
        <Button
          variant="secondary"
          className="self-start text-danger"
          aria-label={`${en.catalogAdmin.deleteAction}: ${editionName}`}
          onClick={() => {
            setError(null)
            setConfirming(true)
          }}
        >
          {en.catalogAdmin.deleteAction}
        </Button>
      )}

      {confirming && (
        <Card className="flex flex-col gap-2">
          <p className="m-0 text-sm text-text-muted">{en.catalogAdmin.deleteConfirm}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="text-danger"
              loading={deleting}
              disabled={deleting}
              onClick={() => {
                void handleDelete()
              }}
            >
              {deleting ? en.catalogAdmin.deleting : en.catalogAdmin.deleteConfirmButton}
            </Button>
            <Button
              variant="ghost"
              disabled={deleting}
              onClick={() => {
                setError(null)
                setConfirming(false)
              }}
            >
              {en.catalogAdmin.cancel}
            </Button>
          </div>
          {error && (
            <p role="alert" className="m-0 text-sm text-danger">
              {error}
            </p>
          )}
        </Card>
      )}
    </div>
  )
}

type FetchResult = {
  key: number
  editions?: DeletedEdition[]
  error?: string
}

/**
 * Admin section listing all soft-deleted editions (E3-S5). Each row shows the edition
 * name, brand · flavour, deletion date and who deleted it. Restore is confirmed inline;
 * a successful restore reloads the list. Mobile-first with ≥44px tap targets.
 */
export function DeletedEditionsAdminSection() {
  const [reloadKey, setReloadKey] = useState(0)
  const [result, setResult] = useState<FetchResult | null>(null)

  // Restore interaction state: one open confirmation at a time, keyed by edition id.
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)

  const requestKey = reloadKey
  const loading = result === null || result.key !== requestKey

  useEffect(() => {
    let cancelled = false

    const fetchDeleted = async () => {
      try {
        const data = await getDeletedEditionsAdmin()
        if (!cancelled) {
          setResult({ key: requestKey, editions: data })
        }
      } catch {
        if (!cancelled) {
          setResult({ key: requestKey, error: en.catalogAdmin.recycleLoadFailed })
        }
      }
    }

    fetchDeleted()

    return () => {
      cancelled = true
    }
  }, [requestKey])

  const retry = () => {
    setResult(null)
    setReloadKey((k) => k + 1)
  }

  const handleRestore = async (edition: DeletedEdition) => {
    setRestoringId(edition.id)
    setRestoreError(null)
    try {
      await restoreEditionAdmin(edition.id)
      notifyCatalogueMutation()
      // Reload the list and clear the confirmation.
      setConfirmingId(null)
      setRestoreError(null)
      setResult(null)
      setReloadKey((k) => k + 1)
    } catch (err: unknown) {
      const message =
        err instanceof ApiError && err.message ? err.message : en.catalogAdmin.restoreFailed
      setRestoreError(message)
    } finally {
      setRestoringId(null)
    }
  }

  const editions = loading ? [] : (result?.editions ?? [])

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between">
        <Button variant="ghost" onClick={() => navigate('/admin')}>
          {en.catalogAdmin.recycleBack}
        </Button>
        <h1 className="text-2xl font-bold text-accent-text">{en.catalogAdmin.recycleTitle}</h1>
      </header>

      <Card className="flex flex-col gap-3" data-testid="deleted-editions-admin">
        {loading && <LoadingState message={en.catalogAdmin.recycleLoading} />}

        {!loading && result?.error && <ErrorState message={result.error} onRetry={retry} />}

        {!loading && !result?.error && editions.length === 0 && (
          <p className="m-0 text-sm text-text-muted">{en.catalogAdmin.recycleEmpty}</p>
        )}

        {!loading && !result?.error && editions.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {editions.map((edition) => {
              const isConfirming = confirmingId === edition.id
              const isRestoring = restoringId === edition.id
              const restoreBusy = restoringId !== null
              // A Standard edition shows its flavour name instead of "Standard" (E11-S3).
              const displayName = editionDisplayName(edition, edition.flavourName)

              return (
                <li key={edition.id}>
                  <Card className="flex flex-col gap-2">
                    <div className="font-bold">{displayName}</div>
                    <div className="text-sm text-text-muted">
                      {edition.brandName} · {edition.flavourName}
                    </div>
                    <div className="text-sm text-text-muted">
                      {en.catalogAdmin.deletedOn.replace('{date}', formatDate(edition.deletedAt))}
                    </div>
                    {edition.deletedByName !== null && (
                      <div className="text-sm text-text-muted">
                        {en.catalogAdmin.deletedBy.replace('{name}', edition.deletedByName)}
                      </div>
                    )}

                    {!isConfirming && (
                      <Button
                        variant="secondary"
                        className="self-start"
                        disabled={restoreBusy}
                        aria-label={en.catalogAdmin.restoreLabel.replace('{name}', displayName)}
                        onClick={() => {
                          setRestoreError(null)
                          setConfirmingId(edition.id)
                        }}
                      >
                        {en.catalogAdmin.restoreAction}
                      </Button>
                    )}

                    {isConfirming && (
                      <div className="flex flex-col gap-2">
                        <p className="m-0 text-sm text-text-muted">
                          {en.catalogAdmin.restoreConfirm}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            loading={isRestoring}
                            disabled={restoreBusy && !isRestoring}
                            aria-label={
                              isRestoring
                                ? en.catalogAdmin.restoring
                                : en.catalogAdmin.restoreConfirmLabel.replace('{name}', displayName)
                            }
                            onClick={() => {
                              void handleRestore(edition)
                            }}
                          >
                            {isRestoring
                              ? en.catalogAdmin.restoring
                              : en.catalogAdmin.restoreConfirmButton}
                          </Button>
                          <Button
                            variant="ghost"
                            disabled={restoreBusy}
                            onClick={() => {
                              setRestoreError(null)
                              setConfirmingId(null)
                            }}
                          >
                            {en.catalogAdmin.cancel}
                          </Button>
                        </div>
                      </div>
                    )}

                    {isConfirming && restoreError && (
                      <p role="alert" className="m-0 text-sm text-danger">
                        {restoreError}
                      </p>
                    )}
                  </Card>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
