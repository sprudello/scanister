import { useState } from 'react'
import type { AuthUser } from '../auth/webauthn'
import { isIOSSafariNotStandalone, isIOS, isStandalone } from '../lib/deviceDetect'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import InviteAccept from './InviteAccept'
import InstallGuide from './InstallGuide'

type Props = {
  initialInviteToken?: string
  onAuthenticated?: (user: AuthUser) => void
  onBack?: () => void
}

/**
 * Parse invite token from user input.
 * Accepts full URL like "/invite/token123" or raw token "token123".
 */
function parseInviteToken(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  // Try to extract token from /invite/<token> pattern
  const inviteMatch = trimmed.match(/\/invite\/([^/?#]+)/)
  if (inviteMatch && inviteMatch[1]) {
    return decodeURIComponent(inviteMatch[1])
  }

  // Otherwise treat as raw token
  return trimmed || null
}

export default function Onboarding({ initialInviteToken, onAuthenticated, onBack }: Props) {
  const [selectedToken, setSelectedToken] = useState<string | null>(null)
  const [inputValue, setInputValue] = useState(initialInviteToken ?? '')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [dismissedInstallGuide, setDismissedInstallGuide] = useState(false)

  // Detect device once during initialization (not in effect to avoid sync setState warning)
  const iosNotStandalone = isIOSSafariNotStandalone()
  const iosDevice = isIOS()
  const standalone = isStandalone()

  // If iOS Safari not standalone, show install guide first (unless dismissed)
  if (iosNotStandalone && !dismissedInstallGuide) {
    const inviteUrl = initialInviteToken
      ? `${window.location.origin}/invite/${encodeURIComponent(initialInviteToken)}`
      : undefined

    return (
      <InstallGuide
        inviteUrl={inviteUrl}
        inviteCode={initialInviteToken}
        onDismiss={() => setDismissedInstallGuide(true)}
      />
    )
  }

  // If user has selected a token, show InviteAccept component
  if (selectedToken) {
    return (
      <div className="flex flex-col gap-4">
        <Button variant="ghost" onClick={() => setSelectedToken(null)}>
          {en.onboarding.backButton}
        </Button>
        <InviteAccept token={selectedToken} onAuthenticated={onAuthenticated} />
      </div>
    )
  }

  // Otherwise show welcome screen with invite code entry
  const handleContinue = () => {
    const token = parseInviteToken(inputValue)

    if (!token) {
      setValidationError(en.onboarding.errors.invalidInput)
      return
    }

    setValidationError(null)
    setSelectedToken(token)
  }

  return (
    <main className="shell flex flex-col gap-4">
      {onBack && (
        <Button variant="ghost" onClick={onBack}>
          {en.onboarding.backToSignIn}
        </Button>
      )}
      <header>
        <h1 className="text-2xl font-bold text-accent-text">{en.onboarding.welcomeTitle}</h1>
      </header>

      <Card className="flex flex-col gap-3">
        <p>{en.onboarding.welcomeMessage}</p>

        {(iosDevice || standalone) && (
          <div className="rounded-lg border border-yellow-500/20 bg-yellow-500/10 p-3 text-sm">
            <p className="font-bold text-warning-text">{en.installGuide.warning}</p>
            <p className="mt-1 text-text-muted">{en.installGuide.outboxWarning}</p>
          </div>
        )}

        {iosNotStandalone && dismissedInstallGuide && (
          <Button variant="ghost" onClick={() => setDismissedInstallGuide(false)}>
            {en.me.installGuide}
          </Button>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleContinue()
          }}
          className="flex flex-col gap-3"
        >
          <label htmlFor="inviteInput" className="flex flex-col gap-1 text-sm">
            {en.onboarding.inviteInputLabel}
            <input
              id="inviteInput"
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={en.onboarding.inviteInputPlaceholder}
              className="min-h-11 rounded-lg border border-text/25 bg-card px-3 py-2 text-base text-text"
            />
          </label>

          {validationError && <p className="text-sm text-danger">{validationError}</p>}

          <Button type="submit" disabled={!inputValue.trim()}>
            {en.onboarding.continueButton}
          </Button>
        </form>
      </Card>
    </main>
  )
}
