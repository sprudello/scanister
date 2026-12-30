import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import FlavourList from './FlavourList'
import * as catalogApi from '../api/catalog'
import * as router from '../app/router'
import type { BrandDetail, ContentRevision, FlavourWithCounts } from '../api/catalog'
import type { LocalBrandDetail, LocalFlavourSummary } from '../offline/localCatalog'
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
          makeFlavour({ id: 'f1', name: 'Original', editionCount: 5, ownedEditionCount: 2 }),
          makeFlavour({ id: 'f2', name: 'Zero', editionCount: 3, ownedEditionCount: 1 }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    // Brand progress = sum of edition counts (8), owned = 3
    expect(screen.getByText('3 of 8')).toBeInTheDocument()
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.getByText('2 of 5')).toBeInTheDocument()
    expect(screen.getByText('Zero')).toBeInTheDocument()
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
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
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open flavour Original' }))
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

    const button = await screen.findByRole('button', { name: 'Open flavour Test Flavour' })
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
          makeFlavour({ id: 'f1', name: 'Original', editionCount: 2, ownedEditionCount: 0 }),
          makeFlavour({ id: 'f2', name: 'Zero', editionCount: 3, ownedEditionCount: 0 }),
        ],
      }),
    )
    const { unmount } = render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    // Brand aggregate progress is distinct from each flavour's progress.
    expect(screen.getByText('0 of 5')).toBeInTheDocument()
    expect(screen.getByText('0 of 2')).toBeInTheDocument()
    expect(screen.getByText('0 of 3')).toBeInTheDocument()

    unmount()

    // Second render: brand owned = 1, flavour f1 owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 1,
        flavours: [
          makeFlavour({ id: 'f1', name: 'Original', editionCount: 2, ownedEditionCount: 1 }),
          makeFlavour({ id: 'f2', name: 'Zero', editionCount: 3, ownedEditionCount: 0 }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('1 of 5')).toBeInTheDocument()
    expect(screen.getByText('1 of 2')).toBeInTheDocument()
    expect(screen.getByText('0 of 3')).toBeInTheDocument()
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
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('Original')).toBeInTheDocument()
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
        flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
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
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(1)

    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 2, flavours: [] }),
    )
    act(() => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('2 of 0')).toBeInTheDocument()
    })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(2)
  })

  it('refreshes silently on OUTBOX_CHANGED_EVENT', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(1)

    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 3, flavours: [] }),
    )
    act(() => {
      window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('3 of 0')).toBeInTheDocument()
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
          ...makeFlavour({ id: 'f-pending', name: 'Offline Flavour', editionCount: 0 }),
          pending: true,
        } as LocalFlavourSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(localBrand)

    render(<FlavourList brandId="b1" />)

    // Both flavours should be rendered.
    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
      expect(screen.getByText('Offline Flavour')).toBeInTheDocument()
    })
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
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.queryByText('Ghost Flavour')).not.toBeInTheDocument()
  })
})
