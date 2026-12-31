import { useState, useEffect } from 'react'
import { getAuthStatus, setupAdmin, loginWithPasskey } from './webauthn'
import type { AuthUser } from './webauthn'
import { en } from '../i18n/en'
import { userFacingError } from '../lib/errors'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'

type Props = {
  onAuthenticated: (user: AuthUser) => void
  onInvite?: () => void
}

export default function AuthScreen({ onAuthenticated, onInvite }: Props) {
  const [loading, setLoading] = useState(true)
  const [setupRequired, setSetupRequired] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState('')

  useEffect(() => {
    let cancelled = false
    getAuthStatus()
      .then((status) => {
        if (cancelled) return
        if (status.authenticated && status.user) {
          onAuthenticated(status.user)
        } else {
          setSetupRequired(status.setupRequired)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(userFacingError(err, en.auth.errors.statusFailed))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [onAuthenticated])

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await setupAdmin(displayName)
      // After successful setup, fetch status again to get the user
      const status = await getAuthStatus()
      if (status.user) {
        onAuthenticated(status.user)
      }
    } catch (err: unknown) {
      setError(userFacingError(err, en.auth.errors.setupFailed))
    } finally {
      setBusy(false)
    }
  }

  const handleLogin = async () => {
    setBusy(true)
    setError(null)
    try {
      await loginWithPasskey()
      // After successful login, fetch status again to get the user
      const status = await getAuthStatus()
      if (status.user) {
        onAuthenticated(status.user)
      }
    } catch (err: unknown) {
      setError(userFacingError(err, en.auth.errors.loginFailed))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <main className="shell">
        <h1 className="text-2xl font-bold text-accent-text">{en.auth.title}</h1>
        <LoadingState />
      </main>
    )
  }

  if (setupRequired) {
    return (
      <main className="shell flex flex-col gap-4">
        <header>
          <h1 className="text-2xl font-bold text-accent-text">{en.auth.title}</h1>
          <p className="mt-1 text-text-muted">{en.auth.tagline}</p>
        </header>
        <Card className="flex flex-col gap-3">
          <p>{en.auth.setupPrompt}</p>
          <form onSubmit={handleSetup} className="flex flex-col gap-3">
            <label htmlFor="displayName" className="flex flex-col gap-1 text-sm">
              {en.auth.displayName}
              <input
                id="displayName"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                disabled={busy}
                className="min-h-11 rounded-lg border border-text/25 bg-card px-3 py-2 text-text text-base"
              />
            </label>
            <Button type="submit" loading={busy} disabled={!displayName.trim()}>
              {busy ? en.auth.creating : en.auth.setupButton}
            </Button>
          </form>
          {error && <ErrorState message={error} />}
        </Card>
      </main>
    )
  }

  return (
    <main className="shell flex flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold text-accent-text">{en.auth.title}</h1>
        <p className="mt-1 text-text-muted">{en.auth.tagline}</p>
      </header>
      <Card className="flex flex-col gap-3">
        <p>{en.auth.loginPrompt}</p>
        <Button onClick={handleLogin} loading={busy}>
          {busy ? en.auth.loggingIn : en.auth.loginButton}
        </Button>
        {error && <ErrorState message={error} />}
      </Card>
      {onInvite && (
        <Button variant="secondary" onClick={onInvite}>
          {en.auth.inviteButton}
        </Button>
      )}
    </main>
  )
}
