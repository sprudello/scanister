import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import BrandList from './BrandList'
import * as catalogApi from '../api/catalog'
import * as router from '../app/router'
import type { BrandWithCounts } from '../api/catalog'
import type { LocalBrandWithCounts } from '../offline/localCatalog'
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
  readLocalBrands: vi.fn(async () => []),
  isLocalCatalogueSynced: vi.fn(async () => false),
}))

import useOnlineStatus from '../lib/useOnlineStatus'
import * as localCatalog from '../offline/localCatalog'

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
    ownedEditionCount: 0,
    ...overrides,
  }
}

describe('BrandList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset offline fallback defaults so per-test overrides don't leak.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.listBrands).mockReturnValue(new Promise(() => {}))
    render(<BrandList />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading brands…')
  })

  it('renders brand list with progress text and flavour count', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 3, editionCount: 5 }),
      makeBrand({ id: 'b2', name: 'Coca-Cola', ownedEditionCount: 0, editionCount: 10 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('3 of 5')).toBeInTheDocument()
    expect(screen.getByText('Coca-Cola')).toBeInTheDocument()
    expect(screen.getByText('0 of 10')).toBeInTheDocument()
    expect(screen.getAllByText(/flavours/)).toHaveLength(2)
  })

  it('shows empty state when no brands exist', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('No brands in the catalogue yet.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new NetworkError())
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Failed to load the catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('calls navigate with encoded brand id when a brand is tapped', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b-1', name: 'Red Bull' })])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open brand Red Bull' }))
    expect(router.navigate).toHaveBeenCalledWith('/catalog/brands/b-1')
  })

  it('encodes special characters in brand id when navigating', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b with spaces', name: 'Test Brand' }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Test Brand')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open brand Test Brand' }))
    expect(router.navigate).toHaveBeenCalledWith('/catalog/brands/b%20with%20spaces')
  })

  it('updates progress when component remounts with updated API response (after find created)', async () => {
    // First render: owned = 0
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
    ])
    const { unmount } = render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('0 of 5')).toBeInTheDocument()

    unmount()

    // Second render: owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 1, editionCount: 5 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('1 of 5')).toBeInTheDocument()
  })

  // --- E2-S7 offline fallback -------------------------------------------------

  it('renders local brands when the API fails while online', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 2, editionCount: 5 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('2 of 5')).toBeInTheDocument()
    // The local fallback replaces the error screen.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error state for a server error even when local data exists', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.listBrands).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    // Local data would be available but must not be used for HTTP/API errors.
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull' }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.catalogBrowse.loadFailed)).toBeInTheDocument()
    expect(screen.queryByText('Red Bull')).not.toBeInTheDocument()
    expect(localCatalog.readLocalBrands).not.toHaveBeenCalled()
  })

  it('shows the empty state when a network error falls back to a synced empty local catalogue', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('No brands in the catalogue yet.')).toBeInTheDocument()
    })
    // A synced empty catalogue is a real empty state, not an error.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders local brands when offline without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull' }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(catalogApi.listBrands).not.toHaveBeenCalled()
  })

  it('shows the offline notice when offline, unsynced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.catalogueNotSaved)
    })
    // A calm status notice, not the generic error screen.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows the existing empty state when offline, synced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('No brands in the catalogue yet.')).toBeInTheDocument()
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('refreshes silently on CATALOGUE_UPDATED_EVENT', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(catalogApi.listBrands).toHaveBeenCalledTimes(1)

    // Sync applied new data: the event triggers a silent refetch.
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 1, editionCount: 5 }),
    ])
    act(() => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('1 of 5')).toBeInTheDocument()
    })
    expect(catalogApi.listBrands).toHaveBeenCalledTimes(2)
  })

  it('refreshes silently on OUTBOX_CHANGED_EVENT', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(catalogApi.listBrands).toHaveBeenCalledTimes(1)

    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 2, editionCount: 5 }),
    ])
    act(() => {
      window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('2 of 5')).toBeInTheDocument()
    })
    expect(catalogApi.listBrands).toHaveBeenCalledTimes(2)
  })

  it('clears the offline notice and refetches when coming back online', async () => {
    // Start offline with nothing saved locally: calm status notice.
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    const { rerender } = render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.catalogueNotSaved)
    })
    expect(catalogApi.listBrands).not.toHaveBeenCalled()

    // Back online: the notice clears and the API is called again.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    rerender(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.queryByText(en.offline.catalogueNotSaved)).not.toBeInTheDocument()
    expect(catalogApi.listBrands).toHaveBeenCalledTimes(1)
  })

  it('merges pending local-only brands into API response when online', async () => {
    // Online, API returns one brand, but local has a pending brand not yet synced.
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
    ])
    const localBrands: LocalBrandWithCounts[] = [
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
      {
        ...makeBrand({
          id: 'b-pending',
          name: 'Offline Brand',
          ownedEditionCount: 0,
          editionCount: 0,
        }),
        pending: true,
      },
    ]
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue(localBrands)

    render(<BrandList />)

    // Both brands should be rendered.
    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
      expect(screen.getByText('Offline Brand')).toBeInTheDocument()
    })
  })

  it('does not show a non-pending local brand missing from the API response', async () => {
    // Online, the API no longer returns b2 (server-deleted or merged). The
    // cached local row is NOT a pending overlay and must not reappear.
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
    ])
    const localBrands: LocalBrandWithCounts[] = [
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
      makeBrand({ id: 'b2', name: 'Ghost Brand', ownedEditionCount: 0, editionCount: 0 }),
    ]
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue(localBrands)

    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.queryByText('Ghost Brand')).not.toBeInTheDocument()
  })
})
