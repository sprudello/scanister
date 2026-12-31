import { useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { isInAppBrowser } from '../lib/deviceDetect'

type Props = {
  inviteUrl?: string
  inviteCode?: string
  onDismiss?: () => void
  dismissLabel?: string
}

export default function InstallGuide({ inviteUrl, inviteCode, onDismiss, dismissLabel }: Props) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)

  const valueToCopy = inviteUrl ?? inviteCode
  const hasValue = Boolean(valueToCopy)
  const inAppBrowser = isInAppBrowser()

  const handleCopy = async () => {
    if (!valueToCopy) return

    try {
      await navigator.clipboard.writeText(valueToCopy)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopyError(en.installGuide.errors.copyFailed)
    }
  }

  return (
    <main className="shell flex flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold text-accent-text">{en.installGuide.title}</h1>
      </header>

      {inAppBrowser && (
        <Card className="flex flex-col gap-3 border-yellow-500/50 bg-yellow-500/10">
          <div role="alert">
            <p className="font-bold text-warning-text">{en.installGuide.inAppBrowserTitle}</p>
            <p className="text-sm text-warning-text">{en.installGuide.inAppBrowserMessage}</p>
          </div>
        </Card>
      )}

      <Card className="flex flex-col gap-3">
        <p>{en.installGuide.message}</p>

        <div className="flex flex-col gap-2">
          <p className="font-bold">{en.installGuide.stepsTitle}</p>
          <ol className="m-0 list-inside list-decimal pl-4">
            <li>{en.installGuide.step1}</li>
            <li>{en.installGuide.step2}</li>
            <li>{en.installGuide.step3}</li>
            <li>{en.installGuide.step4}</li>
          </ol>
        </div>

        <p className="text-sm text-text-muted">{en.installGuide.warning}</p>
        <p className="text-sm text-text-muted">{en.installGuide.outboxWarning}</p>
      </Card>

      {hasValue && (
        <Card className="flex flex-col gap-3">
          <label htmlFor="inviteCode" className="text-sm text-text-muted">
            {inviteUrl ? en.installGuide.inviteLinkLabel : en.installGuide.inviteCodeLabel}
          </label>
          <div className="flex gap-2">
            <input
              id="inviteCode"
              type="text"
              readOnly
              value={valueToCopy}
              className="min-h-11 flex-1 rounded-lg border border-text/25 bg-card px-3 py-2 text-base text-text"
            />
            <Button variant="secondary" onClick={handleCopy}>
              {copied
                ? en.common.copied
                : inviteUrl
                  ? en.installGuide.copyLink
                  : en.installGuide.copyCode}
            </Button>
          </div>
          {copied && (
            <p aria-live="polite" className="text-sm text-accent-text">
              {en.common.copied}
            </p>
          )}
          {copyError && <p className="text-sm text-danger">{copyError}</p>}
        </Card>
      )}

      <div className="flex flex-col gap-2">
        <a
          href="/docs/device-testing.md"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center self-start text-accent-text underline hover:text-accent-text"
        >
          {en.installGuide.deviceChecklistLink}
        </a>
      </div>

      {onDismiss && (
        <Button variant="secondary" onClick={onDismiss}>
          {dismissLabel ?? en.installGuide.skip}
        </Button>
      )}
    </main>
  )
}
