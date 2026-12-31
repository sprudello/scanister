import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import FlavourList from './FlavourList'
import * as catalogApi from '../api/catalog'
import * as router from '../app/router'
import type {
  BrandDetail,
  ContentRevision,
  EditionSummary,
  FlavourWithCounts,
} from '../api/catalog'
import type {
  LocalBrandDetail,
  LocalEditionSummary,
  LocalFlavourSummary,
} from '../offline/localCatalog'
import { en } from '../i18n/en'
import { NetworkError } from '../lib/errors'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'

vi.mock('../api/catalog')
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))
// Offline fallback modules (E2-S7): default to online with no local data.
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))
vi.mock('../offline/localCatalog', () => ({
  readLocalBrand: vi.fn(async () => null),
  isLocalCatalogueSynced: vi.fn(async () => false),
}))

import useOnlineStatus from '../lib/useOnlineStatus'
import * as localCatalog from '../offline/localCatalog'

function makeEdition(
  overrides: Partial<EditionSummary> & { id: string; name: string },
): EditionSummary {
  return {
    flavourId: 'f1',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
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
    editionCount: 2,
    ownedEditionCount: 0,
    ...overrides,
  }
}

function makeBrand(overrides: Partial<BrandDetail> & { id: string; name: string }): BrandDetail {
  return {
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    flavours: [],
    ownedEditionCount: 0,
    ...overrides,
  }
}

