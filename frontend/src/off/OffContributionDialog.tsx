import { useEffect, useState } from 'react'
import { getOffContribution, contributeToOff } from '../api/offContribution'
import type { OffContributionResult, OffContributionStatus } from '../api/offContribution'
import { photoUrl } from '../api/photos'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { en } from '../i18n/en'

export type OffPhotoOption = { id: string }

type Props = {
  editionId: string
  /** Own photos on this edition that may be offered as the front photo. */
  photos?: OffPhotoOption[]
  onClose: () => void
}

/**
 * Opt-in Open Food Facts contribution dialog (E10-S1, ADR-016).
 * Eligibility is fetched only when the dialog is opened (after a save).
 * Nothing is sent unless the user confirms; a failure never blocks the save.
 */
export default function OffContributionDialog({ editionId, photos = [], onClose }: Props) {
  const [status, setStatus] = useState<OffContributionStatus | null>(null)
  const [checkFailed, setCheckFailed] = useState(false)
  const [checkAttempt, setCheckAttempt] = useState(0)
  const [size, setSize] = useState('')
  const [includePhoto, setIncludePhoto] = useState(false)
  const [photoId, setPhotoId] = useState<string | null>(null)
  const [photoConsent, setPhotoConsent] = useState(false)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<OffContributionResult | null>(null)

  useEffect(() => {
    let cancelled = false
    getOffContribution(editionId)
      .then((value) => {
        if (!cancelled) setStatus(value)
      })
      .catch(() => {
        if (!cancelled) setCheckFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [editionId, checkAttempt])

  const eligible = status?.enabled === true && status?.eligible === true
  const canConfirm =
    eligible &&
    !sending &&
    size.trim().length > 0 &&
    size.trim().length <= 50 &&
    (!includePhoto || (photoId !== null && photoConsent))

  const handleSubmit = async () => {
    if (!canConfirm) return
    setSending(true)
    setResult(null)
    try {
      const value = await contributeToOff(editionId, {
        size: size.trim(),
        includePhoto,
        ...(includePhoto ? { photoId: photoId ?? undefined, photoConsent } : {}),
      })
      setResult(value)
    } catch {
      setResult({ status: 'failed' })
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={en.offContribution.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center"
    >
      <Card className="flex w-full max-w-md flex-col gap-4">
        <h2 className="m-0 text-lg font-bold">{en.offContribution.title}</h2>
        <p className="m-0 text-sm">{en.offContribution.intro}</p>
        <p className="m-0 text-sm">{en.offContribution.consentText}</p>

        {!status && !checkFailed && (
          <p role="status" className="m-0 text-sm">
            {en.offContribution.checking}
          </p>
        )}
        {checkFailed && (
          <div className="flex flex-col gap-2">
            <p role="alert" className="m-0 text-sm text-warning-text">
              {en.offContribution.checkFailed}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                setCheckFailed(false)
                setCheckAttempt((n) => n + 1)
              }}
            >
              {en.offContribution.retryButton}
            </Button>
          </div>
        )}
        {status && !status.enabled && (
          <p role="status" className="m-0 text-sm">
            {en.offContribution.disabledMessage}
          </p>
        )}
        {status?.enabled && status.reason === 'already-exists' && (
          <p role="status" className="m-0 text-sm">
            {en.offContribution.alreadyExistsMessage}
          </p>
        )}
        {status?.enabled && status.reason === 'no-ean' && (
          <p role="status" className="m-0 text-sm">
            {en.offContribution.noEanMessage}
          </p>
        )}

        {eligible && !result && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="off-contribution-size" className="text-sm font-bold">
                {en.offContribution.sizeLabel}
              </label>
              <input
                id="off-contribution-size"
                type="text"
                maxLength={50}
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder={en.offContribution.sizePlaceholder}
                className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-base text-text"
              />
            </div>

            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={includePhoto}
                onChange={(e) => {
                  setIncludePhoto(e.target.checked)
                  if (!e.target.checked) setPhotoConsent(false)
                }}
              />
              {en.offContribution.includePhotoLabel}
            </label>

            {includePhoto && (
              <>
                {photos.length === 0 ? (
                  <p className="m-0 text-sm">{en.offContribution.noPhotos}</p>
                ) : (
                  <fieldset className="flex flex-col gap-2">
                    <legend className="text-sm font-bold">{en.offContribution.photoLabel}</legend>
                    {photos.map((photo, index) => (
                      <label key={photo.id} className="flex min-h-11 items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name="off-contribution-photo"
                          className="h-5 w-5"
                          checked={photoId === photo.id}
                          onChange={() => setPhotoId(photo.id)}
                        />
                        <img
                          src={photoUrl(photo.id, true)}
                          alt={en.offContribution.photoOptionLabel.replace(
                            '{index}',
                            String(index + 1),
                          )}
                          className="h-11 w-11 rounded object-cover"
                        />
                        {en.offContribution.photoOptionLabel.replace('{index}', String(index + 1))}
                      </label>
                    ))}
                  </fieldset>
                )}
                <label className="flex min-h-11 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 shrink-0"
                    checked={photoConsent}
                    onChange={(e) => setPhotoConsent(e.target.checked)}
                  />
                  {en.offContribution.photoConsentLabel}
                </label>
              </>
            )}

            <Button onClick={handleSubmit} disabled={!canConfirm} loading={sending}>
              {sending ? en.offContribution.sending : en.offContribution.confirmButton}
            </Button>
          </div>
        )}

        {result && (
          <div className="flex flex-col gap-3">
            {result.status === 'sent' && (
              <p role="status" className="m-0 text-sm">
                {en.offContribution.sentMessage}
              </p>
            )}
            {result.status === 'already-exists' && (
              <p role="status" className="m-0 text-sm">
                {en.offContribution.alreadyExistsResult}
              </p>
            )}
            {result.status === 'disabled' && (
              <p role="status" className="m-0 text-sm">
                {en.offContribution.disabledMessage}
              </p>
            )}
            {result.status === 'failed' &&
              (result.message?.includes('photo could not be sent') ? (
                <p role="alert" className="m-0 text-sm text-warning-text">
                  {en.offContribution.photoFailedMessage}
                </p>
              ) : (
                <p role="alert" className="m-0 text-sm text-warning-text">
                  {en.offContribution.failedMessage}
                </p>
              ))}
            {result.status === 'failed' && (
              <Button onClick={() => setResult(null)}>{en.offContribution.retryButton}</Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              {en.offContribution.close}
            </Button>
          </div>
        )}

        {!result && (
          <Button variant="ghost" onClick={onClose}>
            {en.offContribution.cancelButton}
          </Button>
        )}
      </Card>
    </div>
  )
}
