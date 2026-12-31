import { useEffect, useRef, useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { wipeAllData, WIPE_CONFIRMATION_PHRASE } from '../api/admin'
import { ApiError } from '../api/client'
import { isNetworkError, userFacingError } from '../lib/errors'
import { getCatalogueStore } from '../offline/CatalogueStore'
import { clearPendingScans } from '../offline/PendingScans'
import { dispatchOutboxChanged } from '../offline/Outbox'

/**
 * Admin danger-zone section (E9-S3): triple confirmation (open panel, type the
 * exact phrase, final confirm) before wiping all data except user data.
 * On success the local cached catalogue/outbox/pending scans are cleared so a
 * stale pending outbox cannot re-create wiped data, then dispatchOutboxChanged()
 * triggers a resync (SyncManager and catalogue screens listen to that event).
 */
export default function AdminWipeData() {
  const [open, setOpen] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [wiping, setWiping] = useState(false)
  const [success, setSuccess] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (open) {
      inputRef.current?.focus()
    }
  }, [open])

  const matches = phrase === WIPE_CONFIRMATION_PHRASE

  const closePanel = () => {
    setOpen(false)
    setPhrase('')
    setError(null)
  }

  const clearLocalData = async () => {
    // Best-effort: local clear failures must not hide a successful server wipe.
    await Promise.allSettled([
      getCatalogueStore()
        .then((store) => store.clearAll())
        .catch(() => {
          // Non-critical: the store may be unavailable.
        }),
      clearPendingScans().catch(() => {
        // Non-critical: pending scans are cleared best-effort.
      }),
    ])
    dispatchOutboxChanged()
  }

  const handleWipe = async () => {
    if (!matches || wiping) {
      return
    }
    setWiping(true)
    setError(null)
    try {
      await wipeAllData(WIPE_CONFIRMATION_PHRASE)
      await clearLocalData()
      if (!mountedRef.current) {
        return
      }
      setSuccess(true)
      setOpen(false)
      setPhrase('')
      setWiping(false)
    } catch (err: unknown) {
      if (!mountedRef.current) {
        return
      }
      if (err instanceof ApiError) {
        setError(userFacingError(err, en.adminWipe.errorGeneric))
      } else if (isNetworkError(err)) {
        setError(en.common.networkError)
      } else {
        setError(en.adminWipe.errorGeneric)
      }
      setWiping(false)
    }
  }

  return (
    <section aria-labelledby="admin-wipe-title" className="flex flex-col gap-3">
      <h2 id="admin-wipe-title" className="m-0 text-xl font-bold text-danger">
        {en.adminWipe.title}
      </h2>
      <p className="m-0 text-text-muted">{en.adminWipe.description}</p>

      {success && (
        <p role="status" className="m-0">
          {en.adminWipe.success}
        </p>
      )}

      {!open && (
        <Button
          variant="secondary"
          className="self-start border-danger bg-danger/10 font-bold text-danger"
          onClick={() => {
            setSuccess(false)
            setError(null)
            setPhrase('')
            setOpen(true)
          }}
        >
          {en.adminWipe.openButton}
        </Button>
      )}

      {open && (
        <Card
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-wipe-panel-title"
          aria-describedby="admin-wipe-warning"
          className="flex flex-col gap-3 border border-danger"
        >
          <h3 id="admin-wipe-panel-title" className="m-0 text-lg font-bold text-danger">
            {en.adminWipe.panelTitle}
          </h3>
          <p id="admin-wipe-warning" className="m-0">
            {en.adminWipe.warning}
          </p>
          <p className="m-0 font-bold">{en.adminWipe.irreversibleNote}</p>

          <div className="flex flex-col gap-2">
            <h4 className="m-0 font-bold">{en.adminWipe.wipedTitle}</h4>
            <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
              {en.adminWipe.wipedItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <h4 className="m-0 font-bold">{en.adminWipe.keptTitle}</h4>
            <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
              {en.adminWipe.keptItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <p id="admin-wipe-phrase-instruction" className="m-0">
            {en.adminWipe.phraseInstruction}{' '}
            <code className="font-mono">{WIPE_CONFIRMATION_PHRASE}</code>
          </p>
          <label htmlFor="admin-wipe-phrase" className="flex flex-col gap-2">
            <span>{en.adminWipe.phraseLabel}</span>
            <input
              ref={inputRef}
              id="admin-wipe-phrase"
              type="text"
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
              placeholder={en.adminWipe.inputPlaceholder}
              autoComplete="off"
              disabled={wiping}
              aria-describedby="admin-wipe-phrase-instruction"
              className="min-h-11 rounded-lg border border-text/25 bg-canvas px-4 py-3 font-mono text-base"
            />
          </label>

          {error && (
            <p role="alert" className="m-0 text-danger">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="border-danger bg-danger/10 font-bold text-danger"
              onClick={() => void handleWipe()}
              disabled={!matches || wiping}
              loading={wiping}
            >
              {wiping ? en.adminWipe.wiping : en.adminWipe.confirmButton}
            </Button>
            <Button variant="ghost" onClick={closePanel} disabled={wiping}>
              {en.adminWipe.cancel}
            </Button>
          </div>
        </Card>
      )}
    </section>
  )
}
