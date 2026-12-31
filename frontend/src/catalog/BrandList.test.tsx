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

  it('renders brand list with summary lines and labelled progress', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavourCount: 2,
        ownedEditionCount: 3,
        editionCount: 5,
      }),
      makeBrand({
        id: 'b2',
        name: 'Coca-Cola',
        flavourCount: 1,
        ownedEditionCount: 0,
        editionCount: 10,
      }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('2 flavours · 5 editions')).toBeInTheDocument()
    expect(screen.getByText('You have 3 of 5 editions')).toBeInTheDocument()
    expect(screen.getByText('Coca-Cola')).toBeInTheDocument()
    expect(screen.getByText('1 flavour · 10 editions')).toBeInTheDocument()
    expect(screen.getByText('You have 0 of 10 editions')).toBeInTheDocument()
    const bars = screen.getAllByTestId('brand-progress-bar')
    expect(bars).toHaveLength(2)
    const fills = screen.getAllByTestId('brand-progress-fill')
    expect(fills[0]).toHaveStyle({ width: '60%' })
    expect(fills[1]).toHaveStyle({ width: '0%' })
    // No bare "x of y" progress text.
    expect(screen.queryByText('3 of 5')).not.toBeInTheDocument()
    expect(screen.queryByText('0 of 10')).not.toBeInTheDocument()
  })

  it('shows a partial progress bar with correct width and labelled text', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavourCount: 2,
        ownedEditionCount: 2,
        editionCount: 3,
      }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('2 flavours · 3 editions')).toBeInTheDocument()
    expect(screen.getByText('You have 2 of 3 editions')).toBeInTheDocument()
    const bar = screen.getByTestId('brand-progress-bar')
    expect(bar).toHaveAttribute('aria-hidden', 'true')
    expect(bar).toHaveClass('h-2', 'w-full', 'overflow-hidden', 'rounded-full', 'bg-text/25')
    const fill = screen.getByTestId('brand-progress-fill')
    expect(fill).toHaveClass('block', 'h-full', 'rounded-full', 'bg-accent')
    expect(fill).toHaveStyle({ width: '67%' })
    expect(
      screen.getByRole('button', {
        name: 'Open brand Red Bull, 2 flavours · 3 editions, You have 2 of 3 editions',
      }),
    ).toBeInTheDocument()
  })

  it('shows a check mark and complete text with no progress bar when all editions are collected', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavourCount: 2,
        ownedEditionCount: 3,
        editionCount: 3,
      }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('2 flavours · 3 editions')).toBeInTheDocument()
    expect(screen.getByText('✓')).toBeInTheDocument()
    expect(screen.getByText('All 3 editions collected')).toBeInTheDocument()
    expect(screen.queryByTestId('brand-progress-bar')).not.toBeInTheDocument()
    expect(screen.queryByText('You have 3 of 3 editions')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Open brand Red Bull, 2 flavours · 3 editions, All 3 editions collected',
      }),
    ).toBeInTheDocument()
  })

  it('shows no progress bar and no error for a brand with no editions', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavourCount: 1,
        ownedEditionCount: 0,
        editionCount: 0,
      }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('1 flavour · No editions yet')).toBeInTheDocument()
    expect(screen.queryByTestId('brand-progress-bar')).not.toBeInTheDocument()
    expect(screen.queryByText(/You have/)).not.toBeInTheDocument()
    expect(screen.queryByText(/All .* collected/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Open brand Red Bull, 1 flavour · No editions yet' }),
    ).toBeInTheDocument()
  })

  it('uses singular forms for one flavour and one edition (partial)', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavourCount: 1,
        ownedEditionCount: 0,
        editionCount: 1,
      }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('1 flavour · 1 edition')).toBeInTheDocument()
    expect(screen.getByText('You have 0 of 1 edition')).toBeInTheDocument()
    expect(screen.getByTestId('brand-progress-fill')).toHaveStyle({ width: '0%' })
    expect(
      screen.getByRole('button', {
        name: 'Open brand Red Bull, 1 flavour · 1 edition, You have 0 of 1 edition',
      }),
    ).toBeInTheDocument()
  })

  it('uses the singular complete form for one edition', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavourCount: 1,
        ownedEditionCount: 1,
        editionCount: 1,
      }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('1 flavour · 1 edition')).toBeInTheDocument()
    expect(screen.getByText('✓')).toBeInTheDocument()
    expect(screen.getByText('All 1 edition collected')).toBeInTheDocument()
    expect(screen.queryByTestId('brand-progress-bar')).not.toBeInTheDocument()
  })

  it('treats owned above total as complete instead of showing an over-100% progress', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavourCount: 1,
        ownedEditionCount: 5,
        editionCount: 3,
      }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('All 3 editions collected')).toBeInTheDocument()
    expect(screen.queryByTestId('brand-progress-bar')).not.toBeInTheDocument()
    expect(screen.queryByText('You have 5 of 3 editions')).not.toBeInTheDocument()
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
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Open brand Red Bull, 1 flavour · 2 editions, You have 0 of 2 editions',
      }),
    )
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
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Open brand Test Brand, 1 flavour · 2 editions, You have 0 of 2 editions',
      }),
    )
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
    expect(screen.getByText('You have 0 of 5 editions')).toBeInTheDocument()

    unmount()

    // Second render: owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 1, editionCount: 5 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('You have 1 of 5 editions')).toBeInTheDocument()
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
    expect(screen.getByText('You have 2 of 5 editions')).toBeInTheDocument()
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
    expect(screen.getByText('1 flavour · 2 editions')).toBeInTheDocument()
    expect(screen.getByText('You have 0 of 2 editions')).toBeInTheDocument()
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
      expect(screen.getByText('You have 1 of 5 editions')).toBeInTheDocument()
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
      expect(screen.getByText('You have 2 of 5 editions')).toBeInTheDocument()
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
    // The pending brand has no editions yet: summary only, no progress bar
    // for it (only the API brand's bar is present).
    expect(screen.getByText('1 flavour · No editions yet')).toBeInTheDocument()
    expect(screen.getAllByTestId('brand-progress-bar')).toHaveLength(1)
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
