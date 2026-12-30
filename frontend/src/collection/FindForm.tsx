import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../api/client'
import { uploadPhoto } from '../api/photos'
import { createFind } from '../api/collection'
import type { FindDto } from '../api/collection'
import CapturePhoto from '../photos/CapturePhoto'
import type { CompressedPhoto } from '../photos/compressImage'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import { enqueueOutboxMutation } from '../offline/Outbox'
import { notifyCatalogueMutation } from '../offline/SyncManager'
import { navigate } from '../app/router'
import { en } from '../i18n/en'
import { COUNTRIES, countryName } from '../lib/countries'
import { formatDate } from '../lib/formatDate'
import { isNetworkError } from '../lib/errors'
import useOnlineStatus from '../lib/useOnlineStatus'

type Props = {
  editionId: string
  onCreated: (find: FindDto) => void
  onCancel: () => void
  /** Optional edition name for the queued outbox entry label. */
  editionName?: string
  /** Called after the find was queued in the outbox (offline or network fallback). */
  onQueued?: () => void
}

/** Map known find/photo error codes to friendly messages. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'FIND_ALREADY_EXISTS':
        return en.findForm.errors.alreadyExists
      case 'PHOTO_NOT_OWNED':
        return en.findForm.errors.photoNotOwned
      case 'PHOTO_EDITION_MISMATCH':
        return en.findForm.errors.photoEditionMismatch
      case 'PHOTO_ALREADY_USED':
        return en.findForm.errors.photoAlreadyUsed
      default:
        return error.message || en.findForm.errors.saveFailed
    }
  }
  return en.findForm.errors.saveFailed
}

/**
 * Find form (E1-S7): two-step flow to add a find for an edition.
 * Step 1: capture photo with CapturePhoto component.
 * Step 2: optional place text + country select, then upload and create find.
 */
