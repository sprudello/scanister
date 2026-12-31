import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import ExtraPhotoForm from './ExtraPhotoForm'
import * as syncApi from '../api/sync'
import * as outbox from '../offline/Outbox'
import * as syncManager from '../offline/SyncManager'
import { NetworkError } from '../lib/errors'
import type { CompressedPhoto } from '../photos/compressImage'

vi.mock('../api/sync', () => ({
  submitSyncMutation: vi.fn(),
}))
vi.mock('../offline/Outbox', () => ({
  enqueueOutboxMutation: vi.fn(),
  blobToBase64: vi.fn(async () => {
    // Mock implementation for tests: return a fake base64 string.
    return 'ZmFrZWJhc2U2NA=='
  }),
  createClientMutationId: vi.fn(() => 'stable-id-1'),
  resolveLocalId: vi.fn(async (id: string) => id),
}))

// Track the first photo blob so retry tests can verify the same blob is reused.
let firstFullBlob: Blob | null = null
let firstPreviewBlob: Blob | null = null
vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))
let mockOnline = true
vi.mock('../lib/useOnlineStatus', () => ({
  default: () => mockOnline,
}))
vi.mock('../photos/CapturePhoto', () => ({
  default: ({
    onConfirm,
    onCancel,
  }: {
    onConfirm: (photo: CompressedPhoto) => void
    onCancel?: () => void
  }) => (
    <div data-testid="capture-photo">
      <button onClick={() => onConfirm(makePhoto())}>confirm</button>
      {onCancel && <button onClick={onCancel}>cancel</button>}
    </div>
  ),
}))

function makePhoto(): CompressedPhoto {
  const photo = {
    full: new Blob([new Uint8Array(1024)], { type: 'image/jpeg' }),
    preview: new Blob([new Uint8Array(512)], { type: 'image/jpeg' }),
    width: 1024,
    height: 768,
  }
  // Capture the first photo for retry verification.
  if (!firstFullBlob) {
    firstFullBlob = photo.full
    firstPreviewBlob = photo.preview
  }
  return photo
}

