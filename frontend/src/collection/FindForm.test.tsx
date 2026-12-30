import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import FindForm from './FindForm'
import * as photosApi from '../api/photos'
import * as collectionApi from '../api/collection'
import * as outbox from '../offline/Outbox'
import * as syncManager from '../offline/SyncManager'
import * as router from '../app/router'
import { NetworkError } from '../lib/errors'
import type { CompressedPhoto } from '../photos/compressImage'

vi.mock('../api/photos')
vi.mock('../api/collection')
vi.mock('../offline/Outbox')
vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))
let mockOnline = true
vi.mock('../lib/useOnlineStatus', () => ({
  default: () => mockOnline,
}))
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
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
  return {
    full: new Blob([new Uint8Array(1024)], { type: 'image/jpeg' }),
    preview: new Blob([new Uint8Array(512)], { type: 'image/jpeg' }),
    width: 1024,
    height: 768,
  }
}

/** Pick a country in the CountryPicker: type into the search input, click the result. */
async function pickCountry(query: string, buttonName: string) {
  fireEvent.change(screen.getByLabelText('Country (optional)'), { target: { value: query } })
  const option = await screen.findByRole('button', { name: buttonName })
  fireEvent.click(option)
}

describe('FindForm', () => {
  const onCreated = vi.fn()
  const onCancel = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    // Keep the last-used country from leaking between tests.
    localStorage.clear()
    mockOnline = true
    // Mock URL.createObjectURL and revokeObjectURL for preview.
    window.URL.createObjectURL = vi.fn(
      () => 'blob:mock-url',
    ) as unknown as typeof URL.createObjectURL
    window.URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders CapturePhoto in step 1', () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    expect(screen.getByTestId('capture-photo')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'confirm' })).toBeInTheDocument()
  })

  it('calls onCancel when cancel is clicked in step 1', () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('moves to step 2 after photo is confirmed', async () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)

    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByText('Your find')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('capture-photo')).not.toBeInTheDocument()
  })

  it('renders place text input with label and placeholder in step 2', async () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    const input = screen.getByLabelText('Place (optional)') as HTMLInputElement
    expect(input).toHaveAttribute('placeholder', 'e.g. Berlin, Germany')
    expect(input).toHaveAttribute('maxLength', '100')
  })

  it('renders the country picker with search input and full suggestions list in step 2', async () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Country (optional)')).toBeInTheDocument()
    })
    const input = screen.getByLabelText('Country (optional)') as HTMLInputElement
    expect(input).toBeInTheDocument()
    expect(input).toHaveAttribute('type', 'search')
    // Default is no country selected when nothing was used before (no clear button).
    expect(screen.queryByRole('button', { name: 'Clear country' })).not.toBeInTheDocument()

    // Suggestions list contains at least 240 country buttons, including CH and DE.
    const suggestions = screen.getByRole('list', { name: 'Country suggestions' })
    const buttons = suggestions.querySelectorAll('button')
    expect(buttons.length).toBeGreaterThanOrEqual(240)
    expect(screen.getByRole('button', { name: 'Switzerland (CH)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Germany (DE)' })).toBeInTheDocument()
  })

  it('preselects the last used country from localStorage', async () => {
    // Set a previously used country; the picker should show it as selected.
    localStorage.setItem('scanister.countryPicker.lastUsed', 'CH')
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockResolvedValue({})
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Country (optional)')).toBeInTheDocument()
    })
    // Switzerland is preselected: the selected chip shows it and the clear button is visible.
    // Scope to a span so the match does not collide with the same-text suggestion button.
    expect(screen.getByText('Switzerland (CH)', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear country' })).toBeInTheDocument()

    // Submitting sends the preselected code.
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(mockCreateFind).toHaveBeenCalled()
    })
    const createFindCall = mockCreateFind.mock.calls[0][0]
    expect(createFindCall.placeCountry).toBe('CH')
  })

  it('renders scan time label and formatted date in step 2', async () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByText('Found at')).toBeInTheDocument()
    })
  })

  it('renders photo preview and retake button in step 2', async () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByAltText('Your photo')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Retake photo' })).toBeInTheDocument()
  })

  it('calls onCancel when cancel is clicked in step 2', async () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('returns to step 1 when retake is clicked in step 2', async () => {
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retake photo' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Retake photo' }))

    await waitFor(() => {
      expect(screen.getByTestId('capture-photo')).toBeInTheDocument()
    })
  })

  it('calls uploadPhoto then createFind and onCreated on submit', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockResolvedValue({
      id: 'fnd1',
      editionId: 'e1',
      userId: 'u1',
      displayName: 'Alice',
      photoId: 'p1',
      clientFoundAt: '2026-01-01T10:00:00.000Z',
      effectiveFoundAt: '2026-01-01T10:00:00.000Z',
      receivedAt: '2026-01-01T10:00:01.000Z',
      placeText: 'Berlin, Germany',
      placeCountry: 'DE',
      discoveryBonus: 10,
      isDiscoverer: true,
      createdAt: '2026-01-01T10:00:01.000Z',
    })
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    // Fill in place and country.
    fireEvent.change(screen.getByLabelText('Place (optional)'), {
      target: { value: '  Berlin, Germany  ' },
    })
    await pickCountry('DE', 'Germany (DE)')

    // Submit the form.
    const submitButton = screen.getByRole('button', { name: 'Save find' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(mockUpload).toHaveBeenCalledTimes(1)
      expect(mockCreateFind).toHaveBeenCalledTimes(1)
      expect(onCreated).toHaveBeenCalledTimes(1)
    })

    // Verify uploadPhoto was called with correct args.
    const uploadCall = mockUpload.mock.calls[0][0]
    expect(uploadCall.editionId).toBe('e1')
    expect(uploadCall.file).toBeInstanceOf(Blob)
    expect(uploadCall.preview).toBeInstanceOf(Blob)

    // Verify createFind was called with correct args (place text trimmed).
    const createFindCall = mockCreateFind.mock.calls[0][0]
    expect(createFindCall.editionId).toBe('e1')
    expect(createFindCall.photoId).toBe('p1')
    expect(createFindCall.placeText).toBe('Berlin, Germany')
    expect(createFindCall.placeCountry).toBe('DE')
    expect(createFindCall.clientFoundAt).toBeDefined()
  })

  it('trims place text before sending', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockResolvedValue({})
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText('Place (optional)'), {
      target: { value: '   Berlin   ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(mockCreateFind).toHaveBeenCalled()
    })

    const createFindCall = mockCreateFind.mock.calls[0][0]
    expect(createFindCall.placeText).toBe('Berlin')
  })

  it('sends undefined for place text when empty', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockResolvedValue({})
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    // Leave place text empty.
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(mockCreateFind).toHaveBeenCalled()
    })

    const createFindCall = mockCreateFind.mock.calls[0][0]
    expect(createFindCall.placeText).toBeUndefined()
  })

  it('sends undefined for country when not selected', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockResolvedValue({})
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Country (optional)')).toBeInTheDocument()
    })

    // Leave country empty.
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(mockCreateFind).toHaveBeenCalled()
    })

    const createFindCall = mockCreateFind.mock.calls[0][0]
    expect(createFindCall.placeCountry).toBeUndefined()
  })

  it('sends undefined for country after selecting then clearing it', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockResolvedValue({})
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Country (optional)')).toBeInTheDocument()
    })

    // Select Germany, then clear it again.
    await pickCountry('DE', 'Germany (DE)')
    fireEvent.click(screen.getByRole('button', { name: 'Clear country' }))

    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(mockCreateFind).toHaveBeenCalled()
    })

    const createFindCall = mockCreateFind.mock.calls[0][0]
    expect(createFindCall.placeCountry).toBeUndefined()
  })

  it('shows friendly error message for FIND_ALREADY_EXISTS', async () => {
    const { ApiError } = await import('../api/client')
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi
      .fn()
      .mockRejectedValue(new ApiError(409, 'FIND_ALREADY_EXISTS', 'Already exists'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(
      screen.getByText('You already have this edition in your collection.'),
    ).toBeInTheDocument()
  })

  it('shows error message for other errors and allows retry without re-uploading', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p1',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: null,
        placeCountry: null,
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-01T10:00:01.000Z',
      })
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    // First submit: upload succeeds, createFind fails.
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Could not save the find. Please try again.')).toBeInTheDocument()

    // Retry: uploadPhoto must NOT be called again; only createFind is retried.
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1)
    })
    expect(mockUpload).toHaveBeenCalledTimes(1)
    expect(mockCreateFind).toHaveBeenCalledTimes(2)
  })

  it('re-uploads when a new photo is selected after a failed attempt', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p2',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: null,
        placeCountry: null,
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-01T10:00:01.000Z',
      })
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    // First submit fails.
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    // Retake and confirm a new photo, then submit again.
    fireEvent.click(screen.getByRole('button', { name: 'Retake photo' }))
    await waitFor(() => {
      expect(screen.getByTestId('capture-photo')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1)
    })
    // uploadPhoto called twice: once for the original, once for the retake.
    expect(mockUpload).toHaveBeenCalledTimes(2)
    expect(mockCreateFind).toHaveBeenCalledTimes(2)
  })

  it('disables submit button while saving', async () => {
    let resolveUpload: ((value: { id: string }) => void) | null = null
    const mockUpload = vi.fn().mockImplementation(
      () =>
        new Promise<{ id: string }>((resolve) => {
          resolveUpload = resolve
        }),
    )
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockResolvedValue({} as never)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    const submitButton = screen.getByRole('button', { name: 'Save find' })
    fireEvent.click(submitButton)

    // Button should be disabled while saving.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    })

    // Resolve the pending upload so no dangling promise remains at test end.
    resolveUpload!({ id: 'p1' })
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1)
    })
  })

  // -------------------------------------------------------------------------
  // Offline enqueue (E2-S3)
  // -------------------------------------------------------------------------

  it('enqueues CREATE_FIND when uploadPhoto fails with a network error', async () => {
    const mockUpload = vi.fn().mockRejectedValue(new NetworkError('offline'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText('Place (optional)'), {
      target: { value: '  Berlin, Germany  ' },
    })
    await pickCountry('DE', 'Germany (DE)')
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })

    const enqueueCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
    expect(enqueueCall.type).toBe('CREATE_FIND')
    expect(enqueueCall.name).toBe('Find')
    expect(enqueueCall.scanTime).toBeDefined()
    expect(enqueueCall.fullBlob).toBeInstanceOf(Blob)
    expect(enqueueCall.previewBlob).toBeInstanceOf(Blob)
    const payload = enqueueCall.payload as Record<string, unknown>
    expect(payload.editionId).toBe('e1')
    expect(payload.clientFoundAt).toBeDefined()
    expect(payload.placeText).toBe('Berlin, Germany')
    expect(payload.placeCountry).toBe('DE')

    // Saved-offline status shown; onCreated not called; no raw error.
    expect(
      screen.getByText('Saved offline. It will sync when you are back online.'),
    ).toBeInTheDocument()
    expect(onCreated).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('uses editionName as the outbox label when provided', async () => {
    const mockUpload = vi.fn().mockRejectedValue(new NetworkError('offline'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(
      <FindForm
        editionId="e1"
        onCreated={onCreated}
        onCancel={onCancel}
        editionName="Summer Edition 330ml"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })

    const enqueueCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
    expect(enqueueCall.name).toBe('Summer Edition 330ml')
  })

  it('falls back to the generic label when editionName is blank', async () => {
    const mockUpload = vi.fn().mockRejectedValue(new NetworkError('offline'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} editionName="   " />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })

    const enqueueCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
    expect(enqueueCall.name).toBe('Find')
  })

  it('enqueues CREATE_FIND when createFind fails with a network error after upload succeeds', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockRejectedValue(new NetworkError('offline'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })

    // uploadPhoto called once; createFind called once; then enqueued.
    expect(mockUpload).toHaveBeenCalledTimes(1)
    expect(mockCreateFind).toHaveBeenCalledTimes(1)
    const enqueueCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
    expect(enqueueCall.type).toBe('CREATE_FIND')
    expect(enqueueCall.fullBlob).toBeInstanceOf(Blob)
    expect(enqueueCall.previewBlob).toBeInstanceOf(Blob)
    expect(
      screen.getByText('Saved offline. It will sync when you are back online.'),
    ).toBeInTheDocument()
    expect(onCreated).not.toHaveBeenCalled()
  })

  it('shows the save error when enqueueing fails', async () => {
    const mockUpload = vi.fn().mockRejectedValue(new NetworkError('offline'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(outbox.enqueueOutboxMutation).mockRejectedValue(new Error('db write failed'))

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Could not save the find. Please try again.')).toBeInTheDocument()
    expect(
      screen.queryByText('Saved offline. It will sync when you are back online.'),
    ).not.toBeInTheDocument()
  })

  it('does not enqueue on a non-network ApiError and shows the friendly message', async () => {
    const { ApiError } = await import('../api/client')
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi
      .fn()
      .mockRejectedValue(new ApiError(409, 'FIND_ALREADY_EXISTS', 'Already exists'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(
      screen.getByText('You already have this edition in your collection.'),
    ).toBeInTheDocument()
    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
  })

  it('navigates to the outbox and closes from the queued status', async () => {
    const mockUpload = vi.fn().mockRejectedValue(new NetworkError('offline'))
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(
        screen.getByText('Saved offline. It will sync when you are back online.'),
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Waiting to sync' }))
    expect(router.navigate).toHaveBeenCalledWith('/outbox')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  // -------------------------------------------------------------------------
  // Offline support (E2-S7)
  // -------------------------------------------------------------------------

  it('shows offline hint in step 1 when offline', () => {
    mockOnline = false
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    expect(
      screen.getByText('Offline — your find will be saved on this phone and uploaded when online.'),
    ).toBeInTheDocument()
  })

  it('shows offline hint in step 2 when offline', async () => {
    mockOnline = false
    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(
        screen.getByText(
          'Offline — your find will be saved on this phone and uploaded when online.',
        ),
      ).toBeInTheDocument()
    })
  })

  it('enqueues CREATE_FIND with full payload when offline without calling network APIs', async () => {
    mockOnline = false
    const onQueued = vi.fn()
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(
      <FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} onQueued={onQueued} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText('Place (optional)'), {
      target: { value: '  Berlin, Germany  ' },
    })
    await pickCountry('DE', 'Germany (DE)')
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })

    const enqueueCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
    expect(enqueueCall.type).toBe('CREATE_FIND')
    expect(enqueueCall.fullBlob).toBeInstanceOf(Blob)
    expect(enqueueCall.previewBlob).toBeInstanceOf(Blob)
    const payload = enqueueCall.payload as Record<string, unknown>
    expect(payload.editionId).toBe('e1')
    expect(payload.clientFoundAt).toBeDefined()
    expect(payload.placeText).toBe('Berlin, Germany')
    expect(payload.placeCountry).toBe('DE')

    // Network APIs not called; onQueued invoked; saved-offline status shown.
    expect(photosApi.uploadPhoto).not.toHaveBeenCalled()
    expect(collectionApi.createFind).not.toHaveBeenCalled()
    expect(onQueued).toHaveBeenCalledTimes(1)
    expect(
      screen.getByText('Saved offline. It will sync when you are back online.'),
    ).toBeInTheDocument()
  })

  it('calls notifyCatalogueMutation and onCreated on successful online submit', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockResolvedValue({
      id: 'fnd1',
      editionId: 'e1',
      userId: 'u1',
      displayName: 'Alice',
      photoId: 'p1',
      clientFoundAt: '2026-01-01T10:00:00.000Z',
      effectiveFoundAt: '2026-01-01T10:00:00.000Z',
      receivedAt: '2026-01-01T10:00:01.000Z',
      placeText: null,
      placeCountry: null,
      discoveryBonus: 10,
      isDiscoverer: true,
      createdAt: '2026-01-01T10:00:01.000Z',
    })
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)

    render(<FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1)
    })
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
  })

  it('invokes onQueued when network fallback enqueues after upload failure', async () => {
    const mockUpload = vi.fn().mockRejectedValue(new NetworkError('offline'))
    const onQueued = vi.fn()
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(
      <FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} onQueued={onQueued} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })
    expect(onQueued).toHaveBeenCalledTimes(1)
  })

  it('invokes onQueued when network fallback enqueues after createFind failure', async () => {
    const mockUpload = vi.fn().mockResolvedValue({ id: 'p1' })
    const mockCreateFind = vi.fn().mockRejectedValue(new NetworkError('offline'))
    const onQueued = vi.fn()
    vi.mocked(photosApi.uploadPhoto).mockImplementation(mockUpload)
    vi.mocked(collectionApi.createFind).mockImplementation(mockCreateFind)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(
      <FindForm editionId="e1" onCreated={onCreated} onCancel={onCancel} onQueued={onQueued} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Place (optional)')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save find' }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })
    expect(onQueued).toHaveBeenCalledTimes(1)
  })
})
