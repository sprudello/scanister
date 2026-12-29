import { useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'

type Props = {
  inviteUrl?: string
  inviteCode?: string
  onDismiss?: () => void
}

const screenshots = [
  {
    file: 'safari-add-to-home.png',
    caption: en.installGuide.screenshotSafariAddToHome,
  },
  {
    file: 'invite-code-copy.png',
    caption: en.installGuide.screenshotInviteCodeCopy,
  },
  {
    file: 'passkey-registration.png',
    caption: en.installGuide.screenshotPasskeyRegistration,
  },
  {
    file: 'push-permission.png',
    caption: en.installGuide.screenshotPushPermission,
  },
] as const

export default function InstallGuide({ inviteUrl, inviteCode, onDismiss }: Props) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)

  const valueToCopy = inviteUrl ?? inviteCode
  const hasValue = Boolean(valueToCopy)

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
        <h1 className="text-2xl font-bold text-accent">{en.installGuide.title}</h1>
      </header>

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
              className="min-h-11 flex-1 rounded-lg border border-white/10 bg-card px-3 py-2 text-base text-text"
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
            <p aria-live="polite" className="text-sm text-accent">
              {en.common.copied}
            </p>
          )}
          {copyError && <p className="text-sm text-red-400">{copyError}</p>}
        </Card>
      )}

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.installGuide.screenshotsTitle}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {screenshots.map((shot) => (
            <figure key={shot.file} className="m-0 flex flex-col gap-2">
              <img
                src={`/docs/images/install/${shot.file}`}
                alt={`${shot.caption} — ${en.installGuide.placeholderNotice}`}
                loading="lazy"
                className="w-full rounded-lg border border-white/10 bg-card"
              />
              <figcaption className="text-sm font-bold">{shot.caption}</figcaption>
              <p className="text-xs text-text-muted">{en.installGuide.placeholderNotice}</p>
            </figure>
          ))}
        </div>
      </Card>

      <div className="flex flex-col gap-2">
        <a
          href="/docs/device-testing.md"
          target="_blank"
          rel="noreferrer"
          className="text-accent underline hover:text-accent/80"
        >
          {en.installGuide.deviceChecklistLink}
        </a>
      </div>

      {onDismiss && (
        <Button variant="secondary" onClick={onDismiss}>
          {en.installGuide.skip}
        </Button>
      )}
    </main>
  )
}