describe('ExtraPhotoForm', () => {
  const onAdded = vi.fn()
  const onCancel = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mockOnline = true
    firstFullBlob = null
    firstPreviewBlob = null
    vi.mocked(syncApi.submitSyncMutation).mockResolvedValue({
      status: 'applied',
      clientMutationId: 'stable-id-1',
      type: 'ADD_EDITION_PHOTO',
      result: {},
    })
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
    // Default: no alias known, so ids pass through unchanged.
    vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => id)
  })

  it('renders editionName context and CapturePhoto', () => {
    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )
    expect(screen.getByText('Add another photo')).toBeInTheDocument()
    expect(screen.getByText('Summer Edition')).toBeInTheDocument()
    expect(screen.getByTestId('capture-photo')).toBeInTheDocument()
  })

  it('calls onCancel when cancel is clicked', () => {
    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('submits ADD_EDITION_PHOTO online with correct payload and shows success status', async () => {
    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(syncApi.submitSyncMutation).toHaveBeenCalledWith({
        clientMutationId: 'stable-id-1',
        type: 'ADD_EDITION_PHOTO',
        payload: { editionId: 'e1' },
        photo: { fullBase64: 'ZmFrZWJhc2U2NA==', previewBase64: 'ZmFrZWJhc2U2NA==' },
      })
    })

    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent('Photo added!')
  })

  it('submits online with the resolved server id for a local edition id', async () => {
    vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) =>
      id === 'local-e' ? 'e-server' : id,
    )

    render(
      <ExtraPhotoForm
        editionId="local-e"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(syncApi.submitSyncMutation).toHaveBeenCalledWith({
        clientMutationId: 'stable-id-1',
        type: 'ADD_EDITION_PHOTO',
        payload: { editionId: 'e-server' },
        photo: { fullBase64: 'ZmFrZWJhc2U2NA==', previewBase64: 'ZmFrZWJhc2U2NA==' },
      })
    })

    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent('Photo added!')
  })

  it('queues online when the edition id remains local- after resolution', async () => {
    // resolveLocalId leaves 'local-e' unchanged: no server record exists yet,
    // so an online submit would 404. The photo must be queued instead.
    render(
      <ExtraPhotoForm
        editionId="local-e"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        clientMutationId: 'stable-id-1',
        type: 'ADD_EDITION_PHOTO',
        payload: { editionId: 'local-e' },
        name: 'Summer Edition',
        fullBlob: expect.any(Blob),
        previewBlob: expect.any(Blob),
      })
    })

    expect(syncApi.submitSyncMutation).not.toHaveBeenCalled()
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Photo saved offline. It will sync when you are back online.',
    )
  })

  it('calls onAdded when Continue is clicked after success', async () => {
    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await screen.findByRole('status')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onAdded).toHaveBeenCalledTimes(1)
  })

  it('treats replayed response as success', async () => {
    vi.mocked(syncApi.submitSyncMutation).mockResolvedValue({
      status: 'replayed',
      clientMutationId: 'stable-id-1',
      type: 'ADD_EDITION_PHOTO',
      result: {},
    })

    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(syncApi.submitSyncMutation).toHaveBeenCalled()
    })

    expect(await screen.findByRole('status')).toHaveTextContent('Photo added!')
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
  })

  it('queues in outbox on network error with same clientMutationId and shows offline status', async () => {
    vi.mocked(syncApi.submitSyncMutation).mockRejectedValue(new NetworkError('offline'))

    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        clientMutationId: 'stable-id-1',
        type: 'ADD_EDITION_PHOTO',
        payload: { editionId: 'e1' },
        name: 'Summer Edition',
        fullBlob: expect.any(Blob),
        previewBlob: expect.any(Blob),
      })
    })

    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Photo saved offline. It will sync when you are back online.',
    )
  })

  it('calls onAdded via continue after network error queue', async () => {
    vi.mocked(syncApi.submitSyncMutation).mockRejectedValue(new NetworkError('offline'))

    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await screen.findByRole('status')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onAdded).toHaveBeenCalledTimes(1)
  })

  it('queues directly when offline without calling submitSyncMutation', async () => {
    mockOnline = false

    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        clientMutationId: 'stable-id-1',
        type: 'ADD_EDITION_PHOTO',
        payload: { editionId: 'e1' },
        name: 'Summer Edition',
        fullBlob: expect.any(Blob),
        previewBlob: expect.any(Blob),
      })
    })

    expect(syncApi.submitSyncMutation).not.toHaveBeenCalled()
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Photo saved offline. It will sync when you are back online.',
    )
  })

  it('shows error and allows retry when enqueue fails after network error', async () => {
    vi.mocked(syncApi.submitSyncMutation).mockRejectedValue(new NetworkError('offline'))
    vi.mocked(outbox.enqueueOutboxMutation).mockRejectedValueOnce(new Error('db write failed'))

    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await screen.findByRole('alert')
    expect(screen.getByText('Could not save the photo. Please try again.')).toBeInTheDocument()

    // Retry should work with the same stable id and blob.
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(2)
    })

    const secondCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[1][0]
    expect(secondCall.clientMutationId).toBe('stable-id-1')
    expect(secondCall.fullBlob).toBe(firstFullBlob)
    expect(secondCall.previewBlob).toBe(firstPreviewBlob)

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Photo saved offline. It will sync when you are back online.',
    )
  })

  it('shows error for non-network ApiError and retry resubmits with same clientMutationId', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(syncApi.submitSyncMutation).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_PHOTO', 'Photo already exists'),
    )

    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await screen.findByRole('alert')
    expect(screen.getByText('Could not save the photo. Please try again.')).toBeInTheDocument()
    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()

    // Retry should resubmit with the same clientMutationId.
    vi.mocked(syncApi.submitSyncMutation).mockResolvedValue({
      status: 'applied',
      clientMutationId: 'stable-id-1',
      type: 'ADD_EDITION_PHOTO',
      result: {},
    })
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(syncApi.submitSyncMutation).toHaveBeenCalledTimes(2)
    })

    const secondCall = vi.mocked(syncApi.submitSyncMutation).mock.calls[1][0]
    expect(secondCall.clientMutationId).toBe('stable-id-1')

    // onAdded should not be called until user clicks Continue.
    expect(onAdded).not.toHaveBeenCalled()
  })

  it('prevents duplicate submits while saving', async () => {
    let resolveSubmit: (() => void) | null = null
    vi.mocked(syncApi.submitSyncMutation).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSubmit = () =>
            resolve({
              status: 'applied',
              clientMutationId: 'stable-id-1',
              type: 'ADD_EDITION_PHOTO',
              result: {},
            })
        }),
    )

    render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    // First click starts the save.
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(syncApi.submitSyncMutation).toHaveBeenCalledTimes(1)
    })

    // While saving, CapturePhoto is replaced by LoadingState; no confirm button exists.
    expect(screen.queryByRole('button', { name: 'confirm' })).not.toBeInTheDocument()
    expect(screen.getByText('Loading…')).toBeInTheDocument()

    // Only one submit should have been made.
    expect(syncApi.submitSyncMutation).toHaveBeenCalledTimes(1)

    // Resolve the pending submit.
    resolveSubmit!()
    await screen.findByRole('status')
  })

  it('does not call notify or crash after unmount during async operation', async () => {
    let resolveSubmit: (() => void) | null = null
    vi.mocked(syncApi.submitSyncMutation).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSubmit = () =>
            resolve({
              status: 'applied',
              clientMutationId: 'stable-id-1',
              type: 'ADD_EDITION_PHOTO',
              result: {},
            })
        }),
    )

    const { unmount } = render(
      <ExtraPhotoForm
        editionId="e1"
        editionName="Summer Edition"
        onAdded={onAdded}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(syncApi.submitSyncMutation).toHaveBeenCalled()
    })

    // Unmount before the submit resolves.
    unmount()

    // Resolve after unmount: the isMounted guard must prevent notify and state updates.
    await act(async () => {
      resolveSubmit!()
    })

    // notifyCatalogueMutation should not have been called after unmount.
    expect(syncManager.notifyCatalogueMutation).not.toHaveBeenCalled()
  })
})
