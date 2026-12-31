import { useState, useEffect } from 'react'
import type { AuthUser } from '../auth/webauthn'
import { decodeCreationOptions, credentialToJson, isPasskeySupported } from '../auth/webauthn'
import { en } from '../i18n/en'
import { userFacingError } from '../lib/errors'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'

type Props = {
  token: string
  onAuthenticated?: (user: AuthUser) => void
}

type InviteData = {
  valid: boolean
  displayName?: string
  expiresAt?: string
}

export default function InviteAccept({ token, onAuthenticated }: Props) {
  const [loading, setLoading] = useState(true)
  const [inviteData, setInviteData] = useState<InviteData | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [success, setSuccess] = useState(false)

  useEffect(() => {
    let cancelled = false

    fetch(`/invite/${encodeURIComponent(token)}`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) {
          const errorData = await response.json().catch(() => null)
          throw new Error(errorData?.error?.message || en.invite.errors.loadFailed)
        }
        return response.json() as Promise<InviteData>
      })
      .then((data) => {
        if (!cancelled) {
          setInviteData(data)
          setLoading(false)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(userFacingError(err, en.invite.errors.loadFailed))
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [token])

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)

    try {
      if (!isPasskeySupported()) {
        throw new Error(en.invite.errors.passkeyNotSupported)
      }

      // Step 1: Accept invite to get creation options
      const acceptResponse = await fetch(`/invite/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName }),
      })

      if (!acceptResponse.ok) {
        const errorData = await acceptResponse.json().catch(() => null)
        throw new Error(errorData?.error?.message || en.invite.errors.acceptFailed)
      }

      const { publicKey } = (await acceptResponse.json()) as {
        publicKey: Parameters<typeof decodeCreationOptions>[0]
      }

      // Step 2: Create passkey credential
      const decodedOptions = decodeCreationOptions(publicKey)
      const credential = (await navigator.credentials.create({
        publicKey: decodedOptions,
      })) as PublicKeyCredential | null

      if (!credential) {
        throw new Error(en.invite.errors.passkeyNotSupported)
      }

      // Step 3: Complete authentication
      const completeResponse = await fetch('/api/auth/passkeys/complete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          credential: credentialToJson(credential),
          displayName,
        }),
      })

      if (!completeResponse.ok) {
        const errorData = await completeResponse.json().catch(() => null)
        throw new Error(errorData?.error?.message || en.invite.errors.acceptFailed)
      }

      const result = (await completeResponse.json()) as { authenticated: boolean; user: AuthUser }

      if (result.authenticated && onAuthenticated) {
        setSuccess(true)
        onAuthenticated(result.user)
      } else {
        setSuccess(true)
      }
    } catch (err: unknown) {
      setError(userFacingError(err, en.invite.errors.acceptFailed))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <LoadingState message={en.common.loading} />
  }

  if (error && !inviteData) {
    return (
      <div className="shell flex flex-col gap-4">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    )
  }

  if (!inviteData || !inviteData.valid) {
    return (
      <div className="shell flex flex-col gap-4">
        <Card>
          <ErrorState message={error || en.invite.errors.loadFailed} />
        </Card>
      </div>
    )
  }

  if (success) {
    return (
      <div className="shell flex flex-col gap-4">
        <Card>
          <p className="text-accent-text">{en.invite.successMessage}</p>
        </Card>
      </div>
    )
  }

  return (
    <main className="shell flex flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold text-accent-text">{en.invite.title}</h1>
      </header>
      <Card className="flex flex-col gap-3">
        <p>{en.invite.prompt}</p>
        <form onSubmit={handleAccept} className="flex flex-col gap-3">
          <label htmlFor="displayName" className="flex flex-col gap-1 text-sm">
            {en.invite.displayNameLabel}
            <input
              id="displayName"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              disabled={busy}
              className="min-h-11 rounded-lg border border-text/25 bg-card px-3 py-2 text-base text-text"
            />
          </label>
          <Button type="submit" loading={busy} disabled={!displayName.trim()}>
            {busy ? en.invite.accepting : en.invite.acceptButton}
          </Button>
        </form>
        {error && <ErrorState message={error} />}
      </Card>
    </main>
  )
}