describe('FlavourList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset offline fallback defaults so per-test overrides don't leak.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    // RevisionHistory renders on load; keep its fetch resolved so existing tests stay green.
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue([])
    vi.mocked(catalogApi.updateBrandName).mockImplementation(async (id: string, name: string) => ({
      id,
      name,
      normalizedName: name.toLowerCase(),
      source: 'OURS' as const,
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }))
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getBrand).mockReturnValue(new Promise(() => {}))
    render(<FlavourList brandId="b1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading brand…')
  })

  it('renders flavour list with progress text', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 3,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 5,
            ownedEditionCount: 2,
            editions: [
              makeEdition({ id: 'e1', name: 'Original 330ml', flavourId: 'f1' }),
              makeEdition({ id: 'e2', name: 'Original 500ml', flavourId: 'f1' }),
              makeEdition({ id: 'e3', name: 'Original 250ml', flavourId: 'f1' }),
              makeEdition({ id: 'e4', name: 'Original 473ml', flavourId: 'f1' }),
              makeEdition({ id: 'e5', name: 'Original 355ml', flavourId: 'f1' }),
            ],
          }),
          makeFlavour({
            id: 'f2',
            name: 'Zero',
            editionCount: 3,
            ownedEditionCount: 1,
            editions: [
              makeEdition({ id: 'e6', name: 'Zero 330ml', flavourId: 'f2' }),
              makeEdition({ id: 'e7', name: 'Zero 500ml', flavourId: 'f2' }),
              makeEdition({ id: 'e8', name: 'Zero 250ml', flavourId: 'f2' }),
            ],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    // Brand summary + labelled progress = sum of edition counts (8), owned = 3
    expect(screen.getByText('2 flavours · 8 editions')).toBeInTheDocument()
    expect(screen.getByText('You have 3 of 8 editions')).toBeInTheDocument()
    expect(screen.getByTestId('brand-page-progress-bar')).toBeInTheDocument()
    expect(screen.queryByText('3 of 8')).not.toBeInTheDocument()
    expect(screen.getByText('Original · 2 of 5 editions')).toBeInTheDocument()
    expect(screen.getByText('Zero · 1 of 3 editions')).toBeInTheDocument()
    // Editions are rendered below their flavour headings.
    expect(screen.getByRole('button', { name: 'Open edition Original 330ml' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open edition Zero 330ml' })).toBeInTheDocument()
  })

  it('shows a complete brand progress check and no bar when all editions are owned', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 2,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 2,
            ownedEditionCount: 2,
            editions: [
              makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' }),
              makeEdition({ id: 'e2', name: '500ml', flavourId: 'f1' }),
            ],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('All 2 editions collected')).toBeInTheDocument()
    })
    expect(screen.getByText('✓')).toBeInTheDocument()
    expect(screen.queryByTestId('brand-page-progress-bar')).not.toBeInTheDocument()
    expect(screen.queryByText('2 of 2')).not.toBeInTheDocument()
  })

  it('shows singular complete progress and clamps owned above total', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 5,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 1,
            editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('All 1 edition collected')).toBeInTheDocument()
    })
    expect(screen.getByText('Original · 1 of 1 edition')).toBeInTheDocument()
    expect(screen.queryByTestId('brand-page-progress-bar')).not.toBeInTheDocument()
  })

  it('shows no progress bar or extra progress line when the brand has no editions', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Mate',
            editionCount: 0,
            ownedEditionCount: 0,
            editions: [],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('1 flavour · No editions yet')).toBeInTheDocument()
    })
    expect(screen.getByText('Mate · No editions yet')).toBeInTheDocument()
    expect(screen.getByText(en.catalogBrowse.noEditions)).toBeInTheDocument()
    expect(screen.queryByTestId('brand-page-progress-bar')).not.toBeInTheDocument()
    expect(screen.queryByText('No editions yet')).not.toBeInTheDocument()
  })

  it('shows a partial progress bar with clamped percent', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 1,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Mate',
            editionCount: 3,
            ownedEditionCount: 1,
            editions: [
              makeEdition({ id: 'e1', name: 'Mate 330ml', flavourId: 'f1' }),
              makeEdition({ id: 'e2', name: 'Mate 500ml', flavourId: 'f1' }),
              makeEdition({ id: 'e3', name: 'Mate 250ml', flavourId: 'f1' }),
            ],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 1 of 3 editions')).toBeInTheDocument()
    })
    const bar = screen.getByTestId('brand-page-progress-bar')
    expect(bar.firstElementChild).toHaveStyle({ width: '33%' })
  })

  it('keeps the info explanation collapsed by default and toggles it repeatedly', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    const infoButton = await screen.findByRole('button', {
      name: en.catalogBrowse.infoButtonLabel,
    })
    expect(infoButton).toHaveAttribute('aria-expanded', 'false')
    expect(infoButton).toHaveAttribute('aria-controls', 'catalogue-info-explanation')
    expect(infoButton.className).toContain('min-h-11')
    expect(infoButton.className).toContain('min-w-11')
    expect(screen.queryByText(en.catalogBrowse.infoExplanation)).not.toBeInTheDocument()
    expect(document.getElementById('catalogue-info-explanation')).toBeNull()

    fireEvent.click(infoButton)
    expect(infoButton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(en.catalogBrowse.infoExplanation)).toBeInTheDocument()
    expect(document.getElementById('catalogue-info-explanation')).toHaveTextContent(
      en.catalogBrowse.infoExplanation,
    )

    fireEvent.click(infoButton)
    expect(infoButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(en.catalogBrowse.infoExplanation)).not.toBeInTheDocument()

    fireEvent.click(infoButton)
    expect(infoButton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(en.catalogBrowse.infoExplanation)).toBeInTheDocument()
  })

  it('renders editions below a flavour heading and navigates on edition and Yours taps', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 1,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Mate',
            editionCount: 2,
            ownedEditionCount: 1,
            editions: [
              makeEdition({ id: 'e-no-photo', name: 'Beta', flavourId: 'f1' }),
              makeEdition({ id: 'e-photo', name: 'Alpha', flavourId: 'f1', titlePhotoId: 'p1' }),
            ],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Mate · 1 of 2 editions')).toBeInTheDocument()
    })
    const headingButton = screen.getByRole('button', {
      name: /^Open flavour Mate/,
    })
    expect(headingButton.getAttribute('aria-label')).toContain('1 of 2 editions')
    expect(screen.getByRole('img', { name: 'Alpha' })).toBeInTheDocument()
    expect(screen.getByText('Not discovered yet')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open edition Alpha' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e-photo')

    fireEvent.click(screen.getByRole('button', { name: 'Yours Alpha' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e-photo?addFind=1')
  })

  it('encodes special characters in edition ids when navigating', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Mate',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [makeEdition({ id: 'e with spaces', name: 'Special', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Open edition Special' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e%20with%20spaces')
    fireEvent.click(screen.getByRole('button', { name: 'Yours Special' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e%20with%20spaces?addFind=1')
  })

  it('falls back to editionCount when a flavour has no editions array', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 1,
        flavours: [makeFlavour({ id: 'f1', name: 'Mate', editionCount: 2, ownedEditionCount: 1 })],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Mate · 1 of 2 editions')).toBeInTheDocument()
    })
    expect(screen.getByText('1 flavour · 2 editions')).toBeInTheDocument()
    expect(screen.getByText(en.catalogBrowse.noEditions)).toBeInTheDocument()
  })

  it('shows empty state when brand has no flavours', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Empty Brand', flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('No flavours for this brand yet.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getBrand).mockRejectedValue(new NetworkError())
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Failed to load the catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('calls navigate with encoded flavour id when a flavour is tapped', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavours: [makeFlavour({ id: 'f-1', name: 'Original' })],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Original · 0 of 2 editions')).toBeInTheDocument()
    })
    const button = screen.getByRole('button', { name: /^Open flavour Original/ })
    expect(button.getAttribute('aria-label')).toContain('0 of 2 editions')
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith('/catalog/flavours/f-1')
  })

  it('encodes special characters in flavour id when navigating', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavours: [makeFlavour({ id: 'f with spaces', name: 'Test Flavour' })],
      }),
    )
    render(<FlavourList brandId="b1" />)

    const button = await screen.findByRole('button', { name: /^Open flavour Test Flavour/ })
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith('/catalog/flavours/f%20with%20spaces')
  })

  it('updates progress when component remounts with updated API response (after find created)', async () => {
    // First render: brand owned = 0, flavour f1 owned = 0 of 2, f2 owned = 0 of 3.
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 2,
            ownedEditionCount: 0,
            editions: [
              makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' }),
              makeEdition({ id: 'e2', name: '500ml', flavourId: 'f1' }),
            ],
          }),
          makeFlavour({
            id: 'f2',
            name: 'Zero',
            editionCount: 3,
            ownedEditionCount: 0,
            editions: [
              makeEdition({ id: 'e3', name: 'Zero 330ml', flavourId: 'f2' }),
              makeEdition({ id: 'e4', name: 'Zero 500ml', flavourId: 'f2' }),
              makeEdition({ id: 'e5', name: 'Zero 250ml', flavourId: 'f2' }),
            ],
          }),
        ],
      }),
    )
    const { unmount } = render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    // Brand aggregate progress is distinct from each flavour's progress.
    expect(screen.getByText('You have 0 of 5 editions')).toBeInTheDocument()
    expect(screen.getByText('Original · 0 of 2 editions')).toBeInTheDocument()
    expect(screen.getByText('Zero · 0 of 3 editions')).toBeInTheDocument()

    unmount()

    // Second render: brand owned = 1, flavour f1 owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 1,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 2,
            ownedEditionCount: 1,
            editions: [
              makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' }),
              makeEdition({ id: 'e2', name: '500ml', flavourId: 'f1' }),
            ],
          }),
          makeFlavour({
            id: 'f2',
            name: 'Zero',
            editionCount: 3,
            ownedEditionCount: 0,
            editions: [
              makeEdition({ id: 'e3', name: 'Zero 330ml', flavourId: 'f2' }),
              makeEdition({ id: 'e4', name: 'Zero 500ml', flavourId: 'f2' }),
              makeEdition({ id: 'e5', name: 'Zero 250ml', flavourId: 'f2' }),
            ],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('You have 1 of 5 editions')).toBeInTheDocument()
    expect(screen.getByText('Original · 1 of 2 editions')).toBeInTheDocument()
    expect(screen.getByText('Zero · 0 of 3 editions')).toBeInTheDocument()
  })

  it('saves a trimmed name, reloads the brand and refetches revision history', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await screen.findByRole('button', { name: 'Edit name' })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(1)

    screen.getByRole('button', { name: 'Edit name' }).click()
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: '  Monster  ' } })
    screen.getByRole('button', { name: 'Save' }).click()

    await waitFor(() => {
      expect(catalogApi.updateBrandName).toHaveBeenCalledWith('b1', 'Monster')
    })
    // Brand reloaded and revision history refetched (refreshKey bumped).
    await waitFor(() => {
      expect(catalogApi.getBrand).toHaveBeenCalledTimes(2)
      expect(catalogApi.getBrandRevisions).toHaveBeenCalledTimes(2)
    })
  })

  it('shows an error message when saving the name fails', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.updateBrandName).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Server exploded'),
    )
    render(<FlavourList brandId="b1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Edit name' }))
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Monster' } })
    screen.getByRole('button', { name: 'Save' }).click()

    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })

  it('renders revision history with revisions', async () => {
    const revisions: ContentRevision[] = [
      {
        id: 'r1',
        entityType: 'BRAND',
        entityId: 'b1',
        fieldName: 'name',
        oldValue: 'Red Bull',
        newValue: 'Monster',
        changedBy: 'u2',
        changedByName: 'Bob',
        changedAt: '2026-01-02T00:00:00.000Z',
      },
    ]
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue(revisions)
    render(<FlavourList brandId="b1" />)

    expect(await screen.findByRole('heading', { name: 'Revision history' })).toBeInTheDocument()
    // Scope to the history card so old/new values cannot match elsewhere.
    const history = screen.getByTestId('revision-history')
    await waitFor(() => {
      expect(within(history).getByText('Bob')).toBeInTheDocument()
      expect(within(history).getByText('Red Bull')).toBeInTheDocument()
      expect(within(history).getByText('Monster')).toBeInTheDocument()
    })
  })

  // --- E2-S7 offline fallback -------------------------------------------------

  it('renders local brand when the API fails while online', async () => {
    vi.mocked(catalogApi.getBrand).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('Original · 0 of 1 edition')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open edition 330ml' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error state for a server error even when local data exists', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.getBrand).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    // Local data would be available but must not be used for HTTP/API errors.
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.catalogBrowse.loadFailed)).toBeInTheDocument()
    expect(localCatalog.readLocalBrand).not.toHaveBeenCalled()
  })

  it('renders local brand when offline without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('Original · 0 of 1 edition')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open edition 330ml' })).toBeInTheDocument()
    expect(catalogApi.getBrand).not.toHaveBeenCalled()
  })

  it('shows the offline notice when offline, unsynced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.catalogueNotSaved)
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows the error state when offline, synced but brand missing', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.catalogBrowse.loadFailed)).toBeInTheDocument()
  })

  it('hides name editor and revision history when offline', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    // Name editor and revision history are hidden offline.
    expect(screen.queryByRole('button', { name: 'Edit name' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('revision-history')).not.toBeInTheDocument()
    // Notices are shown instead.
    expect(screen.getByText(en.offline.needsNetworkForEdits)).toBeInTheDocument()
    expect(screen.getByText(en.offline.revisionsOffline)).toBeInTheDocument()
  })

  it('refreshes silently on CATALOGUE_UPDATED_EVENT', async () => {
    const flavour = (owned: number) =>
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editionCount: 1,
        ownedEditionCount: owned,
        editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
      })
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, flavours: [flavour(0)] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 0 of 1 edition')).toBeInTheDocument()
    })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(1)

    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 1, flavours: [flavour(1)] }),
    )
    act(() => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('All 1 edition collected')).toBeInTheDocument()
    })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(2)
  })

  it('refreshes silently on OUTBOX_CHANGED_EVENT', async () => {
    const flavour = (owned: number) =>
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editionCount: 1,
        ownedEditionCount: owned,
        editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
      })
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, flavours: [flavour(0)] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 0 of 1 edition')).toBeInTheDocument()
    })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(1)

    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 1, flavours: [flavour(1)] }),
    )
    act(() => {
      window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('All 1 edition collected')).toBeInTheDocument()
    })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(2)
  })

  it('clears the offline notice and refetches when coming back online', async () => {
    // Start offline with nothing saved locally: calm status notice.
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    const { rerender } = render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.catalogueNotSaved)
    })
    expect(catalogApi.getBrand).not.toHaveBeenCalled()

    // Back online: the notice clears and the API is called again.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(catalogApi.getBrand).mockResolvedValue(makeBrand({ id: 'b1', name: 'Red Bull' }))
    rerender(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.queryByText(en.offline.catalogueNotSaved)).not.toBeInTheDocument()
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(1)
  })

  it('merges pending local-only flavours into API response when online', async () => {
    // Online, API returns one flavour, but local has a pending flavour not yet synced.
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [makeFlavour({ id: 'f1', name: 'Original', editionCount: 5 })],
      }),
    )
    const localBrand: LocalBrandDetail = makeBrand({
      id: 'b1',
      name: 'Red Bull',
      ownedEditionCount: 0,
      flavours: [
        makeFlavour({ id: 'f1', name: 'Original', editionCount: 5 }),
        {
          ...makeFlavour({
            id: 'f-pending',
            name: 'Offline Flavour',
            editionCount: 0,
            editions: [
              {
                ...makeEdition({
                  id: 'e-pending',
                  name: 'Offline Edition',
                  flavourId: 'f-pending',
                }),
                pending: true,
                owned: false,
              } as LocalEditionSummary,
            ],
          }),
          pending: true,
        } as LocalFlavourSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(localBrand)

    render(<FlavourList brandId="b1" />)

    // Both flavours should be rendered, pending flavour keeps its local edition.
    await waitFor(() => {
      expect(screen.getByText('Original · 0 of 5 editions')).toBeInTheDocument()
      expect(screen.getByText('Offline Flavour · 0 of 1 edition')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Open edition Offline Edition' })).toBeInTheDocument()
  })

  it('merges pending local-only editions into a matching API flavour when online', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    const localBrand: LocalBrandDetail = makeBrand({
      id: 'b1',
      name: 'Red Bull',
      ownedEditionCount: 0,
      flavours: [
        {
          ...makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [
              makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' }),
              {
                ...makeEdition({ id: 'e-pending', name: 'Offline Edition', flavourId: 'f1' }),
                pending: true,
                owned: false,
              } as LocalEditionSummary,
            ],
          }),
        } as LocalFlavourSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(localBrand)

    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Original · 0 of 2 editions')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Open edition 330ml' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open edition Offline Edition' })).toBeInTheDocument()
    // The pending edition is not owned, so the prior counts stay unchanged.
    expect(screen.getByText('You have 0 of 2 editions')).toBeInTheDocument()
  })

  it('counts a pending owned edition merged into an API flavour in heading and brand header', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Mate',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    const localBrand: LocalBrandDetail = makeBrand({
      id: 'b1',
      name: 'Red Bull',
      ownedEditionCount: 0,
      flavours: [
        {
          ...makeFlavour({
            id: 'f1',
            name: 'Mate',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [
              makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' }),
              {
                ...makeEdition({ id: 'e-pending', name: 'Offline Edition', flavourId: 'f1' }),
                pending: true,
                owned: true,
              } as LocalEditionSummary,
            ],
          }),
        } as LocalFlavourSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(localBrand)

    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Mate · 1 of 2 editions')).toBeInTheDocument()
    })
    expect(screen.queryByText('Mate · 0 of 2 editions')).not.toBeInTheDocument()
    expect(screen.getByText('You have 1 of 2 editions')).toBeInTheDocument()
    const bar = screen.getByTestId('brand-page-progress-bar')
    expect(bar.firstElementChild).toHaveStyle({ width: '50%' })
    expect(screen.getByRole('button', { name: 'Open edition Offline Edition' })).toBeInTheDocument()
  })

  it('counts owned editions of a pending local-only flavour in the brand header', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    const localBrand: LocalBrandDetail = makeBrand({
      id: 'b1',
      name: 'Red Bull',
      ownedEditionCount: 0,
      flavours: [
        makeFlavour({
          id: 'f1',
          name: 'Original',
          editionCount: 1,
          ownedEditionCount: 0,
          editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
        }),
        {
          ...makeFlavour({
            id: 'f-pending',
            name: 'Offline Flavour',
            editionCount: 1,
            ownedEditionCount: 1,
            editions: [
              {
                ...makeEdition({
                  id: 'e-pending',
                  name: 'Offline Edition',
                  flavourId: 'f-pending',
                }),
                pending: true,
                owned: true,
              } as LocalEditionSummary,
            ],
          }),
          pending: true,
        } as LocalFlavourSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(localBrand)

    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Offline Flavour · 1 of 1 edition')).toBeInTheDocument()
    })
    expect(screen.getByText('Original · 0 of 1 edition')).toBeInTheDocument()
    expect(screen.getByText('You have 1 of 2 editions')).toBeInTheDocument()
    const bar = screen.getByTestId('brand-page-progress-bar')
    expect(bar.firstElementChild).toHaveStyle({ width: '50%' })
  })

  it('does not merge a non-pending local edition missing from the API flavour', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [
          makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' })],
          }),
        ],
      }),
    )
    const localBrand: LocalBrandDetail = makeBrand({
      id: 'b1',
      name: 'Red Bull',
      ownedEditionCount: 0,
      flavours: [
        {
          ...makeFlavour({
            id: 'f1',
            name: 'Original',
            editionCount: 1,
            ownedEditionCount: 0,
            editions: [
              makeEdition({ id: 'e1', name: '330ml', flavourId: 'f1' }),
              makeEdition({ id: 'e2', name: 'Ghost Edition', flavourId: 'f1' }),
            ],
          }),
        } as LocalFlavourSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(localBrand)

    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Original · 0 of 1 edition')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Open edition 330ml' })).toBeInTheDocument()
    expect(screen.queryByText('Ghost Edition')).not.toBeInTheDocument()
  })

  it('does not show a non-pending local flavour missing from the API response', async () => {
    // Online, the API no longer returns f2 (server-deleted or merged). The
    // cached local row is NOT a pending overlay and must not reappear.
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [makeFlavour({ id: 'f1', name: 'Original', editionCount: 5 })],
      }),
    )
    const localBrand: LocalBrandDetail = makeBrand({
      id: 'b1',
      name: 'Red Bull',
      ownedEditionCount: 0,
      flavours: [
        makeFlavour({ id: 'f1', name: 'Original', editionCount: 5 }),
        makeFlavour({ id: 'f2', name: 'Ghost Flavour', editionCount: 0 }),
      ],
    })
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(localBrand)

    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Original · 0 of 5 editions')).toBeInTheDocument()
    })
    expect(screen.queryByText('Ghost Flavour')).not.toBeInTheDocument()
    expect(screen.queryByText(/Ghost Flavour ·/)).not.toBeInTheDocument()
  })
})
