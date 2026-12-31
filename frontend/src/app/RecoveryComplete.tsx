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

type RecoveryData = {
  valid: boolean
  displayName: string
  expiresAt: string
  publicKey: Parameters<typeof decodeCreationOptions>[0]
}

export default function RecoveryComplete({ token, onAuthenticated }: Props) {
  const [loading, setLoading] = useState(true)
  const [recoveryData, setRecoveryData] = useState<RecoveryData | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  useEffect(() => {
    let cancelled = false

    fetch(`/recover/${encodeURIComponent(token)}`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) {
          const errorData = await response.json().catch(() => null)
          throw new Error(errorData?.error?.message || en.recovery.errors.loadFailed)
        }
        return response.json() as Promise<RecoveryData>
      })
      .then((data) => {
        if (!cancelled) {
          setRecoveryData(data)
          setLoading(false)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(userFacingError(err, en.recovery.errors.loadFailed))
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [token])

  const handleRegister = async () => {
    setBusy(true)
    setError(null)

    try {
      if (!isPasskeySupported() || !recoveryData) {
        throw new Error(en.recovery.errors.passkeyNotSupported)
      }

      // Step 1: Decode creation options and create passkey credential
      const decodedOptions = decodeCreationOptions(recoveryData.publicKey)
      const credential = (await navigator.credentials.create({
        publicKey: decodedOptions,
      })) as PublicKeyCredential | null

      if (!credential) {
        throw new Error(en.recovery.errors.passkeyNotSupported)
      }

      // Step 2: Complete recovery with the credential
      const completeResponse = await fetch(`/recover/${encodeURIComponent(token)}/complete`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          credential: credentialToJson(credential),
        }),
      })

      if (!completeResponse.ok) {
        const errorData = await completeResponse.json().catch(() => null)
        throw new Error(errorData?.error?.message || en.recovery.errors.registerFailed)
      }

      const result = (await completeResponse.json()) as {
        authenticated?: boolean
        user?: AuthUser
      }

      if (!result.authenticated || !result.user) {
        throw new Error(en.recovery.errors.registerFailed)
      }

      setSuccess(true)
      if (onAuthenticated) {
        onAuthenticated(result.user)
      }
    } catch (err: unknown) {
      setError(userFacingError(err, en.recovery.errors.registerFailed))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <LoadingState message={en.common.loading} />
  }

  if (error && !recoveryData) {
    return (
      <div className="shell flex flex-col gap-4">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    )
  }

  if (!recoveryData || !recoveryData.valid) {
    return (
      <div className="shell flex flex-col gap-4">
        <Card>
          <ErrorState message={error || en.recovery.errors.loadFailed} />
        </Card>
      </div>
    )
  }

  if (success) {
    return (
      <div className="shell flex flex-col gap-4">
        <Card>
          <p className="text-accent-text">{en.recovery.successMessage}</p>
        </Card>
      </div>
    )
  }

  return (
    <main className="shell flex flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold text-accent-text">{en.recovery.title}</h1>
      </header>
      <Card className="flex flex-col gap-3">
        <p>
          {en.recovery.displayNamePrefix} <strong>{recoveryData.displayName}</strong>
        </p>
        <p>{en.recovery.prompt}</p>
        <Button onClick={handleRegister} loading={busy}>
          {busy ? en.recovery.registering : en.recovery.registerButton}
        </Button>
        {error && <ErrorState message={error} />}
      </Card>
    </main>
  )
}
