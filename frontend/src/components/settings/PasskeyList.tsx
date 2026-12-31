import { useState, useEffect } from 'react'
import { listPasskeys, addPasskey, renamePasskey, deletePasskey } from '../../auth/webauthn'
import type { PasskeySummary } from '../../auth/webauthn'
import { formatDate } from '../../lib/formatDate'
import { en } from '../../i18n/en'
import { userFacingError } from '../../lib/errors'
import Button from '../ui/Button'
import Card from '../ui/Card'
import ErrorState from '../ui/ErrorState'
import LoadingState from '../ui/LoadingState'

export default function PasskeyList() {
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [errorPlacement, setErrorPlacement] = useState<'list' | 'add' | 'item'>('list')
  const [busy, setBusy] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameLabel, setRenameLabel] = useState('')
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    listPasskeys()
      .then((data) => {
        if (!cancelled) setPasskeys(data)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(userFacingError(err, en.passkeys.errors.loadFailed))
          setErrorPlacement('list')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const reloadPasskeys = async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await listPasskeys()
      setPasskeys(data)
    } catch (err: unknown) {
      setError(userFacingError(err, en.passkeys.errors.loadFailed))
      setErrorPlacement('list')
    } finally {
      setLoading(false)
    }
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await addPasskey(newLabel.trim() || undefined)
      setNewLabel('')
      await reloadPasskeys()
    } catch (err: unknown) {
      setError(userFacingError(err, en.passkeys.errors.addFailed))
      setErrorPlacement('add')
    } finally {
      setBusy(false)
    }
  }

  const handleRename = async (id: string) => {
    setBusy(true)
    setError(null)
    try {
      await renamePasskey(id, renameLabel.trim())
      setRenamingId(null)
      setRenameLabel('')
      await reloadPasskeys()
    } catch (err: unknown) {
      setError(userFacingError(err, en.passkeys.errors.renameFailed))
      setErrorPlacement('item')
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (id: string) => {
    setBusy(true)
    setError(null)
    try {
      await deletePasskey(id)
      setPendingDeleteId(null)
      await reloadPasskeys()
    } catch (err: unknown) {
      const message = userFacingError(err, en.passkeys.errors.deleteFailed)
      // Server rejects deleting the last passkey (e.g. 409 "Cannot delete your only passkey").
      if (/only passkey/i.test(message)) {
        setError(en.passkeys.errors.lastPasskey)
      } else {
        setError(message)
      }
      setErrorPlacement('item')
    } finally {
      setBusy(false)
    }
  }

  const startRename = (id: string, currentLabel: string) => {
    setRenamingId(id)
    setRenameLabel(currentLabel)
  }

  const cancelRename = () => {
    setRenamingId(null)
    setRenameLabel('')
  }

  if (loading) {
    return <LoadingState message={en.passkeys.loading} />
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">{en.passkeys.title}</h2>

      {passkeys.length === 0 ? (
        <p className="text-text-muted">{en.passkeys.empty}</p>
      ) : (
        <>
          {passkeys.length <= 1 && (
            <p className="m-0 text-sm text-text-muted">{en.passkeys.deleteHint}</p>
          )}
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {passkeys.map((pk) => (
              <li key={pk.id}>
                <Card className="flex flex-col gap-2">
                  {renamingId === pk.id ? (
                    <div className="flex flex-col gap-2">
                      <input
                        type="text"
                        value={renameLabel}
                        onChange={(e) => setRenameLabel(e.target.value)}
                        disabled={busy}
                        aria-label={en.passkeys.rename}
                        className="min-h-11 rounded-lg border border-text/25 bg-card px-3 py-2 text-text text-base"
                      />
                      <div className="flex gap-2">
                        <Button
                          onClick={() => handleRename(pk.id)}
                          loading={busy && renamingId === pk.id}
                          disabled={!renameLabel.trim()}
                        >
                          {en.passkeys.save}
                        </Button>
                        <Button variant="secondary" onClick={cancelRename} disabled={busy}>
                          {en.passkeys.cancel}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <div>
                        <strong>{pk.label}</strong>
                        <div className="mt-1 text-sm text-text-muted">
                          {`${en.passkeys.createdPrefix} ${formatDate(pk.createdAt)}`}
                          {pk.lastUsedAt &&
                            ` · ${en.passkeys.lastUsedPrefix} ${formatDate(pk.lastUsedAt)}`}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="secondary"
                          onClick={() => startRename(pk.id, pk.label)}
                          disabled={busy}
                        >
                          {en.passkeys.rename}
                        </Button>
                        {pendingDeleteId === pk.id ? (
                          <>
                            <Button
                              className="bg-red-600 text-white hover:bg-red-700"
                              onClick={() => handleDelete(pk.id)}
                              loading={busy && pendingDeleteId === pk.id}
                            >
                              {en.passkeys.confirmDelete}
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => setPendingDeleteId(null)}
                              disabled={busy}
                            >
                              {en.passkeys.cancel}
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="secondary"
                            onClick={() => setPendingDeleteId(pk.id)}
                            disabled={busy || passkeys.length <= 1}
                          >
                            {en.passkeys.delete}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
          {error && errorPlacement === 'item' && <ErrorState message={error} />}
        </>
      )}

      <form onSubmit={handleAdd} className="flex flex-col gap-2">
        <label htmlFor="newLabel" className="flex flex-col gap-1 text-sm">
          {en.passkeys.addLabel}
          <input
            id="newLabel"
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            disabled={busy}
            placeholder={en.passkeys.addPlaceholder}
            className="min-h-11 rounded-lg border border-text/25 bg-card px-3 py-2 text-text text-base"
          />
        </label>
        <Button type="submit" loading={busy}>
          {busy ? en.passkeys.adding : en.passkeys.addButton}
        </Button>
      </form>
      {error && errorPlacement !== 'item' && <ErrorState message={error} />}
    </section>
  )
}