export default function FindForm({ editionId, onCreated, onCancel, editionName, onQueued }: Props) {
  const online = useOnlineStatus()
  const [photo, setPhoto] = useState<CompressedPhoto | null>(null)
  const [placeText, setPlaceText] = useState('')
  const [countryCode, setCountryCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  // True once the find was queued in the outbox because the network was down.
  const [queued, setQueued] = useState(false)
  // Holds the id of the photo already uploaded for the current photo selection.
  // Cleared when the user retakes or selects a new photo so the next submit uploads again.
  const [uploadedPhotoId, setUploadedPhotoId] = useState<string | null>(null)

  // Capture time when form opened (shown formatted in step 2).
  const [scanTime] = useState(() => new Date().toISOString())

  // Object URL for the preview image; revoked when replaced or on unmount.
  const previewUrlRef = useRef<string | null>(null)

  /** Revoke the previous object URL and set a new one (or clear both with null). */
  const updatePreview = (url: string | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
    }
    previewUrlRef.current = url
    setPreviewUrl(url)
  }

  // Revoke the object URL when the component unmounts.
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
      }
    }
  }, [])

  const handlePhotoConfirmed = (captured: CompressedPhoto) => {
    updatePreview(URL.createObjectURL(captured.full))
    setPhoto(captured)
    // A new photo invalidates any previously uploaded photo id.
    setUploadedPhotoId(null)
    setError(null)
  }

  const handleRetake = () => {
    updatePreview(null)
    setPhoto(null)
    setUploadedPhotoId(null)
    setError(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!photo) return

    setSaving(true)
    setError(null)

    // Build the outbox payload once; shared by both offline enqueue paths.
    const trimmedPlace = placeText.trim()
    const outboxPayload: Record<string, unknown> = {
      editionId,
      clientFoundAt: scanTime,
      ...(trimmedPlace ? { placeText: trimmedPlace } : {}),
      ...(countryCode ? { placeCountry: countryCode } : {}),
    }

    /** Queue the find in the outbox so it syncs when back online. */
    const enqueueFind = async (): Promise<void> => {
      await enqueueOutboxMutation({
        type: 'CREATE_FIND',
        payload: outboxPayload,
        name: editionName?.trim() || en.outbox.types.CREATE_FIND,
        scanTime,
        fullBlob: photo.full,
        previewBlob: photo.preview,
      })
      setQueued(true)
    }

    // Offline: skip the network calls entirely and queue the find directly.
    if (!online) {
      try {
        await enqueueFind()
        onQueued?.()
      } catch (err: unknown) {
        setError(errorMessageFor(err))
      } finally {
        setSaving(false)
      }
      return
    }

    try {
      // Upload the photo first, unless we already uploaded it for this selection.
      let photoId = uploadedPhotoId
      if (!photoId) {
        try {
          const uploadedPhoto = await uploadPhoto({
            editionId,
            file: photo.full,
            preview: photo.preview,
          })
          photoId = uploadedPhoto.id
          setUploadedPhotoId(photoId)
        } catch (err: unknown) {
          // Network unavailable: queue the find (the server mutation creates its
          // own photo atomically). Non-network errors keep the normal path.
          if (isNetworkError(err)) {
            await enqueueFind()
            onQueued?.()
            return
          }
          throw err
        }
      }

      // Create the find with optional place and country.
      try {
        const find = await createFind({
          editionId,
          photoId,
          clientFoundAt: scanTime,
          placeText: trimmedPlace || undefined,
          placeCountry: countryCode || undefined,
        })

        onCreated(find)
        notifyCatalogueMutation()
      } catch (err: unknown) {
        // Network unavailable after a successful upload: queue the find. The
        // server mutation creates its own photo; the earlier uploaded photo row
        // may remain, which is acceptable.
        if (isNetworkError(err)) {
          await enqueueFind()
          onQueued?.()
          return
        }
        throw err
      }
    } catch (err: unknown) {
      // Enqueue failure or a non-network error: show a friendly message rather
      // than pretending the find was saved.
      setError(errorMessageFor(err))
    } finally {
      setSaving(false)
    }
  }

  // Queued offline: show a success status instead of the form.
  if (queued) {
    return (
      <Card className="flex flex-col gap-3">
        <p role="status" className="m-0 text-sm text-text-muted">
          {en.findForm.savedOffline}
        </p>
        <Button type="button" onClick={() => navigate('/outbox')}>
          {en.outbox.title}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {en.findForm.close}
        </Button>
      </Card>
    )
  }

  // Step 1: capture photo.
  if (!photo) {
    return (
      <div className="flex flex-col gap-4">
        {!online && (
          <p role="status" className="m-0 text-sm text-text-muted">
            {en.offline.findOfflineHint}
          </p>
        )}
        <h2 className="m-0 text-lg font-bold">{en.findForm.photoStepHeading}</h2>
        <CapturePhoto onConfirm={handlePhotoConfirmed} onCancel={onCancel} disabled={saving} />
      </div>
    )
  }

  // Step 2: details form.
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {!online && (
        <p role="status" className="m-0 text-sm text-text-muted">
          {en.offline.findOfflineHint}
        </p>
      )}
      <h2 className="m-0 text-lg font-bold">{en.findForm.detailsStepHeading}</h2>

      {error && <ErrorState message={error} />}

      {/* Photo preview */}
      <Card className="flex flex-col gap-3">
        {previewUrl && (
          <img src={previewUrl} alt={en.findForm.photoPreviewAlt} className="w-full rounded-lg" />
        )}
        <p className="m-0 text-sm text-text-muted">{en.findForm.photoReadyText}</p>
        <Button type="button" variant="secondary" onClick={handleRetake}>
          {en.findForm.retakeButton}
        </Button>
      </Card>

      {/* Scan time (read-only, shown for confirmation) */}
      <div className="flex flex-col gap-1">
        <p className="m-0 text-sm font-bold">{en.findForm.scanTimeLabel}</p>
        <p className="m-0 text-text-muted">{formatDate(scanTime)}</p>
      </div>

      {/* Place text input */}
      <div className="flex flex-col gap-1">
        <label htmlFor="find-place" className="text-sm font-bold">
          {en.findForm.placeLabel}
        </label>
        <input
          id="find-place"
          type="text"
          maxLength={100}
          value={placeText}
          onChange={(e) => setPlaceText(e.target.value)}
          placeholder={en.findForm.placePlaceholder}
          className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text"
        />
      </div>

      {/* Country select */}
      <div className="flex flex-col gap-1">
        <label htmlFor="find-country" className="text-sm font-bold">
          {en.findForm.countryLabel}
        </label>
        <select
          id="find-country"
          value={countryCode}
          onChange={(e) => setCountryCode(e.target.value)}
          className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text"
        >
          <option value="">{en.findForm.noCountryOption}</option>
          {COUNTRIES.map((country) => (
            <option key={country.code} value={country.code}>
              {countryName(country.code)} ({country.code})
            </option>
          ))}
        </select>
      </div>

      {/* Actions at the bottom for thumb reach */}
      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={saving} loading={saving}>
          {saving ? en.findForm.saving : en.findForm.saveButton}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          {en.findForm.cancelButton}
        </Button>
      </div>
    </form>
  )
}
