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
import { en } from '../i18n/en'
import { COUNTRIES, countryName } from '../lib/countries'
import { formatDate } from '../lib/formatDate'

type Props = {
  editionId: string
  onCreated: (find: FindDto) => void
  onCancel: () => void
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
export default function FindForm({ editionId, onCreated, onCancel }: Props) {
  const [photo, setPhoto] = useState<CompressedPhoto | null>(null)
  const [placeText, setPlaceText] = useState('')
  const [countryCode, setCountryCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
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

    try {
      // Upload the photo first, unless we already uploaded it for this selection.
      let photoId = uploadedPhotoId
      if (!photoId) {
        const uploadedPhoto = await uploadPhoto({
          editionId,
          file: photo.full,
          preview: photo.preview,
        })
        photoId = uploadedPhoto.id
        setUploadedPhotoId(photoId)
      }

      // Create the find with optional place and country.
      const trimmedPlace = placeText.trim()
      const find = await createFind({
        editionId,
        photoId,
        clientFoundAt: scanTime,
        placeText: trimmedPlace || undefined,
        placeCountry: countryCode || undefined,
      })

      onCreated(find)
    } catch (err: unknown) {
      setError(errorMessageFor(err))
    } finally {
      setSaving(false)
    }
  }

  // Step 1: capture photo.
  if (!photo) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="m-0 text-lg font-bold">{en.findForm.photoStepHeading}</h2>
        <CapturePhoto onConfirm={handlePhotoConfirmed} onCancel={onCancel} disabled={saving} />
      </div>
    )
  }

  // Step 2: details form.
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
