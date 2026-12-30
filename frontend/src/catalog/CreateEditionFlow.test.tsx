import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import CreateEditionFlow from './CreateEditionFlow'
import * as catalogApi from '../api/catalog'
import * as photosApi from '../api/photos'
import * as collectionApi from '../api/collection'
import * as syncApi from '../api/sync'
import * as router from '../app/router'
import * as outbox from '../offline/Outbox'
import * as syncManager from '../offline/SyncManager'
import * as pendingScans from '../offline/PendingScans'
import useOnlineStatus from '../lib/useOnlineStatus'
import { NetworkError } from '../lib/errors'
import type { BrandDetail, BrandWithCounts, FlavourDetail, FlavourWithCounts } from '../api/catalog'
import type { CompressedPhoto } from '../photos/compressImage'
import { en } from '../i18n/en'
import {
  detectSimilarBrands,
  detectSimilarFlavours,
  detectSimilarEditions,
  hasExactLocalDuplicate,
} from './SimilarityDetector'
import type { DetectedBrand, DetectedFlavour, DetectedEdition } from './SimilarityDetector'

vi.mock('../api/catalog')
vi.mock('../api/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/photos')>()
  return { ...actual, uploadPhoto: vi.fn() }
})
vi.mock('../api/collection')
vi.mock('../api/sync', () => ({
  submitSyncMutation: vi.fn(),
}))
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))
vi.mock('../offline/Outbox', () => ({
  enqueueOutboxMutation: vi.fn(),
  enqueueOutboxMutations: vi.fn(),
  blobToBase64: vi.fn(async () => {
    // Mock implementation for tests: return a fake base64 string.
    return 'ZmFrZWJhc2U2NA=='
  }),
  createClientMutationId: vi.fn(() => 'abc123'),
  resolveLocalId: vi.fn(async (id: string) => id),
}))
vi.mock('../offline/PendingScans', () => ({
  deletePendingScan: vi.fn(async () => {}),
}))
vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))
vi.mock('./SimilarityDetector', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./SimilarityDetector')>()
  return {
    ...actual,
    detectSimilarBrands: vi.fn().mockResolvedValue([]),
    detectSimilarFlavours: vi.fn().mockResolvedValue([]),
    detectSimilarEditions: vi.fn().mockResolvedValue([]),
    hasExactLocalDuplicate: vi.fn().mockResolvedValue(false),
  }
})
vi.mock('../photos/CapturePhoto', () => ({
  default: ({ onConfirm }: { onConfirm: (photo: CompressedPhoto) => void }) => (
    <div data-testid="capture-photo">
      <button type="button" onClick={() => onConfirm(makePhoto())}>
        confirm photo
      </button>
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

function makeBrand(
  overrides: Partial<BrandWithCounts> & { id: string; name: string },
): BrandWithCounts {
  return {
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    flavourCount: 1,
    editionCount: 2,
    ...overrides,
  }
}

function makeFlavour(
  overrides: Partial<FlavourWithCounts> & { id: string; name: string },
): FlavourWithCounts {
  return {
    brandId: 'b1',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    editionCount: 1,
    ...overrides,
  }
}

describe('CreateEditionFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(catalogApi.listBrands).mockResolvedValue([])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [],
    })
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [],
    })
    vi.mocked(catalogApi.createBrand).mockResolvedValue({
      ...makeBrand({ id: 'b-new', name: 'New Brand' }),
    })
    vi.mocked(catalogApi.createFlavour).mockResolvedValue(
      makeFlavour({ id: 'f-new', name: 'New Flavour' }),
    )
    vi.mocked(catalogApi.createEdition).mockResolvedValue({
      id: 'e-new',
      flavourId: 'f1',
      name: 'New Edition',
      normalizedName: 'new edition',
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    vi.mocked(catalogApi.createEan).mockResolvedValue({
      code: '4006381333931',
      flavourId: 'f1',
      editionId: null,
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      existing: false,
      flavour: null,
      edition: null,
    })
    vi.mocked(photosApi.uploadPhoto).mockResolvedValue({
      id: 'p1',
      editionId: 'e-new',
      userId: 'u1',
      bytes: 1024,
      previewBytes: 512,
      width: 1024,
      height: 768,
      isTitle: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    vi.mocked(syncApi.submitSyncMutation).mockResolvedValue({
      status: 'applied',
      clientMutationId: 'abc123',
      type: 'CREATE_EDITION_FIND',
      result: { id: 'e-new', find: {} },
    })
    vi.mocked(detectSimilarBrands).mockResolvedValue([])
    vi.mocked(detectSimilarFlavours).mockResolvedValue([])
    vi.mocked(detectSimilarEditions).mockResolvedValue([])
    vi.mocked(hasExactLocalDuplicate).mockResolvedValue(false)
    // Default: online (navigator.onLine true in jsdom); individual tests override.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** Advance fake timers so pending debounce timers fire and effects settle. */
  async function flushDebounce(): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
  }

  // -------------------------------------------------------------------------
  // Brand step
  // -------------------------------------------------------------------------

  it('loads and shows brands on mount', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', editionCount: 5 }),
    ])
    render(<CreateEditionFlow />)

    expect(await screen.findByText('Red Bull')).toBeInTheDocument()
    expect(screen.getByText('5 editions')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Choose a brand' })).toBeInTheDocument()
  })

  it('shows loading state while brands load', () => {
    vi.mocked(catalogApi.listBrands).mockReturnValue(new Promise(() => {}))
    render(<CreateEditionFlow />)

    expect(screen.getByText('Loading brands…')).toBeInTheDocument()
  })

  it('shows error with retry when brands fail to load', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new Error('Network down'))
    render(<CreateEditionFlow />)

    // Generic errors are mapped to the friendly i18n message, not the raw one.
    expect(await screen.findByRole('alert')).toHaveTextContent(en.createEdition.brandsLoadFailed)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => {
      expect(catalogApi.listBrands).toHaveBeenCalledTimes(2)
    })
  })

  it('validates that the brand name is not empty', async () => {
    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: 'Create brand' }))
    expect(screen.getByText('Please enter a brand name.')).toBeInTheDocument()
    expect(catalogApi.createBrand).not.toHaveBeenCalled()
  })

  it('creates a new brand and moves to the flavour step', async () => {
    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

    await waitFor(() => {
      expect(catalogApi.createBrand).toHaveBeenCalledWith({ name: 'New Brand', source: 'OURS' })
    })
    expect(await screen.findByRole('heading', { name: 'Choose a flavour' })).toBeInTheDocument()
    // createBrand called exactly once for the new brand.
    expect(catalogApi.createBrand).toHaveBeenCalledTimes(1)
  })

  it('creates a new brand, new flavour and new edition with createBrand called once', async () => {
    render(<CreateEditionFlow />)

    // New brand -> new flavour -> new edition flow.
    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    await screen.findByLabelText('Flavour name')

    fireEvent.change(screen.getByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
    await screen.findByLabelText('Edition name')

    fireEvent.change(screen.getByLabelText('Edition name'), {
      target: { value: 'My Edition' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

    // createBrand called exactly once (not again in handleCreateFlavour).
    expect(catalogApi.createBrand).toHaveBeenCalledTimes(1)
    // createFlavour called with the brand id from the created brand.
    await waitFor(() => {
      expect(catalogApi.createFlavour).toHaveBeenCalledWith({
        brandId: 'b-new',
        name: 'Original',
        source: 'OURS',
      })
    })
  })

  it('selects the existing brand on DUPLICATE_BRAND with a normalized match and shows a notice', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.createBrand).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_BRAND', 'Brand exists'),
    )
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })

    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'red-bull!' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

    expect(
      await screen.findByText(
        'This brand already exists in the catalogue. Switched to the existing brand.',
      ),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(catalogApi.getBrand).toHaveBeenCalledWith('b1')
    })
  })

  it('shows a friendly error on DUPLICATE_BRAND without a normalized match', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.createBrand).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_BRAND', 'Brand exists'),
    )

    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'Completely Different' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

    expect(await screen.findByText('Brand exists')).toBeInTheDocument()
    expect(catalogApi.getBrand).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // Flavour step
  // -------------------------------------------------------------------------

  it('selecting an existing brand loads its flavours', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original', editionCount: 3 })],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))

    await waitFor(() => {
      expect(catalogApi.getBrand).toHaveBeenCalledWith('b1')
    })
    expect(await screen.findByRole('heading', { name: 'Choose a flavour' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Original/ })).toBeInTheDocument()
    expect(screen.getByText('3 editions')).toBeInTheDocument()
  })

  it('shows only the create-flavour form for a new brand', async () => {
    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

    await waitFor(() => {
      expect(catalogApi.getBrand).not.toHaveBeenCalled()
    })
    expect(await screen.findByLabelText('Flavour name')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Original/ })).not.toBeInTheDocument()
  })

  it('validates that the flavour name is not empty', async () => {
    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    await screen.findByLabelText('Flavour name')

    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
    expect(screen.getByText('Please enter a flavour name.')).toBeInTheDocument()
    expect(catalogApi.createFlavour).not.toHaveBeenCalled()
  })

  it('shows a friendly error on DUPLICATE_FLAVOUR', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.createFlavour).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_FLAVOUR', 'Flavour exists'),
    )

    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    fireEvent.change(await screen.findByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

    expect(
      await screen.findByText('A flavour with this name already exists under this brand.'),
    ).toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Edition step
  // -------------------------------------------------------------------------

  it('selecting an existing flavour loads its editions', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'e1',
          flavourId: 'f1',
          name: 'Summer Edition',
          normalizedName: 'summer edition',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          titlePhotoId: 'p1',
        },
      ],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

    await waitFor(() => {
      expect(catalogApi.getFlavour).toHaveBeenCalledWith('f1')
    })
    expect(await screen.findByAltText('Summer Edition')).toBeInTheDocument()
  })

  it('"Yours" navigates to the edition page with addFind=1', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'e1',
          flavourId: 'f1',
          name: 'Summer Edition',
          normalizedName: 'summer edition',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yours Summer Edition' }))

    expect(router.navigate).toHaveBeenCalledWith('/editions/e1?addFind=1')
  })

  it('"Yours" encodes special characters in the edition id', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'a/b c',
          flavourId: 'f1',
          name: 'Special Edition',
          normalizedName: 'special edition',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Yours Special Edition' }))

    expect(router.navigate).toHaveBeenCalledWith('/editions/a%2Fb%20c?addFind=1')
  })

  it('tapping an edition navigates to the edition page', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'e1',
          flavourId: 'f1',
          name: 'Summer Edition',
          normalizedName: 'summer edition',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open edition Summer Edition' }))

    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('"Add new edition" shows the new-edition form', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add new edition' }))

    expect(await screen.findByLabelText('Edition name')).toBeInTheDocument()
    expect(screen.getByTestId('capture-photo')).toBeInTheDocument()
  })

  it('creates a stub edition without photo and navigates to it (no upload, no find)', async () => {
    render(<CreateEditionFlow />)

    // New brand -> new flavour -> new edition form.
    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    fireEvent.change(await screen.findByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

    fireEvent.change(await screen.findByLabelText('Edition name'), {
      target: { value: 'My Edition' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

    await waitFor(() => {
      expect(catalogApi.createEdition).toHaveBeenCalledWith({
        flavourId: 'f-new',
        name: 'My Edition',
        source: 'OURS',
      })
    })
    await waitFor(() => {
      expect(router.navigate).toHaveBeenCalledWith('/editions/e-new')
    })
    expect(photosApi.uploadPhoto).not.toHaveBeenCalled()
  })

  it('creates an edition with photo: submits CREATE_EDITION_FIND and navigates to the new edition', async () => {
    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    fireEvent.change(await screen.findByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

    fireEvent.change(await screen.findByLabelText('Edition name'), {
      target: { value: 'My Edition' },
    })
    fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
    fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

    await waitFor(() => {
      expect(syncApi.submitSyncMutation).toHaveBeenCalledWith({
        clientMutationId: 'abc123',
        type: 'CREATE_EDITION_FIND',
        payload: expect.objectContaining({
          localId: 'local-abc123',
          flavourId: 'f-new',
          name: 'My Edition',
          source: 'OURS',
        }),
        photo: { fullBase64: expect.any(String), previewBase64: expect.any(String) },
      })
    })
    await waitFor(() => {
      expect(router.navigate).toHaveBeenCalledWith('/editions/e-new')
    })
  })

  it('redirects to the existing edition on DUPLICATE_EDITION from submitSyncMutation', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(syncApi.submitSyncMutation).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_EDITION', 'Edition exists', { existingEditionId: 'e-existing' }),
    )

    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    fireEvent.change(await screen.findByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

    fireEvent.change(await screen.findByLabelText('Edition name'), {
      target: { value: 'Duplicate Name' },
    })
    fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
    fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

    await waitFor(() => {
      expect(router.navigate).toHaveBeenCalledWith('/editions/e-existing')
    })
  })

  it('redirects to the existing edition on DUPLICATE_EDITION', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.createEdition).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_EDITION', 'Edition exists', { existingEditionId: 'e-existing' }),
    )

    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    fireEvent.change(await screen.findByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

    fireEvent.change(await screen.findByLabelText('Edition name'), {
      target: { value: 'Duplicate Name' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

    await waitFor(() => {
      expect(router.navigate).toHaveBeenCalledWith('/editions/e-existing')
    })
  })

  it('encodes special characters in existingEditionId on DUPLICATE_EDITION redirect', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.createEdition).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_EDITION', 'Edition exists', { existingEditionId: 'a/b c' }),
    )

    render(<CreateEditionFlow />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    fireEvent.change(await screen.findByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

    fireEvent.change(await screen.findByLabelText('Edition name'), {
      target: { value: 'Duplicate Name' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

    await waitFor(() => {
      expect(router.navigate).toHaveBeenCalledWith('/editions/a%2Fb%20c')
    })
  })

  // -------------------------------------------------------------------------
  // EAN attach
  // -------------------------------------------------------------------------

  it('attaches the EAN to an existing flavour with code, flavourId and source', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })

    render(<CreateEditionFlow ean="4006381333931" source="OPEN_FOOD_FACTS" />)

    expect(screen.getByText('EAN 4006381333931')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

    await waitFor(() => {
      expect(catalogApi.createEan).toHaveBeenCalledWith({
        code: '4006381333931',
        flavourId: 'f1',
        source: 'OPEN_FOOD_FACTS',
      })
    })

    // Successful online attach clears the stale pending scan for the code.
    await waitFor(() => {
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
    })
  })

  it('shows a warning but continues when the EAN attach fails', async () => {
    vi.mocked(catalogApi.createEan).mockRejectedValue(new Error('EAN failed'))
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })

    render(<CreateEditionFlow ean="4006381333931" />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

    expect(
      await screen.findByText(
        'Could not attach the barcode: Something went wrong. You can still continue.',
      ),
    ).toBeInTheDocument()
    // Still on the edition step with the editions list available.
    expect(screen.getByRole('heading', { name: 'Known editions' })).toBeInTheDocument()

    // Attach failure does not clear the pending scan.
    expect(pendingScans.deletePendingScan).not.toHaveBeenCalled()
  })

  it('shows the ApiError message in the EAN attach warning when the server provides one', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.createEan).mockRejectedValue(
      new ApiError(400, 'UNKNOWN', 'Server said no'),
    )
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })

    render(<CreateEditionFlow ean="4006381333931" />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

    expect(
      await screen.findByText(
        'Could not attach the barcode: Server said no. You can still continue.',
      ),
    ).toBeInTheDocument()
  })

  it('attaches the EAN to a newly created flavour', async () => {
    render(<CreateEditionFlow ean="12345678" />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
    fireEvent.change(await screen.findByLabelText('Flavour name'), {
      target: { value: 'Original' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

    await waitFor(() => {
      expect(catalogApi.createEan).toHaveBeenCalledWith({
        code: '12345678',
        flavourId: 'f-new',
        source: 'OURS',
      })
    })

    // Successful online attach clears the stale pending scan for the code.
    await waitFor(() => {
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith('12345678')
    })
  })

  it('does not clear a pending scan when the flow has no EAN', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

    await waitFor(() => {
      expect(catalogApi.getFlavour).toHaveBeenCalledWith('f1')
    })
    // No EAN in the flow: nothing to clear.
    expect(pendingScans.deletePendingScan).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // Prefill and back navigation
  // -------------------------------------------------------------------------

  it('prefills the brand name from prefilledBrand (first comma-separated item)', async () => {
    render(<CreateEditionFlow prefilledBrand="Coca-Cola" />)

    const input = await screen.findByLabelText('Brand name')
    expect(input).toHaveValue('Coca-Cola')
    expect(input).toHaveAttribute('maxLength', '120')
  })

  it('prefills the flavour name from prefilledName', async () => {
    render(<CreateEditionFlow prefilledName="Cherry" />)

    fireEvent.change(await screen.findByLabelText('Brand name'), {
      target: { value: 'New Brand' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

    const input = await screen.findByLabelText('Flavour name')
    expect(input).toHaveValue('Cherry')
    expect(input).toHaveAttribute('maxLength', '120')
  })

  it('back button on the brand step navigates to /scan', () => {
    render(<CreateEditionFlow />)

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(router.navigate).toHaveBeenCalledWith('/scan')
  })

  it('back button on the flavour step returns to the brand step', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    await screen.findByRole('heading', { name: 'Choose a flavour' })

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Choose a brand' })).toBeInTheDocument()
  })

  it('back button on the edition step returns to the flavour step', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    })

    render(<CreateEditionFlow />)

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
    await screen.findByRole('heading', { name: 'Known editions' })

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Choose a flavour' })).toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Source badge
  // -------------------------------------------------------------------------

  it('shows the Open Food Facts source badge when source is OPEN_FOOD_FACTS', async () => {
    render(<CreateEditionFlow source="OPEN_FOOD_FACTS" />)

    expect(await screen.findByText('Open Food Facts')).toBeInTheDocument()
  })

  it('shows the Our catalogue source badge by default', async () => {
    render(<CreateEditionFlow />)

    expect(await screen.findByText('Our catalogue')).toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Quality review fixes (E1-S6)
  // -------------------------------------------------------------------------

  describe('quality review fixes', () => {
    it('clears stale editions when creating a new flavour after viewing an existing one', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })
      vi.mocked(catalogApi.getFlavour).mockResolvedValue({
        ...makeFlavour({ id: 'f1', name: 'Original' }),
        brandName: 'Red Bull',
        editions: [
          {
            id: 'e1',
            flavourId: 'f1',
            name: 'Summer Edition',
            normalizedName: 'summer edition',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            titlePhotoId: 'p1',
          },
        ],
      })

      render(<CreateEditionFlow />)

      // Open existing flavour A (loads editions).
      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      await screen.findByAltText('Summer Edition')

      // Go back to flavour step.
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      await screen.findByRole('heading', { name: 'Choose a flavour' })

      // Create new flavour B.
      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'New Flavour' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

      // A's editions are NOT rendered; new-edition form is shown.
      await screen.findByLabelText('Edition name')
      expect(screen.queryByAltText('Summer Edition')).not.toBeInTheDocument()
    })

    it('ignores stale flavours response when selecting a different brand', async () => {
      let resolveBrandA: (value: BrandDetail) => void = () => {}
      const brandAPromise = new Promise<BrandDetail>((resolve) => {
        resolveBrandA = resolve
      })

      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Brand A' }),
        makeBrand({ id: 'b2', name: 'Brand B' }),
      ])
      vi.mocked(catalogApi.getBrand)
        .mockReturnValueOnce(brandAPromise as ReturnType<typeof catalogApi.getBrand>)
        .mockResolvedValueOnce({
          ...makeBrand({ id: 'b2', name: 'Brand B' }),
          flavours: [makeFlavour({ id: 'f-b', name: 'Flavour B' })],
        })

      render(<CreateEditionFlow />)

      // Select brand A (pending).
      fireEvent.click(await screen.findByRole('button', { name: /Brand A/ }))
      await screen.findByRole('heading', { name: 'Choose a flavour' })

      // Go back and select brand B (resolves first).
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      fireEvent.click(await screen.findByRole('button', { name: /Brand B/ }))

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Flavour B/ })).toBeInTheDocument()
      })

      // Resolve brand A (stale).
      resolveBrandA({
        ...makeBrand({ id: 'b1', name: 'Brand A' }),
        flavours: [makeFlavour({ id: 'f-a', name: 'Flavour A' })],
      })

      // Wait a tick and verify B's flavours remain (A's not rendered).
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Flavour B/ })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Flavour A/ })).not.toBeInTheDocument()
      })
    })

    it('ignores stale editions response when selecting a different flavour', async () => {
      let resolveFlavourA: (value: FlavourDetail) => void = () => {}
      const flavourAPromise = new Promise<FlavourDetail>((resolve) => {
        resolveFlavourA = resolve
      })

      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [
          makeFlavour({ id: 'f-a', name: 'Flavour A' }),
          makeFlavour({ id: 'f-b', name: 'Flavour B' }),
        ],
      })
      vi.mocked(catalogApi.getFlavour)
        .mockReturnValueOnce(flavourAPromise as ReturnType<typeof catalogApi.getFlavour>)
        .mockResolvedValueOnce({
          ...makeFlavour({ id: 'f-b', name: 'Flavour B' }),
          brandName: 'Red Bull',
          editions: [
            {
              id: 'e-b',
              flavourId: 'f-b',
              name: 'Edition B',
              normalizedName: 'edition b',
              source: 'OURS',
              createdBy: 'u1',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        })

      render(<CreateEditionFlow />)

      // Select flavour A (pending).
      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Flavour A/ }))
      await screen.findByRole('heading', { name: 'Known editions' })

      // Go back and select flavour B (resolves first).
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      fireEvent.click(await screen.findByRole('button', { name: /Flavour B/ }))

      await waitFor(() => {
        expect(screen.getByText('Edition B')).toBeInTheDocument()
      })

      // Resolve flavour A (stale).
      resolveFlavourA({
        ...makeFlavour({ id: 'f-a', name: 'Flavour A' }),
        brandName: 'Red Bull',
        editions: [
          {
            id: 'e-a',
            flavourId: 'f-a',
            name: 'Edition A',
            normalizedName: 'edition a',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      })

      // Wait a tick and verify B's editions remain (A's not rendered).
      await waitFor(() => {
        expect(screen.getByText('Edition B')).toBeInTheDocument()
        expect(screen.queryByText('Edition A')).not.toBeInTheDocument()
      })
    })

    it('back from new-edition form on existing flavour closes form and stays on edition step', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      await screen.findByRole('heading', { name: 'Known editions' })

      // Open new-edition form.
      fireEvent.click(screen.getByRole('button', { name: 'Add new edition' }))
      const nameInput = await screen.findByLabelText('Edition name')
      fireEvent.change(nameInput, { target: { value: 'My Edition' } })

      // Click photo capture.
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)

      // Back -> known editions list still visible on edition step.
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      await screen.findByRole('heading', { name: 'Known editions' })
      expect(screen.queryByLabelText('Edition name')).not.toBeInTheDocument()

      // Reopen form -> name empty and no photo.
      fireEvent.click(screen.getByRole('button', { name: 'Add new edition' }))
      const reopenedInput = await screen.findByLabelText('Edition name')
      expect(reopenedInput).toHaveValue('')
    })

    it('back from new-edition form on new flavour goes to flavour step with cleared form', async () => {
      render(<CreateEditionFlow />)

      // New brand -> new flavour.
      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

      // New-edition form shown.
      const nameInput = await screen.findByLabelText('Edition name')
      fireEvent.change(nameInput, { target: { value: 'My Edition' } })

      // Back -> flavour step with cleared form.
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      await screen.findByRole('heading', { name: 'Choose a flavour' })
      expect(screen.queryByLabelText('Edition name')).not.toBeInTheDocument()
    })

    it('does not call createFind when creating an edition (stub without owning)', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

      fireEvent.change(await screen.findByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

      await waitFor(() => {
        expect(catalogApi.createEdition).toHaveBeenCalled()
      })
      expect(collectionApi.createFind).not.toHaveBeenCalled()
    })

    it('EAN attach retries after failure when reselecting the same flavour', async () => {
      vi.mocked(catalogApi.createEan).mockRejectedValueOnce(new Error('Network error'))
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      render(<CreateEditionFlow ean="4006381333931" />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

      // First attempt fails.
      await waitFor(() => {
        expect(catalogApi.createEan).toHaveBeenCalledTimes(1)
      })
      expect(
        await screen.findByText(
          'Could not attach the barcode: Something went wrong. You can still continue.',
        ),
      ).toBeInTheDocument()

      // Go back and reselect the same flavour -> retry.
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      await screen.findByRole('heading', { name: 'Choose a flavour' })
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

      // Second attempt (retry).
      await waitFor(() => {
        expect(catalogApi.createEan).toHaveBeenCalledTimes(2)
      })
    })

    it('EAN attach does not retry for the same flavour after success', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      render(<CreateEditionFlow ean="4006381333931" />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

      await waitFor(() => {
        expect(catalogApi.createEan).toHaveBeenCalledTimes(1)
      })

      // Go back and reselect the same flavour -> no retry (already attached).
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      await screen.findByRole('heading', { name: 'Choose a flavour' })
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

      // Wait for the edition step after reselect, then verify no retry happened.
      await screen.findByRole('heading', { name: 'Known editions' })
      await act(async () => {
        await Promise.resolve()
      })
      expect(catalogApi.createEan).toHaveBeenCalledTimes(1)
    })
  })

  // -------------------------------------------------------------------------
  // Offline enqueue (E2-S3)
  // -------------------------------------------------------------------------

  describe('offline enqueue', () => {
    beforeEach(() => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
    })

    it('queues a new brand on network error and advances to the flavour step', async () => {
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
      expect(call.type).toBe('CREATE_BRAND')
      expect(call.name).toBe('New Brand')
      expect(call.payload).toEqual({ localId: 'local-abc123', name: 'New Brand', source: 'OURS' })

      // Flavour step shown with the brand name; no error.
      expect(await screen.findByRole('heading', { name: 'Choose a flavour' })).toBeInTheDocument()
      expect(screen.getByText('New Brand')).toBeInTheDocument()
      expect(screen.queryByText(en.createEdition.brandsLoadFailed)).not.toBeInTheDocument()
      // No extra brand lookup attempted offline.
      expect(catalogApi.getBrand).not.toHaveBeenCalled()
    })

    it('queues a new flavour on network error after an offline brand', async () => {
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))
      vi.mocked(catalogApi.createFlavour).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      // Offline brand -> local-abc123.
      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      // Offline flavour under the local brand id.
      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(2)
      })
      const flavourCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[1][0]
      expect(flavourCall.type).toBe('CREATE_FLAVOUR')
      expect(flavourCall.name).toBe('Original')
      expect(flavourCall.payload).toEqual({
        localId: 'local-abc123',
        brandId: 'local-abc123',
        name: 'Original',
        source: 'OURS',
      })

      // Edition step with the new-edition form shown.
      expect(await screen.findByLabelText('Edition name')).toBeInTheDocument()
    })

    it('queues a new edition on network error and offers the outbox button', async () => {
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))
      vi.mocked(catalogApi.createFlavour).mockRejectedValue(new NetworkError('offline'))
      vi.mocked(catalogApi.createEdition).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(3)
      })
      const editionCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[2][0]
      expect(editionCall.type).toBe('CREATE_EDITION')
      expect(editionCall.name).toBe('My Edition')
      expect(editionCall.payload).toEqual({
        localId: 'local-abc123',
        flavourId: 'local-abc123',
        name: 'My Edition',
        source: 'OURS',
      })

      // Saved-offline status and outbox button shown; no navigation to /editions.
      expect(
        await screen.findByText('Saved offline. It will sync when you are back online.'),
      ).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Waiting to sync' }))
      expect(router.navigate).toHaveBeenCalledWith('/outbox')
      expect(router.navigate).not.toHaveBeenCalledWith(expect.stringContaining('/editions/'))
    })

    it('shows saved-offline notice when edition is queued after reaching the edition step online', async () => {
      // Reach the edition step with an existing brand/flavour (online), then lose network.
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })
      vi.mocked(catalogApi.createEdition).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'Add new edition' }))

      fireEvent.change(await screen.findByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
      expect(call.type).toBe('CREATE_EDITION')
      expect(call.name).toBe('My Edition')
      expect(call.payload).toEqual({
        localId: 'local-abc123',
        flavourId: 'f1',
        name: 'My Edition',
        source: 'OURS',
      })

      // Saved-offline notice shown once; no navigation to /editions.
      const notices = screen.getAllByText(en.createEdition.savedOffline)
      expect(notices).toHaveLength(1)
      expect(screen.getByRole('button', { name: 'Waiting to sync' })).toBeInTheDocument()
      expect(router.navigate).not.toHaveBeenCalledWith(expect.stringContaining('/editions/'))
    })

    it('queues the EAN attach on network error without a warning', async () => {
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))
      vi.mocked(catalogApi.createFlavour).mockRejectedValue(new NetworkError('offline'))
      vi.mocked(catalogApi.createEan).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow ean="4006381333931" />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

      // Brand, flavour and EAN all queued.
      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(3)
      })
      const eanCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[2][0]
      expect(eanCall.type).toBe('ATTACH_EAN')
      expect(eanCall.name).toBe('4006381333931')
      expect(eanCall.payload).toEqual({
        code: '4006381333931',
        flavourId: 'local-abc123',
        source: 'OURS',
      })

      // createEan attempted once; no warning error shown.
      expect(catalogApi.createEan).toHaveBeenCalledTimes(1)
      expect(screen.queryByText(/Could not attach the barcode/)).not.toBeInTheDocument()

      // Offline enqueue of the EAN attach also clears the stale pending scan.
      await waitFor(() => {
        expect(pendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      })
    })

    it('shows the form error and does not advance when enqueueing fails', async () => {
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))
      vi.mocked(outbox.enqueueOutboxMutation).mockRejectedValue(new Error('db write failed'))

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

      // Enqueue failed: brand form error shown, still on the brand step.
      expect(await screen.findByText(en.createEdition.brandsLoadFailed)).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Choose a flavour' })).not.toBeInTheDocument()
    })
  })

  // -------------------------------------------------------------------------
  // Similar-name warnings (E3-S1)
  // -------------------------------------------------------------------------

  describe('similar-name warnings', () => {
    beforeEach(() => {
      // Fake timers only for these tests so the 200 ms similarity debounce is
      // deterministic (the outer afterEach restores real timers after each test).
      // shouldAdvanceTime keeps real time advancing fake timers, so testing-library
      // waitFor/findBy* still work while flushDebounce() advances deterministically.
      vi.useFakeTimers({ shouldAdvanceTime: true })
    })

    function makeSimilarity(overrides?: Partial<DetectedBrand['similarity']>) {
      return {
        normalizedA: 'test',
        normalizedB: 'test',
        exact: false,
        score: 0.8,
        tokenOverlap: 0.5,
        trigram: 0.7,
        levenshtein: 0.9,
        strong: true,
        ...overrides,
      }
    }

    it('shows similar brand warning after debounce and does not block creation', async () => {
      const matches: DetectedBrand[] = [
        { id: 'b1', name: 'Red Bull', similarity: makeSimilarity({ exact: false }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValue(matches)

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'Red Bul' },
      })

      // Advance past the debounce to trigger detection.
      await flushDebounce()

      // Warning shows with heading and explanation.
      expect(await screen.findByText(en.similarity.brandsHeading)).toBeInTheDocument()
      expect(screen.getByText(en.similarity.explanation)).toBeInTheDocument()
      expect(screen.getByText('Red Bull')).toBeInTheDocument()

      // Button is NOT disabled for a near match; creation proceeds.
      const button = screen.getByRole('button', { name: 'Create brand' })
      expect(button).not.toBeDisabled()
      fireEvent.click(button)

      await waitFor(() => {
        expect(catalogApi.createBrand).toHaveBeenCalledWith({
          name: 'Red Bul',
          source: 'OURS',
        })
      })
    })

    it('blocks brand creation on exact normalized duplicate', async () => {
      const matches: DetectedBrand[] = [
        { id: 'b1', name: 'Red Bull', similarity: makeSimilarity({ exact: true }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValue(matches)

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'red-bull!' },
      })

      await flushDebounce()

      // Warning shows the exact-blocked message and the button is disabled.
      expect(await screen.findByText(en.similarity.exactBrandBlocked)).toBeInTheDocument()
      const button = screen.getByRole('button', { name: 'Create brand' })
      expect(button).toBeDisabled()
      fireEvent.click(button)

      // Defensive guard: no API call and the blocked message is shown.
      expect(catalogApi.createBrand).not.toHaveBeenCalled()
      expect(screen.getByText(en.similarity.exactBrandBlocked)).toBeInTheDocument()
    })

    it('shows similar flavour warning and does not block creation', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [],
      })

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      await screen.findByLabelText('Flavour name')

      const matches: DetectedFlavour[] = [
        {
          id: 'f1',
          brandId: 'b1',
          name: 'Original',
          similarity: makeSimilarity({ exact: false }),
        },
      ]
      vi.mocked(detectSimilarFlavours).mockResolvedValue(matches)

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Originl' },
      })

      await flushDebounce()

      expect(await screen.findByText(en.similarity.flavoursHeading)).toBeInTheDocument()
      expect(screen.getByText('Original')).toBeInTheDocument()

      // Button NOT disabled; creation proceeds.
      const button = screen.getByRole('button', { name: 'Create flavour' })
      expect(button).not.toBeDisabled()
      fireEvent.click(button)

      await waitFor(() => {
        expect(catalogApi.createFlavour).toHaveBeenCalledWith({
          brandId: 'b1',
          name: 'Originl',
          source: 'OURS',
        })
      })
    })

    it('blocks flavour creation on exact duplicate under the same brand', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [],
      })

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      await screen.findByLabelText('Flavour name')

      const matches: DetectedFlavour[] = [
        {
          id: 'f1',
          brandId: 'b1',
          name: 'Original',
          similarity: makeSimilarity({ exact: true }),
        },
      ]
      vi.mocked(detectSimilarFlavours).mockResolvedValue(matches)

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'original' },
      })

      await flushDebounce()

      expect(await screen.findByText(en.similarity.exactFlavourBlocked)).toBeInTheDocument()

      const button = screen.getByRole('button', { name: 'Create flavour' })
      expect(button).toBeDisabled()
      fireEvent.click(button)

      // Defensive guard: no API call and the blocked message is shown.
      expect(catalogApi.createFlavour).not.toHaveBeenCalled()
      expect(screen.getByText(en.similarity.exactFlavourBlocked)).toBeInTheDocument()
    })

    it('shows similar edition warning with brand · flavour subtitle and photo preview', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      await screen.findByRole('heading', { name: 'Known editions' })

      fireEvent.click(screen.getByRole('button', { name: 'Add new edition' }))
      const nameInput = await screen.findByLabelText('Edition name')

      const matches: DetectedEdition[] = [
        {
          id: 'e1',
          name: 'Summer Edition',
          flavourId: 'f1',
          brandName: 'Red Bull',
          flavourName: 'Original',
          titlePhotoId: 'p1',
          similarity: makeSimilarity({ exact: false }),
        },
      ]
      vi.mocked(detectSimilarEditions).mockResolvedValue(matches)

      fireEvent.change(nameInput, { target: { value: 'Summer Editio' } })

      await flushDebounce()

      expect(await screen.findByText(en.similarity.editionsHeading)).toBeInTheDocument()
      // Scope to the warning component: the edition step header also shows this text.
      const warning = screen.getByTestId('similar-names-warning')
      expect(within(warning).getByText('Red Bull · Original')).toBeInTheDocument()
      // Photo preview shown for match with titlePhotoId (decorative alt="").
      const img = within(warning).getByTestId('similar-photo-e1')
      expect(img).toHaveAttribute('src', '/api/photos/p1/preview')
      expect(img).toHaveAttribute('alt', '')

      // Button NOT disabled; creation proceeds.
      const button = screen.getByRole('button', { name: 'Create only' })
      expect(button).not.toBeDisabled()
      fireEvent.click(button)

      await waitFor(() => {
        expect(catalogApi.createEdition).toHaveBeenCalledWith({
          flavourId: 'f1',
          name: 'Summer Editio',
          source: 'OURS',
        })
      })
    })

    it('blocks edition creation on exact duplicate under the same flavour', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      await screen.findByRole('heading', { name: 'Known editions' })

      fireEvent.click(screen.getByRole('button', { name: 'Add new edition' }))
      const nameInput = await screen.findByLabelText('Edition name')

      const matches: DetectedEdition[] = [
        {
          id: 'e1',
          name: 'Summer Edition',
          flavourId: 'f1',
          brandName: 'Red Bull',
          flavourName: 'Original',
          titlePhotoId: null,
          similarity: makeSimilarity({ exact: true }),
        },
      ]
      vi.mocked(detectSimilarEditions).mockResolvedValue(matches)

      fireEvent.change(nameInput, { target: { value: 'summer edition' } })

      await flushDebounce()

      expect(await screen.findByText(en.similarity.exactEditionBlocked)).toBeInTheDocument()

      const button = screen.getByRole('button', { name: 'Create only' })
      expect(button).toBeDisabled()
      fireEvent.click(button)

      // Defensive guard: no API call and the blocked message is shown.
      expect(catalogApi.createEdition).not.toHaveBeenCalled()
      expect(screen.getByText(en.similarity.exactEditionBlocked)).toBeInTheDocument()
    })

    it('does not block edition creation on exact duplicate under a different flavour', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      await screen.findByRole('heading', { name: 'Known editions' })

      fireEvent.click(screen.getByRole('button', { name: 'Add new edition' }))
      const nameInput = await screen.findByLabelText('Edition name')

      const matches: DetectedEdition[] = [
        {
          id: 'e1',
          name: 'Summer Edition',
          flavourId: 'f2', // Different flavour.
          brandName: 'Red Bull',
          flavourName: 'Tropical',
          titlePhotoId: null,
          similarity: makeSimilarity({ exact: true }),
        },
      ]
      vi.mocked(detectSimilarEditions).mockResolvedValue(matches)

      fireEvent.change(nameInput, { target: { value: 'summer edition' } })

      await flushDebounce()

      // Warning shows but does NOT block (exact under different flavour).
      expect(await screen.findByText('Summer Edition')).toBeInTheDocument()

      const button = screen.getByRole('button', { name: 'Create only' })
      expect(button).not.toBeDisabled()
      fireEvent.click(button)

      await waitFor(() => {
        expect(catalogApi.createEdition).toHaveBeenCalledWith({
          flavourId: 'f1',
          name: 'summer edition',
          source: 'OURS',
        })
      })
    })

    it('debounces detection and only shows the latest result', async () => {
      render(<CreateEditionFlow />)

      const input = await screen.findByLabelText('Brand name')

      // Type quickly: multiple changes within the debounce window.
      fireEvent.change(input, { target: { value: 'Red' } })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100)
      })

      fireEvent.change(input, { target: { value: 'Red B' } })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100)
      })

      // Final change; advance past the debounce.
      fireEvent.change(input, { target: { value: 'Red Bull' } })
      await flushDebounce()

      // Only the last detection call should have fired (after 200 ms from the last change).
      expect(detectSimilarBrands).toHaveBeenCalledTimes(1)
      expect(detectSimilarBrands).toHaveBeenCalledWith('Red Bull')
    })

    it('hides warning when input is cleared', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])

      render(<CreateEditionFlow />)

      const input = await screen.findByLabelText('Brand name')

      const matches: DetectedBrand[] = [
        { id: 'b1', name: 'Red Bull', similarity: makeSimilarity({ exact: false }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValue(matches)

      fireEvent.change(input, { target: { value: 'Red' } })
      await flushDebounce()

      expect(await screen.findByText(en.similarity.brandsHeading)).toBeInTheDocument()

      // Clear input: warning should hide immediately.
      fireEvent.change(input, { target: { value: '' } })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10)
      })

      expect(screen.queryByText(en.similarity.brandsHeading)).not.toBeInTheDocument()
    })

    it('queues brand offline even when similar warning is shown', async () => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      const input = await screen.findByLabelText('Brand name')

      const matches: DetectedBrand[] = [
        { id: 'b1', name: 'Red Bull', similarity: makeSimilarity({ exact: false }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValue(matches)

      fireEvent.change(input, { target: { value: 'Red Bul' } })
      await flushDebounce()

      // Warning shown but button NOT disabled.
      expect(await screen.findByText(en.similarity.brandsHeading)).toBeInTheDocument()
      const button = screen.getByRole('button', { name: 'Create brand' })
      expect(button).not.toBeDisabled()

      fireEvent.click(button)

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
      expect(call.type).toBe('CREATE_BRAND')
      expect(call.name).toBe('Red Bul')
    })

    it('queues edition offline even when similar warning is shown', async () => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

      // Reach the edition step with an existing brand/flavour (online), then lose network.
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })
      vi.mocked(catalogApi.createEdition).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'Add new edition' }))

      const editionInput = await screen.findByLabelText('Edition name')

      const matches: DetectedEdition[] = [
        {
          id: 'e1',
          name: 'My Editio',
          flavourId: 'f1',
          brandName: 'Red Bull',
          flavourName: 'Original',
          titlePhotoId: null,
          similarity: makeSimilarity({ exact: false }),
        },
      ]
      vi.mocked(detectSimilarEditions).mockResolvedValue(matches)

      fireEvent.change(editionInput, { target: { value: 'My Edition' } })
      await flushDebounce()

      // Warning shown but button NOT disabled.
      expect(await screen.findByText(en.similarity.editionsHeading)).toBeInTheDocument()
      const button = screen.getByRole('button', { name: 'Create only' })
      expect(button).not.toBeDisabled()

      fireEvent.click(button)

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
      expect(call.type).toBe('CREATE_EDITION')
      expect(call.name).toBe('My Edition')
      expect(call.payload).toEqual({
        localId: 'local-abc123',
        flavourId: 'f1',
        name: 'My Edition',
        source: 'OURS',
      })
    })

    it('immediate submit before debounce with exact local duplicate blocks and does not queue offline', async () => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))
      vi.mocked(hasExactLocalDuplicate).mockResolvedValue(true)

      render(<CreateEditionFlow />)

      const input = await screen.findByLabelText('Brand name')
      fireEvent.change(input, { target: { value: 'Red Bull' } })

      // Click Create brand immediately WITHOUT advancing debounce.
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

      // Wait for the exact blocked message (helper check is awaited before API call).
      expect(await screen.findByText(en.similarity.exactBrandBlocked)).toBeInTheDocument()

      // createBrand not called and outbox.enqueueOutboxMutation not called.
      expect(catalogApi.createBrand).not.toHaveBeenCalled()
      expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
    })

    it('immediate submit before debounce with exact local duplicate blocks edition offline', async () => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

      // Reach the edition step with an existing brand/flavour (online), then lose network.
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })
      vi.mocked(catalogApi.createEdition).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'Add new edition' }))

      const editionInput = await screen.findByLabelText('Edition name')
      fireEvent.change(editionInput, { target: { value: 'Summer Edition' } })

      // Mock hasExactLocalDuplicate to return true for edition scope.
      vi.mocked(hasExactLocalDuplicate).mockResolvedValue(true)

      // Click Create only before debounce.
      fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

      // Wait for the exact blocked message.
      expect(await screen.findByText(en.similarity.exactEditionBlocked)).toBeInTheDocument()

      // createEdition not called and outbox.enqueueOutboxMutation not called.
      expect(catalogApi.createEdition).not.toHaveBeenCalled()
      expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()

      // Assert helper called with the correct scope (submit-time check; the
      // debounced detection effect may also call it, so no total-count assertion).
      expect(hasExactLocalDuplicate).toHaveBeenCalledWith('Summer Edition', {
        kind: 'edition',
        flavourId: 'f1',
      })
    })

    it('check helper rejection blocks creation and shows similarityCheckFailed', async () => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
      vi.mocked(hasExactLocalDuplicate).mockRejectedValue(new Error('store failed'))

      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      render(<CreateEditionFlow />)

      const input = await screen.findByLabelText('Brand name')
      fireEvent.change(input, { target: { value: 'Red Bull' } })

      // Click Create brand.
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

      // Wait for the similarity check failed message.
      expect(await screen.findByText(en.similarity.similarityCheckFailed)).toBeInTheDocument()

      // createBrand not called and outbox.enqueueOutboxMutation not called.
      expect(catalogApi.createBrand).not.toHaveBeenCalled()
      expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()

      // The helper rejection is logged as a warning (never surfaced raw).
      expect(consoleWarnSpy).toHaveBeenCalled()

      consoleWarnSpy.mockRestore()
    })

    it('prefilled input detection shows warning and disables Create brand', async () => {
      const matches: DetectedBrand[] = [
        { id: 'b1', name: 'Red Bull', similarity: makeSimilarity({ exact: true }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValue(matches)

      render(<CreateEditionFlow prefilledBrand="Red Bull" />)

      // Advance past the debounce to trigger detection.
      await flushDebounce()

      // Warning shows with heading and explanation.
      expect(await screen.findByText(en.similarity.brandsHeading)).toBeInTheDocument()
      expect(screen.getByText('Red Bull')).toBeInTheDocument()

      // Button is disabled for an exact match.
      const button = screen.getByRole('button', { name: 'Create brand' })
      expect(button).toBeDisabled()
    })

    it('stale warning clears immediately when input changes to a different value', async () => {
      const matches1: DetectedBrand[] = [
        { id: 'b1', name: 'Red Bull', similarity: makeSimilarity({ exact: false }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValueOnce(matches1)

      render(<CreateEditionFlow />)

      const input = await screen.findByLabelText('Brand name')

      // Type 'Red' and advance debounce to show warning.
      fireEvent.change(input, { target: { value: 'Red' } })
      await flushDebounce()

      expect(await screen.findByText(en.similarity.brandsHeading)).toBeInTheDocument()

      // Change input to 'Monster' WITHOUT advancing timers.
      fireEvent.change(input, { target: { value: 'Monster' } })

      // Warning heading should not be in document immediately (cleared on change).
      expect(screen.queryByText(en.similarity.brandsHeading)).not.toBeInTheDocument()

      // Now mock detect returns a new match and advance debounce.
      const matches2: DetectedBrand[] = [
        { id: 'b2', name: 'Monster Energy', similarity: makeSimilarity({ exact: false }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValueOnce(matches2)
      await flushDebounce()

      // New warning shown.
      expect(await screen.findByText(en.similarity.brandsHeading)).toBeInTheDocument()
      expect(screen.getByText('Monster Energy')).toBeInTheDocument()
    })

    it('warning hides when leaving step', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [],
      })

      const matches: DetectedBrand[] = [
        { id: 'b1', name: 'Red Bull', similarity: makeSimilarity({ exact: false }) },
      ]
      vi.mocked(detectSimilarBrands).mockResolvedValue(matches)

      render(<CreateEditionFlow />)

      const input = await screen.findByLabelText('Brand name')

      // Type and advance debounce to show warning.
      fireEvent.change(input, { target: { value: 'Red' } })
      await flushDebounce()

      expect(await screen.findByText(en.similarity.brandsHeading)).toBeInTheDocument()

      // Click existing brand row -> step flavour.
      fireEvent.click(screen.getByRole('button', { name: /Red Bull/ }))

      // Warning heading should not be in document (cleared on step transition).
      expect(screen.queryByText(en.similarity.brandsHeading)).not.toBeInTheDocument()
    })

    it('double submit while the exact check is pending creates the brand only once', async () => {
      let resolveExact: (value: boolean) => void = () => {}
      vi.mocked(hasExactLocalDuplicate).mockReturnValue(
        new Promise<boolean>((resolve) => {
          resolveExact = resolve
        }),
      )

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })

      // Two rapid submits while the exact duplicate check is still pending.
      const button = screen.getByRole('button', { name: 'Create brand' })
      fireEvent.click(button)
      fireEvent.click(button)

      // Resolve the pending check; creation proceeds exactly once.
      await act(async () => {
        resolveExact(false)
        await Promise.resolve()
      })

      await waitFor(() => {
        expect(catalogApi.createBrand).toHaveBeenCalledTimes(1)
      })
      expect(hasExactLocalDuplicate).toHaveBeenCalledTimes(1)
    })

    it('blocks edition creation on a scoped exact duplicate beyond the display top-8', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      // Eight non-exact matches under other flavours fill the display list; the
      // scoped exact duplicate is only found by hasExactLocalDuplicate.
      const matches: DetectedEdition[] = Array.from({ length: 8 }, (_, i) => ({
        id: `e${i + 1}`,
        name: `Other Edition ${i + 1}`,
        flavourId: `f-other-${i + 1}`,
        brandName: 'Red Bull',
        flavourName: 'Tropical',
        titlePhotoId: null,
        similarity: makeSimilarity({ exact: false }),
      }))
      vi.mocked(detectSimilarEditions).mockResolvedValue(matches)
      vi.mocked(hasExactLocalDuplicate).mockResolvedValue(true)

      render(<CreateEditionFlow />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
      await screen.findByRole('heading', { name: 'Known editions' })

      fireEvent.click(screen.getByRole('button', { name: 'Add new edition' }))
      const nameInput = await screen.findByLabelText('Edition name')

      fireEvent.change(nameInput, { target: { value: 'summer edition' } })
      await flushDebounce()

      // The scoped exact flag blocks creation even though the display list has
      // no exact same-flavour match.
      expect(await screen.findByText(en.similarity.exactEditionBlocked)).toBeInTheDocument()

      const button = screen.getByRole('button', { name: 'Create only' })
      expect(button).toBeDisabled()
      fireEvent.click(button)

      // Defensive guard: no API call and the blocked message is shown.
      expect(catalogApi.createEdition).not.toHaveBeenCalled()
      expect(screen.getByText(en.similarity.exactEditionBlocked)).toBeInTheDocument()
    })
  })

  // -------------------------------------------------------------------------
  // Write consistency (E2-S7)
  // -------------------------------------------------------------------------

  describe('write consistency', () => {
    it('calls notifyCatalogueMutation after a successful online brand create', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

      await waitFor(() => {
        expect(syncManager.notifyCatalogueMutation).toHaveBeenCalled()
      })
    })

    it('calls notifyCatalogueMutation after a successful online flavour create', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

      await waitFor(() => {
        expect(syncManager.notifyCatalogueMutation).toHaveBeenCalled()
      })
    })

    it('calls notifyCatalogueMutation after a successful online edition create', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

      await waitFor(() => {
        expect(syncManager.notifyCatalogueMutation).toHaveBeenCalled()
      })
    })

    it('calls notifyCatalogueMutation after a successful online photo submit', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      // Clear notifications from brand/flavour/edition creation to isolate the final submit.
      vi.mocked(syncManager.notifyCatalogueMutation).mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      await waitFor(() => {
        expect(syncApi.submitSyncMutation).toHaveBeenCalled()
      })
      // notifyCatalogueMutation called once for the successful submit.
      await waitFor(() => {
        expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
      })
    })

    it('calls notifyCatalogueMutation after a successful online EAN attach', async () => {
      vi.mocked(catalogApi.listBrands).mockResolvedValue([
        makeBrand({ id: 'b1', name: 'Red Bull' }),
      ])
      vi.mocked(catalogApi.getBrand).mockResolvedValue({
        ...makeBrand({ id: 'b1', name: 'Red Bull' }),
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      })

      render(<CreateEditionFlow ean="4006381333931" />)

      fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
      fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

      await waitFor(() => {
        expect(syncManager.notifyCatalogueMutation).toHaveBeenCalled()
      })
    })

    it('does not call notifyCatalogueMutation when the create path was queued offline', async () => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      // Queued offline: no online mutation notification.
      expect(syncManager.notifyCatalogueMutation).not.toHaveBeenCalled()
    })

    it('shows the offline hint notice when useOnlineStatus returns false', async () => {
      vi.mocked(useOnlineStatus).mockReturnValue(false)

      render(<CreateEditionFlow />)

      const hint = await screen.findByText(en.offline.createEditionOfflineHint)
      expect(hint).toBeInTheDocument()
      expect(hint.closest('[role="status"]')).not.toBeNull()
      // Hint mentions photos are saved offline.
      expect(hint.textContent).toContain('photos')
      expect(hint.textContent).toContain('saved')
    })

    it('does not show the offline hint notice when online', async () => {
      render(<CreateEditionFlow />)

      await screen.findByRole('heading', { name: 'Choose a brand' })
      expect(screen.queryByText(en.offline.createEditionOfflineHint)).not.toBeInTheDocument()
    })
  })

  // -------------------------------------------------------------------------
  // Photo + place/country flow (E11-S2)
  // -------------------------------------------------------------------------

  describe('photo and place/country', () => {
    beforeEach(() => {
      vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)
      vi.mocked(outbox.enqueueOutboxMutations).mockResolvedValue([])
    })

    it('shows place and country fields when a photo is attached', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      // Place/country fields NOT shown before photo.
      expect(screen.queryByLabelText('Place (optional)')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Country (optional)')).not.toBeInTheDocument()

      // Attach photo -> fields appear.
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      expect(await screen.findByLabelText('Place (optional)')).toBeInTheDocument()
      expect(screen.getByLabelText('Country (optional)')).toBeInTheDocument()
    })

    it('submits place and country in the payload when provided', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)

      fireEvent.change(screen.getByLabelText('Place (optional)'), {
        target: { value: 'Berlin, Germany' },
      })
      fireEvent.change(screen.getByLabelText('Country (optional)'), {
        target: { value: 'DE' },
      })

      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      await waitFor(() => {
        expect(syncApi.submitSyncMutation).toHaveBeenCalledWith({
          clientMutationId: 'abc123',
          type: 'CREATE_EDITION_FIND',
          payload: expect.objectContaining({
            placeText: 'Berlin, Germany',
            placeCountry: 'DE',
          }),
          photo: { fullBase64: expect.any(String), previewBase64: expect.any(String) },
        })
      })
    })

    it('queues CREATE_EDITION_FIND with same clientMutationId on network error during submit', async () => {
      vi.mocked(syncApi.submitSyncMutation).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
      expect(call.type).toBe('CREATE_EDITION_FIND')
      expect(call.clientMutationId).toBe('abc123')
      expect(call.name).toBe('My Edition')
      expect(call.payload).toEqual(
        expect.objectContaining({
          localId: 'local-abc123',
          flavourId: 'f-new',
          name: 'My Edition',
          source: 'OURS',
        }),
      )

      // Saved-offline notice shown.
      expect(await screen.findByText(en.createEdition.savedOffline)).toBeInTheDocument()
    })

    it('shows form error on non-network error during submit (e.g. 400)', async () => {
      const { ApiError } = await import('../api/client')
      vi.mocked(syncApi.submitSyncMutation).mockRejectedValue(
        new ApiError(400, 'VALIDATION_ERROR', 'Invalid photo'),
      )

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      // Form error shown; no queue.
      expect(await screen.findByText('Invalid photo')).toBeInTheDocument()
      expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
      expect(syncApi.submitSyncMutation).toHaveBeenCalledTimes(1)
    })

    it('queues CREATE_EDITION_FIND offline when useOnlineStatus is false', async () => {
      vi.mocked(useOnlineStatus).mockReturnValue(false)

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
      expect(call.type).toBe('CREATE_EDITION_FIND')
      expect(call.clientMutationId).toBe('abc123')

      // Saved-offline notice shown.
      expect(await screen.findByText(en.createEdition.savedOffline)).toBeInTheDocument()
    })

    it('queues single CREATE_EDITION_FIND when targetFlavourId starts with local-', async () => {
      // Use sequential ids to verify distinct clientMutationId and localEditionId.
      let idCounter = 0
      vi.mocked(outbox.createClientMutationId).mockImplementation(() => `id${++idCounter}`)

      try {
        vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))
        vi.mocked(catalogApi.createFlavour).mockRejectedValue(new NetworkError('offline'))

        render(<CreateEditionFlow />)

        // Offline brand -> local-id1.
        fireEvent.change(await screen.findByLabelText('Brand name'), {
          target: { value: 'New Brand' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
        await screen.findByLabelText('Flavour name')

        // Offline flavour under local brand -> local-id2.
        fireEvent.change(screen.getByLabelText('Flavour name'), {
          target: { value: 'Original' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
        await screen.findByLabelText('Edition name')

        // Attach photo and create edition with local flavour id.
        fireEvent.change(screen.getByLabelText('Edition name'), {
          target: { value: 'My Edition' },
        })
        fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
        fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

        await waitFor(() => {
          expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(3)
        })
        const editionCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[2][0]
        expect(editionCall.type).toBe('CREATE_EDITION_FIND')
        // clientMutationId is id3 (third call to createClientMutationId).
        expect(editionCall.clientMutationId).toBe('id3')
        expect(editionCall.name).toBe('My Edition')
        expect(editionCall.payload).toEqual(
          expect.objectContaining({
            // localEditionId is local-id4 (fourth call to createClientMutationId).
            localId: 'local-id4',
            flavourId: 'local-id2',
            name: 'My Edition',
            source: 'OURS',
          }),
        )
        expect(editionCall.fullBlob).toBeInstanceOf(Blob)
        expect(editionCall.previewBlob).toBeInstanceOf(Blob)

        // No batch call, no createEdition API call.
        expect(outbox.enqueueOutboxMutations).not.toHaveBeenCalled()
        expect(catalogApi.createEdition).not.toHaveBeenCalled()

        // Saved-offline notice shown.
        expect(await screen.findByText(en.createEdition.savedOffline)).toBeInTheDocument()
      } finally {
        // Restore the default id so later tests are not affected.
        vi.mocked(outbox.createClientMutationId).mockReturnValue('abc123')
      }
    })

    it('submits CREATE_EDITION_FIND with resolved local flavour alias when online', async () => {
      vi.mocked(outbox.resolveLocalId).mockResolvedValue('f-reconciled')

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      await waitFor(() => {
        expect(syncApi.submitSyncMutation).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'CREATE_EDITION_FIND',
            payload: expect.objectContaining({
              flavourId: 'f-reconciled',
            }),
          }),
        )
      })

      // No enqueue when resolved to server id.
      expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()

      // Navigate to the new edition.
      await waitFor(() => {
        expect(router.navigate).toHaveBeenCalledWith('/editions/e-new')
      })

      // Reset mock for subsequent tests.
      vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => id)
    })

    it('photo offline path does not call blobToBase64', async () => {
      vi.mocked(useOnlineStatus).mockReturnValue(false)

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      await waitFor(() => {
        expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
      })
      const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
      expect(call.type).toBe('CREATE_EDITION_FIND')
      expect(call.fullBlob).toBeInstanceOf(Blob)
      expect(call.previewBlob).toBeInstanceOf(Blob)

      // blobToBase64 not called when offline (blobs queued directly).
      expect(outbox.blobToBase64).not.toHaveBeenCalled()
    })

    it('photo flow enqueue failure with network-like error does NOT queue plain CREATE_EDITION', async () => {
      vi.mocked(useOnlineStatus).mockReturnValue(false)
      vi.mocked(outbox.enqueueOutboxMutation).mockRejectedValue(new NetworkError('offline'))

      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      fireEvent.change(screen.getByLabelText('Edition name'), {
        target: { value: 'My Edition' },
      })
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      fireEvent.click(screen.getByRole('button', { name: 'Create and add to my collection' }))

      // Form error shown; no fallback queue.
      expect(await screen.findByText(en.createEdition.editionsLoadFailed)).toBeInTheDocument()

      // All calls are CREATE_EDITION_FIND (no plain CREATE_EDITION).
      const calls = vi.mocked(outbox.enqueueOutboxMutation).mock.calls
      for (const call of calls) {
        expect(call[0].type).toBe('CREATE_EDITION_FIND')
      }

      // Photo still visible/can retry.
      expect(screen.getByRole('button', { name: 'Retake' })).toBeInTheDocument()
    })

    it('no-photo with local flavour id queues CREATE_EDITION directly without calling createEdition', async () => {
      // Use sequential ids to verify distinct brand/flavour/edition temp ids.
      let idCounter = 0
      vi.mocked(outbox.createClientMutationId).mockImplementation(() => `id${++idCounter}`)

      try {
        vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))
        vi.mocked(catalogApi.createFlavour).mockRejectedValue(new NetworkError('offline'))

        render(<CreateEditionFlow />)

        // Offline brand -> local-id1 (first createClientMutationId call).
        fireEvent.change(await screen.findByLabelText('Brand name'), {
          target: { value: 'New Brand' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
        await screen.findByLabelText('Flavour name')

        // Offline flavour under local brand -> local-id2 (second call).
        fireEvent.change(screen.getByLabelText('Flavour name'), {
          target: { value: 'Original' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
        await screen.findByLabelText('Edition name')

        // Create edition without photo under local flavour id.
        fireEvent.change(screen.getByLabelText('Edition name'), {
          target: { value: 'My Edition' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create only' }))

        await waitFor(() => {
          expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(3)
        })

        // Brand and flavour temp ids are distinct (id1, id2).
        const brandCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0][0]
        expect(brandCall.type).toBe('CREATE_BRAND')
        expect(brandCall.payload).toEqual(expect.objectContaining({ localId: 'local-id1' }))
        const flavourCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[1][0]
        expect(flavourCall.type).toBe('CREATE_FLAVOUR')
        expect(flavourCall.payload).toEqual(
          expect.objectContaining({ localId: 'local-id2', brandId: 'local-id1' }),
        )

        // Edition temp id is distinct (id3, third call).
        const editionCall = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[2][0]
        expect(editionCall.type).toBe('CREATE_EDITION')
        expect(editionCall.name).toBe('My Edition')
        expect(editionCall.payload).toEqual({
          localId: 'local-id3',
          flavourId: 'local-id2',
          name: 'My Edition',
          source: 'OURS',
        })

        // No createEdition API call, no batch call.
        expect(catalogApi.createEdition).not.toHaveBeenCalled()
        expect(outbox.enqueueOutboxMutations).not.toHaveBeenCalled()

        // Saved-offline notice shown.
        expect(await screen.findByText(en.createEdition.savedOffline)).toBeInTheDocument()
      } finally {
        // Restore the default id so later tests are not affected.
        vi.mocked(outbox.createClientMutationId).mockReturnValue('abc123')
      }
    })

    it('capture button remains available when photo is not yet attached', async () => {
      render(<CreateEditionFlow />)

      fireEvent.change(await screen.findByLabelText('Brand name'), {
        target: { value: 'New Brand' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
      await screen.findByLabelText('Flavour name')

      fireEvent.change(screen.getByLabelText('Flavour name'), {
        target: { value: 'Original' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))
      await screen.findByLabelText('Edition name')

      // Capture button visible before photo.
      expect(screen.getByTestId('capture-photo')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Retake' })).not.toBeInTheDocument()

      // Attach photo -> capture replaced by retake.
      fireEvent.click(screen.getByTestId('capture-photo').querySelector('button')!)
      await screen.findByRole('button', { name: 'Retake' })
      expect(screen.queryByTestId('capture-photo')).not.toBeInTheDocument()
    })

    it('resolves local brand id before creating flavour when online', async () => {
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))

      try {
        // Mock resolveLocalId to return reconciled server id for the brand.
        vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => {
          if (id.startsWith('local-')) return 'b-reconciled'
          return id
        })

        render(<CreateEditionFlow />)

        // Offline brand -> local-... (queued).
        fireEvent.change(await screen.findByLabelText('Brand name'), {
          target: { value: 'New Brand' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
        await screen.findByLabelText('Flavour name')

        // Fill flavour name and create (online, but brand id resolves to server).
        fireEvent.change(screen.getByLabelText('Flavour name'), {
          target: { value: 'Original' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create flavour' }))

        await waitFor(() => {
          expect(catalogApi.createFlavour).toHaveBeenCalledWith({
            brandId: 'b-reconciled',
            name: 'Original',
            source: 'OURS',
          })
        })

        // Duplicate check also used the resolved brand id.
        expect(hasExactLocalDuplicate).toHaveBeenCalledWith('Original', {
          kind: 'flavour',
          brandId: 'b-reconciled',
        })
      } finally {
        // Reset mock for subsequent tests.
        vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => id)
      }
    })

    it('resolves local brand id before detecting similar flavours', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))

      try {
        // Mock resolveLocalId to return reconciled server id for the brand.
        vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => {
          if (id.startsWith('local-')) return 'b-server'
          return id
        })

        render(<CreateEditionFlow />)

        // Offline brand -> local-... (queued).
        fireEvent.change(await screen.findByLabelText('Brand name'), {
          target: { value: 'New Brand' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
        await screen.findByLabelText('Flavour name')

        // Type flavour name to trigger similar-flavour detection.
        fireEvent.change(screen.getByLabelText('Flavour name'), {
          target: { value: 'Originl' },
        })

        // Flush debounce so the effect runs and awaits resolveLocalId.
        await flushDebounce()

        // Assert detectSimilarFlavours was called with the resolved brand id.
        await waitFor(() => {
          expect(detectSimilarFlavours).toHaveBeenCalledWith('Originl', {
            brandId: 'b-server',
          })
        })
      } finally {
        vi.useRealTimers()
        // Reset mock for subsequent tests.
        vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => id)
      }
    })

    it('cancels stale similar-flavour detection when input changes during resolution', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      vi.mocked(catalogApi.createBrand).mockRejectedValue(new NetworkError('offline'))

      // Create a deferred promise to control when resolveLocalId resolves.
      let resolveDeferred: (value: string) => void = () => {}
      const deferredPromise = new Promise<string>((resolve) => {
        resolveDeferred = resolve
      })

      try {
        // Mock resolveLocalId to return the deferred promise for local ids.
        vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => {
          if (id.startsWith('local-')) return await deferredPromise
          return id
        })

        const matches: DetectedFlavour[] = [
          {
            id: 'f1',
            brandId: 'b-server',
            name: 'Original',
            similarity: {
              normalizedA: 'test',
              normalizedB: 'test',
              exact: false,
              score: 0.8,
              tokenOverlap: 0.5,
              trigram: 0.7,
              levenshtein: 0.9,
              strong: true,
            },
          },
        ]
        vi.mocked(detectSimilarFlavours).mockResolvedValue(matches)

        render(<CreateEditionFlow />)

        // Offline brand -> local-... (queued).
        fireEvent.change(await screen.findByLabelText('Brand name'), {
          target: { value: 'New Brand' },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Create brand' }))
        await screen.findByLabelText('Flavour name')

        // Type first flavour name to trigger similar-flavour detection.
        fireEvent.change(screen.getByLabelText('Flavour name'), {
          target: { value: 'Originl' },
        })

        // Flush debounce so the effect runs and awaits resolveLocalId (which is deferred).
        await flushDebounce()

        // Change the input before the deferred resolves. This cancels the first effect.
        fireEvent.change(screen.getByLabelText('Flavour name'), {
          target: { value: 'Origina' },
        })

        // Resolve the deferred promise (simulating slow network).
        resolveDeferred('b-server')

        // Flush microtasks and timers to let any pending work settle.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0)
        })

        // Assert that detectSimilarFlavours was NOT called with the stale name 'Originl'.
        // The effect should have been cancelled before calling detectSimilarFlavours.
        expect(detectSimilarFlavours).not.toHaveBeenCalledWith('Originl', {
          brandId: 'b-server',
        })

        // No warning shown for the stale result.
        expect(screen.queryByText(en.similarity.flavoursHeading)).not.toBeInTheDocument()
      } finally {
        vi.useRealTimers()
        // Always resolve deferred to avoid hanging, even if test fails early.
        resolveDeferred('b-server')
        // Reset mock for subsequent tests.
        vi.mocked(outbox.resolveLocalId).mockImplementation(async (id: string) => id)
      }
    })
  })
})
