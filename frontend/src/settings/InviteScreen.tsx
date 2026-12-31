import { useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { createInvite } from '../api/invites'
import type { CreatedInvite } from '../api/invites'
import { userFacingError } from '../lib/errors'
import { formatDateTime } from '../lib/formatDate'

export default function InviteScreen() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreatedInvite | null>(null)
  const [copied, setCopied] = useState(false)

  const handleCreate = async () => {
    setError(null)
    setBusy(true)
    try {
      const result = await createInvite()
      setCreated(result)
      setCopied(false)
    } catch (err: unknown) {
      setError(userFacingError(err, en.inviteCreate.errors.createFailed))
    } finally {
      setBusy(false)
    }
  }

  const handleCopy = async () => {
    if (!created) return
    try {
      await navigator.clipboard.writeText(created.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError(en.inviteCreate.errors.copyFailed)
    }
  }

  const handleShare = async () => {
    if (!created) return

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: en.inviteCreate.shareTitle, url: created.url })
      } catch (err: unknown) {
        // User dismissing the share sheet is not an error; anything else is.
        if (!(err instanceof Error && err.name === 'AbortError')) {
          setError(en.inviteCreate.errors.shareFailed)
        }
      }
      return
    }

    // No Web Share API: fall back to copying the link to the clipboard.
    await handleCopy()
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="m-0 text-2xl font-bold text-accent-text">{en.inviteCreate.title}</h1>
      <p className="m-0 text-sm text-text-muted">{en.inviteCreate.description}</p>
      <Button type="button" onClick={handleCreate} loading={busy}>
        {busy ? en.inviteCreate.creating : en.inviteCreate.createButton}
      </Button>
      {error && (
        <p role="alert" className="m-0 text-sm text-danger">
          {error}
        </p>
      )}
      {created && (
        <Card className="flex flex-col gap-2">
          <label htmlFor="invite-url" className="text-sm text-text-muted">
            {en.inviteCreate.createdLabel}
          </label>
          <div className="flex gap-2">
            <input
              id="invite-url"
              type="text"
              value={created.url}
              readOnly
              className="min-h-11 flex-1 rounded-lg border border-text/25 bg-card px-3 py-2 text-base text-text"
            />
            <Button type="button" variant="secondary" onClick={handleCopy}>
              {copied ? en.common.copied : en.common.copy}
            </Button>
          </div>
          <Button type="button" variant="secondary" onClick={handleShare}>
            {en.inviteCreate.shareButton}
          </Button>
          <p className="m-0 text-xs text-text-muted">
            {en.inviteCreate.expires.replace('{date}', formatDateTime(created.expiresAt))}
          </p>
        </Card>
      )}
    </div>
  )
}
