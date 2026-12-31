import { useId } from 'react'
import type { ChangeEvent } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { usePhotoCapture } from './usePhotoCapture'
import type { CompressedPhoto } from './compressImage'

type Props = {
  onConfirm: (photo: CompressedPhoto) => void
  onCancel?: () => void
  disabled?: boolean
}

/**
 * Photo capture step: file input with camera capture, compression loading and
 * error states, preview with retake/confirm actions at the bottom (thumb reach).
 * The parent owns upload; confirming does not revoke the preview URL.
 */
export default function CapturePhoto({ onConfirm, onCancel, disabled }: Props) {
  const inputId = useId()
  const { status, error, result, previewUrl, selectFile, reset } = usePhotoCapture()

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Reset the value so choosing the same file again still fires change.
    event.target.value = ''
    if (file) {
      void selectFile(file)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        {status === 'compressing' && <LoadingState message={en.photoCapture.compressing} />}

        {status === 'error' && error && (
          <ErrorState message={error} onRetry={() => document.getElementById(inputId)?.click()} />
        )}

        {status === 'ready' && result && previewUrl && (
          <img src={previewUrl} alt={en.photoCapture.previewAlt} className="w-full rounded-lg" />
        )}

        {status === 'ready' && result && (
          <p className="text-sm text-text-muted">
            {result.width} × {result.height}
          </p>
        )}

        {(status === 'idle' || status === 'error') && (
          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-transparent bg-accent px-4 py-3 text-center font-bold text-[#141C30] hover:brightness-105 focus-within:ring-2 focus-within:ring-accent-text focus-within:ring-offset-2">
            {/* sr-only keeps the input in the tab order and focusable while
                visually hidden; the wrapping label gives it a single accessible
                name (the visible button text) without htmlFor duplication. */}
            <input
              id={inputId}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="sr-only"
            />
            {en.photoCapture.chooseButton}
          </label>
        )}
      </Card>

      <div className="flex flex-col gap-2">
        {status === 'ready' && result && (
          <>
            <Button onClick={() => onConfirm(result)} disabled={disabled}>
              {en.photoCapture.confirm}
            </Button>
            <Button variant="secondary" onClick={reset}>
              {en.photoCapture.retake}
            </Button>
          </>
        )}

        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {en.photoCapture.cancel}
          </Button>
        )}
      </div>
    </div>
  )
}
