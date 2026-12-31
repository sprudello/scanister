import { useState, useEffect } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { formatDate } from '../lib/formatDate'
import { userFacingError } from '../lib/errors'
import { notifyUnauthorized } from '../auth/authCache'
import { navigate } from '../app/router'
import AdminWipeData from '../admin/AdminWipeData'

type User = {
  id: string
  displayName: string
  role: 'ADMIN' | 'MEMBER'
  createdAt: string
  disabledAt: string | null
  deletedAt: string | null
}

type Invite = {
  id: string
  createdAt: string
  expiresAt: string
  status: 'PENDING' | 'USED' | 'EXPIRED' | 'REVOKED'
}

type Props = {
  onBack?: () => void
}

export default function AdminUsers({ onBack }: Props = {}) {
  const [users, setUsers] = useState<User[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null)
  const [copiedInviteUrl, setCopiedInviteUrl] = useState(false)
  const [recoveryLink, setRecoveryLink] = useState<{ userId: string; url: string } | null>(null)
  const [copiedRecoveryUrl, setCopiedRecoveryUrl] = useState(false)
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)

  const loadData = () => {
    setLoading(true)
    setError(null)

    Promise.all([
      fetch('/api/admin/users', { credentials: 'include' }).then(async (res) => {
        if (!res.ok) {
          if (res.status === 401) {
            notifyUnauthorized()
          }
          const err = await res.json().catch(() => null)
          throw new Error(err?.error?.message || en.admin.errors.loadFailed)
        }
        return res.json() as Promise<User[]>
      }),
      fetch('/api/admin/users/invites', { credentials: 'include' }).then(async (res) => {
        if (!res.ok) {
          if (res.status === 401) {
            notifyUnauthorized()
          }
          const err = await res.json().catch(() => null)
          throw new Error(err?.error?.message || en.admin.errors.loadFailed)
        }
        return res.json() as Promise<Invite[]>
      }),
    ])
      .then(([usersData, invitesData]) => {
        setUsers(usersData)
        setInvites(invitesData)
        setLoading(false)
      })
      .catch((err: unknown) => {
        setError(userFacingError(err, en.admin.errors.loadFailed))
        setLoading(false)
      })
  }

  useEffect(() => {
    let cancelled = false

    Promise.all([
      fetch('/api/admin/users', { credentials: 'include' }).then(async (res) => {
        if (!res.ok) {
          if (res.status === 401) {
            notifyUnauthorized()
          }
          const err = await res.json().catch(() => null)
          throw new Error(err?.error?.message || en.admin.errors.loadFailed)
        }
        return res.json() as Promise<User[]>
      }),
      fetch('/api/admin/users/invites', { credentials: 'include' }).then(async (res) => {
        if (!res.ok) {
          if (res.status === 401) {
            notifyUnauthorized()
          }
          const err = await res.json().catch(() => null)
          throw new Error(err?.error?.message || en.admin.errors.loadFailed)
        }
        return res.json() as Promise<Invite[]>
      }),
    ])
      .then(([usersData, invitesData]) => {
        if (!cancelled) {
          setUsers(usersData)
          setInvites(invitesData)
          setLoading(false)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(userFacingError(err, en.admin.errors.loadFailed))
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const reloadUsers = async () => {
    try {
      const res = await fetch('/api/admin/users', { credentials: 'include' })
      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.loadFailed)
      }
      setUsers(await res.json())
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.loadFailed))
    }
  }

  const reloadInvites = async () => {
    try {
      const res = await fetch('/api/admin/users/invites', { credentials: 'include' })
      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.loadFailed)
      }
      setInvites(await res.json())
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.loadFailed))
    }
  }

  const handleCreateInvite = async () => {
    setBusy(true)
    setError(null)
    setCreatedInviteUrl(null)
    setCopiedInviteUrl(false)

    try {
      const res = await fetch('/api/admin/users/invites', {
        method: 'POST',
        credentials: 'include',
      })

      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.createInviteFailed)
      }

      const data = (await res.json()) as { url: string }
      setCreatedInviteUrl(data.url)
      await reloadInvites()
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.createInviteFailed))
    } finally {
      setBusy(false)
    }
  }

  const handleCopyInvite = async () => {
    if (!createdInviteUrl) return
    try {
      await navigator.clipboard.writeText(createdInviteUrl)
      setCopiedInviteUrl(true)
      setTimeout(() => setCopiedInviteUrl(false), 2000)
    } catch {
      setError(en.admin.errors.copyFailed)
    }
  }

  const handleShareInvite = async () => {
    if (!createdInviteUrl) return

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: en.admin.shareTitle, url: createdInviteUrl })
      } catch (err: unknown) {
        // User dismissing the share sheet is not an error; anything else is.
        if (err instanceof Error && err.name !== 'AbortError') {
          setError(en.admin.errors.shareFailed)
        }
      }
      return
    }

    // No Web Share API: fall back to copying the link to the clipboard.
    try {
      await navigator.clipboard.writeText(createdInviteUrl)
      setCopiedInviteUrl(true)
      setTimeout(() => setCopiedInviteUrl(false), 2000)
    } catch {
      setError(en.admin.errors.copyFailed)
    }
  }

  const handleRevokeInvite = async (inviteId: string) => {
    setBusy(true)
    setError(null)

    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(inviteId)}/invite`, {
        method: 'DELETE',
        credentials: 'include',
      })

      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.revokeInviteFailed)
      }

      await reloadInvites()
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.revokeInviteFailed))
    } finally {
      setBusy(false)
    }
  }

  const handleGenerateRecovery = async (userId: string) => {
    setBusy(true)
    setError(null)
    setRecoveryLink(null)
    setCopiedRecoveryUrl(false)

    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/recovery`, {
        method: 'POST',
        credentials: 'include',
      })

      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.generateRecoveryFailed)
      }

      const data = (await res.json()) as { url: string }
      setRecoveryLink({ userId, url: data.url })
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.generateRecoveryFailed))
    } finally {
      setBusy(false)
    }
  }

  const handleCopyRecovery = async () => {
    if (!recoveryLink) return
    try {
      await navigator.clipboard.writeText(recoveryLink.url)
      setCopiedRecoveryUrl(true)
      setTimeout(() => setCopiedRecoveryUrl(false), 2000)
    } catch {
      setError(en.admin.errors.copyFailed)
    }
  }

  const handleToggleRole = async (userId: string, currentRole: 'ADMIN' | 'MEMBER') => {
    setBusy(true)
    setError(null)

    try {
      const nextRole = currentRole === 'ADMIN' ? 'MEMBER' : 'ADMIN'
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      })

      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.toggleRoleFailed)
      }

      await reloadUsers()
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.toggleRoleFailed))
    } finally {
      setBusy(false)
    }
  }

  const handleToggleDisabled = async (userId: string, currentlyDisabled: boolean) => {
    setBusy(true)
    setError(null)

    try {
      const nextDisabled = !currentlyDisabled
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disabled: nextDisabled }),
      })

      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.toggleDisabledFailed)
      }

      await reloadUsers()
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.toggleDisabledFailed))
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteUser = async (userId: string) => {
    setBusy(true)
    setError(null)

    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        credentials: 'include',
      })

      if (!res.ok) {
        if (res.status === 401) {
          notifyUnauthorized()
        }
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || en.admin.errors.deleteUserFailed)
      }

      await reloadUsers()
      setPendingDeleteId(null)
    } catch (err: unknown) {
      setError(userFacingError(err, en.admin.errors.deleteUserFailed))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <LoadingState message={en.admin.loading} />
  }

  if (error && users.length === 0 && invites.length === 0) {
    return (
      <div className="shell flex flex-col gap-4">
        <ErrorState message={error} onRetry={loadData} />
      </div>
    )
  }

  return (
    <main className="shell flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <Button variant="ghost" onClick={onBack ?? (() => window.location.assign('/'))}>
          {en.admin.back}
        </Button>
        <h1 className="text-2xl font-bold text-accent-text">{en.admin.title}</h1>
      </header>

      {error && <ErrorState message={error} />}

      {/* Link to deleted editions management */}
      <Button variant="secondary" onClick={() => navigate('/admin/recycle')}>
        {en.admin.deletedEditionsButton}
      </Button>

      {/* Invite section */}
      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-bold">{en.admin.inviteSection}</h2>
        <Button onClick={handleCreateInvite} disabled={busy}>
          {busy ? en.admin.creatingInvite : en.admin.createInviteButton}
        </Button>

        {createdInviteUrl && (
          <Card className="flex flex-col gap-2">
            <label htmlFor="inviteLink" className="text-sm text-text-muted">
              {en.admin.inviteCreatedLabel}
            </label>
            <div className="flex gap-2">
              <input
                id="inviteLink"
                type="text"
                readOnly
                value={createdInviteUrl}
                className="min-h-11 flex-1 rounded-lg border border-text/25 bg-card px-3 py-2 text-base text-text"
              />
              <Button variant="secondary" onClick={handleCopyInvite}>
                {copiedInviteUrl ? en.common.copied : en.common.copy}
              </Button>
            </div>
            <Button variant="secondary" onClick={handleShareInvite}>
              {en.admin.shareButton}
            </Button>
          </Card>
        )}
      </section>

      {/* Pending invites section */}
      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-bold">{en.admin.pendingInvitesSection}</h2>
        {invites.length === 0 ? (
          <p className="text-text-muted">{en.admin.noPendingInvites}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {invites.map((invite) => (
              <li key={invite.id}>
                <Card className="flex flex-col gap-2">
                  <div className="text-sm text-text-muted">
                    <span>
                      {invite.status === 'PENDING' && en.admin.statusPending}
                      {invite.status === 'USED' && en.admin.statusUsed}
                      {invite.status === 'EXPIRED' && en.admin.statusExpired}
                      {invite.status === 'REVOKED' && en.admin.statusRevoked}
                    </span>
                  </div>
                  <div className="text-xs text-text-muted">
                    {en.admin.createdPrefix} {formatDate(invite.createdAt)} ·{' '}
                    {en.admin.expiresPrefix} {formatDate(invite.expiresAt)}
                  </div>
                  {invite.status === 'PENDING' && (
                    <Button
                      variant="secondary"
                      onClick={() => handleRevokeInvite(invite.id)}
                      disabled={busy}
                    >
                      {en.admin.revokeButton}
                    </Button>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Users section */}
      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-bold">{en.admin.usersSection}</h2>
        {users.length === 0 ? (
          <p className="text-text-muted">{en.admin.noUsers}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {users.map((user) => {
              const isDeleted = user.deletedAt !== null
              const isDisabled = user.disabledAt !== null

              return (
                <li key={user.id}>
                  <Card className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <strong>{user.displayName}</strong>
                      <span className="text-sm text-text-muted">{user.role}</span>
                      {isDisabled && (
                        <span className="rounded bg-yellow-600/20 px-2 py-1 text-xs text-warning-text">
                          {en.admin.badgeDisabled}
                        </span>
                      )}
                      {isDeleted && (
                        <span className="rounded bg-red-600/20 px-2 py-1 text-xs text-danger">
                          {en.admin.badgeDeleted}
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-text-muted">
                      {en.admin.createdPrefix} {formatDate(user.createdAt)}
                    </div>

                    {!isDeleted && (
                      <div className="flex flex-wrap gap-2">
                        {!isDisabled && (
                          <Button
                            variant="secondary"
                            onClick={() => handleGenerateRecovery(user.id)}
                            disabled={busy}
                          >
                            {en.admin.generateRecoveryButton}
                          </Button>
                        )}

                        <Button
                          variant="secondary"
                          onClick={() => handleToggleRole(user.id, user.role)}
                          disabled={busy}
                        >
                          {en.admin.toggleRoleButton}
                        </Button>

                        <Button
                          variant="secondary"
                          onClick={() => handleToggleDisabled(user.id, isDisabled)}
                          disabled={busy}
                        >
                          {isDisabled ? en.admin.enablingButton : en.admin.disableButton}
                        </Button>

                        {pendingDeleteId === user.id ? (
                          <>
                            <Button
                              className="bg-red-600 text-white hover:bg-red-700"
                              onClick={() => handleDeleteUser(user.id)}
                              disabled={busy}
                            >
                              {en.admin.confirmDeleteUser}
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => setPendingDeleteId(null)}
                              disabled={busy}
                            >
                              {en.admin.cancel}
                            </Button>
                          </>
                        ) : (
                          <Button
                            className="bg-red-600 text-white hover:bg-red-700"
                            onClick={() => setPendingDeleteId(user.id)}
                            disabled={busy}
                          >
                            {en.admin.deleteUserButton}
                          </Button>
                        )}
                      </div>
                    )}

                    {recoveryLink?.userId === user.id && (
                      <Card className="flex flex-col gap-2">
                        <label htmlFor={`recovery-${user.id}`} className="text-sm text-text-muted">
                          {en.admin.recoveryLinkLabel}
                        </label>
                        <div className="flex gap-2">
                          <input
                            id={`recovery-${user.id}`}
                            type="text"
                            readOnly
                            value={recoveryLink.url}
                            className="min-h-11 flex-1 rounded-lg border border-text/25 bg-card px-3 py-2 text-base text-text"
                          />
                          <Button variant="secondary" onClick={handleCopyRecovery}>
                            {copiedRecoveryUrl ? en.common.copied : en.common.copy}
                          </Button>
                        </div>
                      </Card>
                    )}
                  </Card>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Danger zone: wipe all data except user data (E9-S3) */}
      <AdminWipeData />
    </main>
  )
}
