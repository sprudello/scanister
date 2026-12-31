import { useState, useEffect } from 'react'
import CapturePhoto from '../photos/CapturePhoto'
import type { CompressedPhoto } from '../photos/compressImage'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { submitSyncMutation } from '../api/sync'
import {
  blobToBase64,
  enqueueOutboxMutation,
  createClientMutationId,
  resolveLocalId,
} from '../offline/Outbox'
import { notifyCatalogueMutation } from '../offline/SyncManager'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { en } from '../i18n/en'

type Props = {
  editionId: string
  editionName: string
  onAdded: () => void
  onCancel: () => void
}

/**
 * Extra photo form for adding a second or subsequent photo to an edition the user
 * already owns. Handles online submit, offline queueing, retry with stable mutation id,
 * and unmount cancellation guard.
 */
export default function ExtraPhotoForm({ editionId, editionName, onAdded, onCancel }: Props) {
  const [photo, setPhoto] = useState<CompressedPhoto | null>(null)
  const [status, setStatus] = useState<'idle' | 'saving' | 'success' | 'queued' | 'error'>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const online = useOnlineStatus()

  // Stable client mutation ID for retry; created once on first submit attempt.
  const [clientMutationId, setClientMutationId] = useState<string | null>(null)

  // Unmount cancellation guard: prevents state updates and notify after unmount.
  // A mutable lifetime object is used instead of a boolean state because the
  // async handlers capture the state value from their render closure, which
  // would still read `true` after an unmount cleanup setState(false).
  const [lifetime] = useState(() => ({ active: true }))
  useEffect(() => {
    return () => {
      lifetime.active = false
    }
  }, [lifetime])

  /**
   * Handle photo confirmation: submit online or queue offline.
   */
  async function handleConfirm(compressedPhoto: CompressedPhoto) {
    if (status === 'saving') return

    setPhoto(compressedPhoto)
    setStatus('saving')
    setErrorMessage(null)

    // Create stable mutation ID on first attempt; reuse on retry.
    const mutationId = clientMutationId ?? createClientMutationId()
    if (!clientMutationId) {
      setClientMutationId(mutationId)
    }

    // Resolve a pending `local-…` edition id to its server id when the outbox
    // has already reconciled it. An id that is still `local-…` has no server
    // record yet, so submitting it online would 404 (EDITION_NOT_FOUND) and
    // retry forever; queue it instead so the flush reconciles it first.
    let targetEditionId = editionId
    try {
      targetEditionId = await resolveLocalId(editionId)

      if (!lifetime.active) return

      if (online && !targetEditionId.startsWith('local-')) {
        // Online with a server id: convert blobs to base64 and submit directly.
        const fullBase64 = await blobToBase64(compressedPhoto.full)
        const previewBase64 = await blobToBase64(compressedPhoto.preview)

        await submitSyncMutation({
          clientMutationId: mutationId,
          type: 'ADD_EDITION_PHOTO',
          payload: { editionId: targetEditionId },
          photo: { fullBase64, previewBase64 },
        })

        if (!lifetime.active) return

        notifyCatalogueMutation()
        setStatus('success')
      } else {
        // Offline, or the edition is still pending as a `local-…` id: queue
        // in outbox so it syncs once the edition itself is reconciled.
        await enqueueOutboxMutation({
          clientMutationId: mutationId,
          type: 'ADD_EDITION_PHOTO',
          payload: { editionId: targetEditionId },
          name: editionName,
          fullBlob: compressedPhoto.full,
          previewBlob: compressedPhoto.preview,
        })

        if (!lifetime.active) return

        notifyCatalogueMutation()
        setStatus('queued')
      }
    } catch (err: unknown) {
      if (!lifetime.active) return

      // Network error or offline detected during submit: queue in outbox.
      if (isNetworkError(err)) {
        try {
          await enqueueOutboxMutation({
            clientMutationId: mutationId,
            type: 'ADD_EDITION_PHOTO',
            payload: { editionId: targetEditionId },
            name: editionName,
            fullBlob: compressedPhoto.full,
            previewBlob: compressedPhoto.preview,
          })

          if (!lifetime.active) return

          notifyCatalogueMutation()
          setStatus('queued')
        } catch {
          // Enqueue failed: show error and allow retry.
          if (!lifetime.active) return

          setErrorMessage(en.knownBarcode.photoFailed)
          setStatus('error')
        }
      } else {
        // Non-network error: show error and allow retry keeping photo.
        if (!lifetime.active) return

        setErrorMessage(en.knownBarcode.photoFailed)
        setStatus('error')
      }
    }
  }

  /**
   * Retry after an error; keeps the same clientMutationId for idempotency.
   */
  function handleRetry() {
    if (photo) {
      void handleConfirm(photo)
    }
  }

  /**
   * Cancel action: call onCancel to close or navigate away.
   */
  function handleCancel() {
    onCancel()
  }

  // Success or queued state: show Continue/Done and Cancel buttons.
  if (status === 'success' || status === 'queued') {
    return (
      <div className="flex flex-col gap-4">
        <Card>
          <p role="status" className="text-text">
            {status === 'success' ? en.knownBarcode.photoAdded : en.knownBarcode.photoSavedOffline}
          </p>
        </Card>

        <div className="flex flex-col gap-2">
          <Button onClick={onAdded}>{en.knownBarcode.back}</Button>
          <Button variant="ghost" onClick={handleCancel}>
            {en.wrongProduct.cancel}
          </Button>
        </div>
      </div>
    )
  }

  // Error state: show error message and retry button.
  if (status === 'error' && errorMessage) {
    return (
      <div className="flex flex-col gap-4">
        <Card>
          <ErrorState message={errorMessage} onRetry={handleRetry} />
        </Card>

        <Button variant="ghost" onClick={handleCancel}>
          {en.wrongProduct.cancel}
        </Button>
      </div>
    )
  }

  // Saving state: show loading indicator.
  if (status === 'saving') {
    return (
      <div className="flex flex-col gap-4">
        <Card>
          <LoadingState message={en.common.loading} />
        </Card>

        <Button variant="ghost" onClick={handleCancel}>
          {en.wrongProduct.cancel}
        </Button>
      </div>
    )
  }

  // Idle state: show CapturePhoto for new photo.
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <h2 className="mb-3 text-lg font-bold text-text">
          {en.knownBarcode.addAnotherPhotoButton}
        </h2>
        <p className="text-sm text-text-muted">{editionName}</p>
      </Card>

      <CapturePhoto onConfirm={(photo) => void handleConfirm(photo)} onCancel={handleCancel} />
    </div>
  )
}
