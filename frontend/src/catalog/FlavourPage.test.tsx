import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import FlavourPage from './FlavourPage'
import * as catalogApi from '../api/catalog'
import * as router from '../app/router'
import type { ContentRevision, FlavourDetail, EditionSummary } from '../api/catalog'
import type { LocalEditionSummary, LocalFlavourDetail } from '../offline/localCatalog'
import { en } from '../i18n/en'
import { NetworkError } from '../lib/errors'
import { buildCreateNewEditionUrl } from './createEditionLinks'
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
  readLocalFlavour: vi.fn(async () => null),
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
  overrides: Partial<FlavourDetail> & { id: string; name: string },
): FlavourDetail {
  return {
    brandId: 'b1',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    brandName: 'Red Bull',
    editions: [],
    ownedEditionCount: 0,
    ...overrides,
  }
}

describe('FlavourPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset offline fallback defaults so per-test overrides don't leak.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    // RevisionHistory renders on load; keep its fetch resolved so existing tests stay green.
    vi.mocked(catalogApi.getFlavourRevisions).mockResolvedValue([])
    vi.mocked(catalogApi.updateFlavourName).mockImplementation(
      async (id: string, name: string) => ({
        id,
        brandId: 'b1',
        name,
        normalizedName: name.toLowerCase(),
        source: 'OURS' as const,
        createdBy: 'u1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    )
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getFlavour).mockReturnValue(new Promise(() => {}))
    render(<FlavourPage flavourId="f1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading flavour…')
  })

  it('renders header with brand name, flavour name and progress', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        brandName: 'Red Bull',
        ownedEditionCount: 2,
        editions: [
          makeEdition({ id: 'e1', name: '330ml' }),
          makeEdition({ id: 'e2', name: '500ml' }),
        ],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.getByText('All 2 editions collected')).toBeInTheDocument()
    expect(screen.queryByText('2 of 2')).not.toBeInTheDocument()
  })

  it('shows labelled partial progress', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 1,
        editions: [
          makeEdition({ id: 'e1', name: '330ml' }),
          makeEdition({ id: 'e2', name: '500ml' }),
        ],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 1 of 2 editions')).toBeInTheDocument()
    })
    expect(screen.queryByText('1 of 2')).not.toBeInTheDocument()
  })

  it('shows singular progress for one edition', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 0 of 1 edition')).toBeInTheDocument()
    })
  })

  it('renders editions with photos first and placeholders', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [
          makeEdition({ id: 'e-no-photo', name: 'Beta' }),
          makeEdition({ id: 'e-photo', name: 'Alpha', titlePhotoId: 'p1' }),
        ],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })
    // Photos first: Alpha has a photo, Beta does not.
    const names = screen.getAllByRole('img').map((img) => img.getAttribute('alt'))
    expect(names).toEqual(['Alpha'])
    expect(screen.getByText('Not discovered yet')).toBeInTheDocument()
  })

  it('calls navigate with encoded edition id when an edition is tapped', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [makeEdition({ id: 'e-1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    const button = await screen.findByRole('button', { name: 'Open edition 330ml' })
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith('/editions/e-1')
  })

  it('calls navigate with addFind=1 when Yours is clicked', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [makeEdition({ id: 'e-1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    const yoursButton = await screen.findByRole('button', { name: 'Yours 330ml' })
    fireEvent.click(yoursButton)
    expect(router.navigate).toHaveBeenCalledWith('/editions/e-1?addFind=1')
  })

  it('shows empty state when flavour has no editions', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [] }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('No editions yet for this flavour.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new NetworkError())
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Failed to load the catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('updates progress when component remounts with updated API response (after find created)', async () => {
    // First render: owned = 0
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    const { unmount } = render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.getByText('You have 0 of 1 edition')).toBeInTheDocument()

    unmount()

    // Second render: owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 1,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.getByText('All 1 edition collected')).toBeInTheDocument()
  })

  it('saves a trimmed name, reloads the flavour and refetches revision history', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [] }),
    )
    render(<FlavourPage flavourId="f1" />)

    await screen.findByRole('button', { name: 'Edit name' })
    expect(catalogApi.getFlavour).toHaveBeenCalledTimes(1)

    screen.getByRole('button', { name: 'Edit name' }).click()
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: '  Zero  ' } })
    screen.getByRole('button', { name: 'Save' }).click()

    await waitFor(() => {
      expect(catalogApi.updateFlavourName).toHaveBeenCalledWith('f1', 'Zero')
    })
    // Flavour reloaded and revision history refetched (refreshKey bumped).
    await waitFor(() => {
      expect(catalogApi.getFlavour).toHaveBeenCalledTimes(2)
      expect(catalogApi.getFlavourRevisions).toHaveBeenCalledTimes(2)
    })
  })

  it('shows an error message when saving the name fails', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [] }),
    )
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.updateFlavourName).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Server exploded'),
    )
    render(<FlavourPage flavourId="f1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Edit name' }))
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Zero' } })
    screen.getByRole('button', { name: 'Save' }).click()

    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })

  it('renders revision history with revisions', async () => {
    const revisions: ContentRevision[] = [
      {
        id: 'r1',
        entityType: 'FLAVOUR',
        entityId: 'f1',
        fieldName: 'name',
        oldValue: 'Original',
        newValue: 'Zero',
        changedBy: 'u1',
        changedByName: 'Alice',
        changedAt: '2026-01-01T00:00:00.000Z',
      },
    ]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [] }),
    )
    vi.mocked(catalogApi.getFlavourRevisions).mockResolvedValue(revisions)
    render(<FlavourPage flavourId="f1" />)

    expect(await screen.findByRole('heading', { name: 'Revision history' })).toBeInTheDocument()
    // Scope to the history card so old/new values cannot match elsewhere.
    const history = screen.getByTestId('revision-history')
    await waitFor(() => {
      expect(within(history).getByText('Alice')).toBeInTheDocument()
      expect(within(history).getByText('Original')).toBeInTheDocument()
      expect(within(history).getByText('Zero')).toBeInTheDocument()
    })
  })

  // --- E2-S7 offline fallback -------------------------------------------------

  it('renders local flavour when the API fails while online', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.getByText('330ml')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error state for a server error even when local data exists', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    // Local data would be available but must not be used for HTTP/API errors.
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [] }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.catalogBrowse.loadFailed)).toBeInTheDocument()
    expect(localCatalog.readLocalFlavour).not.toHaveBeenCalled()
  })

  it('renders local flavour when offline without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(catalogApi.getFlavour).not.toHaveBeenCalled()
  })

  it('shows the offline notice when offline, unsynced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.catalogueNotSaved)
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows the error state when offline, synced but flavour missing', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.catalogBrowse.loadFailed)).toBeInTheDocument()
  })

  it('hides name editor and revision history when offline', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [] }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    // Name editor and revision history are hidden offline.
    expect(screen.queryByRole('button', { name: 'Edit name' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('revision-history')).not.toBeInTheDocument()
    // Notices are shown instead.
    expect(screen.getByText(en.offline.needsNetworkForEdits)).toBeInTheDocument()
    expect(screen.getByText(en.offline.revisionsOffline)).toBeInTheDocument()
  })

  it('refreshes silently on CATALOGUE_UPDATED_EVENT', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 0 of 1 edition')).toBeInTheDocument()
    })
    expect(catalogApi.getFlavour).toHaveBeenCalledTimes(1)

    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 2,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    act(() => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('All 1 edition collected')).toBeInTheDocument()
    })
    expect(catalogApi.getFlavour).toHaveBeenCalledTimes(2)
  })

  it('refreshes silently on OUTBOX_CHANGED_EVENT', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 0 of 1 edition')).toBeInTheDocument()
    })
    expect(catalogApi.getFlavour).toHaveBeenCalledTimes(1)

    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 3,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    act(() => {
      window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('All 1 edition collected')).toBeInTheDocument()
    })
    expect(catalogApi.getFlavour).toHaveBeenCalledTimes(2)
  })

  it('clears the offline notice and refetches when coming back online', async () => {
    // Start offline with nothing saved locally: calm status notice.
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(null)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    const { rerender } = render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.catalogueNotSaved)
    })
    expect(catalogApi.getFlavour).not.toHaveBeenCalled()

    // Back online: the notice clears and the API is called again.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(makeFlavour({ id: 'f1', name: 'Original' }))
    rerender(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.queryByText(en.offline.catalogueNotSaved)).not.toBeInTheDocument()
    expect(catalogApi.getFlavour).toHaveBeenCalledTimes(1)
  })

  it('merges pending local-only editions into API response when online', async () => {
    // Online, API returns one edition, but local has a pending edition not yet synced.
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    const localFlavour: LocalFlavourDetail = makeFlavour({
      id: 'f1',
      name: 'Original',
      ownedEditionCount: 0,
      editions: [
        makeEdition({ id: 'e1', name: '330ml' }),
        {
          ...makeEdition({ id: 'e-pending', name: 'Offline Edition' }),
          pending: true,
          owned: false,
        } as LocalEditionSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(localFlavour)

    render(<FlavourPage flavourId="f1" />)

    // Both editions should be rendered, and the unowned pending edition
    // leaves the header progress unchanged.
    await waitFor(() => {
      expect(screen.getByText('330ml')).toBeInTheDocument()
      expect(screen.getByText('Offline Edition')).toBeInTheDocument()
    })
    expect(screen.getByText('You have 0 of 2 editions')).toBeInTheDocument()
  })

  it('counts a pending owned edition merged online in the header progress', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    const localFlavour: LocalFlavourDetail = makeFlavour({
      id: 'f1',
      name: 'Original',
      ownedEditionCount: 0,
      editions: [
        makeEdition({ id: 'e1', name: '330ml' }),
        {
          ...makeEdition({ id: 'e-pending', name: 'Offline Edition' }),
          pending: true,
          owned: true,
        } as LocalEditionSummary,
      ],
    })
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(localFlavour)

    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('You have 1 of 2 editions')).toBeInTheDocument()
    })
    expect(screen.queryByText('You have 0 of 2 editions')).not.toBeInTheDocument()
    expect(screen.getByText('Offline Edition')).toBeInTheDocument()
  })

  it('does not show a non-pending local edition missing from the API response', async () => {
    // Online, the API no longer returns e2 (server-deleted or merged). The
    // cached local row is NOT a pending overlay and must not reappear.
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    const localFlavour: LocalFlavourDetail = makeFlavour({
      id: 'f1',
      name: 'Original',
      ownedEditionCount: 0,
      editions: [
        makeEdition({ id: 'e1', name: '330ml' }),
        makeEdition({ id: 'e2', name: 'Ghost Edition' }),
      ],
    })
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(localFlavour)

    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('330ml')).toBeInTheDocument()
    })
    expect(screen.queryByText('Ghost Edition')).not.toBeInTheDocument()
  })

  it('shows the flavour name for a Standard edition card', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [makeEdition({ id: 'e1', name: 'Standard Edition', editionType: 'STANDARD' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    // The card shows the flavour name, not the raw edition name.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open edition Original' })).toBeInTheDocument()
    })
    expect(screen.queryByText('Standard Edition')).not.toBeInTheDocument()
  })

  // --- E11-S5 Add edition entry point -----------------------------------------

  it('shows the Add edition button online and navigates to the prefilled create URL', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f-1',
        name: 'Original',
        brandName: 'Red Bull',
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f-1" />)

    const button = await screen.findByRole('button', { name: 'Add edition to Original' })
    expect(button).toHaveTextContent(en.createEdition.addEditionButton)
    // Full-width primary button with a ≥44px tap target.
    expect(button.className).toContain('w-full')
    expect(button.className).toContain('min-h-11')

    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith(
      buildCreateNewEditionUrl({
        flavourId: 'f-1',
        brandName: 'Red Bull',
        flavourName: 'Original',
        returnTo: '/catalog/flavours/f-1',
      }),
    )
  })

  it('shows the Add edition button in the empty state and navigates with an encoded returnTo', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f-1', name: 'Zero', brandName: 'Red Bull', editions: [] }),
    )
    render(<FlavourPage flavourId="f-1" />)

    await waitFor(() => {
      expect(screen.getByText('No editions yet for this flavour.')).toBeInTheDocument()
    })
    const button = screen.getByRole('button', { name: 'Add edition to Zero' })
    fireEvent.click(button)
    // The URL is built by the shared helper; assert the exact encoded result.
    expect(router.navigate).toHaveBeenCalledWith(
      '/create?flavourId=f-1&brandName=Red+Bull&flavourName=Zero&openNew=1&returnTo=%2Fcatalog%2Fflavours%2Ff-1',
    )
  })

  it('shows the Add edition button offline with local data and navigates without API calls', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(
      makeFlavour({
        id: 'local-f1',
        name: 'Original',
        brandName: 'Red Bull',
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="local-f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    const button = screen.getByRole('button', { name: 'Add edition to Original' })
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith(
      buildCreateNewEditionUrl({
        flavourId: 'local-f1',
        brandName: 'Red Bull',
        flavourName: 'Original',
        returnTo: '/catalog/flavours/local-f1',
      }),
    )
    // Adding must never require the network.
    expect(catalogApi.getFlavour).not.toHaveBeenCalled()
  })

  it('shows the Add edition button when online with a local fallback flavour', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', brandName: 'Red Bull', editions: [] }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add edition to Original' }))
    expect(router.navigate).toHaveBeenCalledWith(
      buildCreateNewEditionUrl({
        flavourId: 'f1',
        brandName: 'Red Bull',
        flavourName: 'Original',
        returnTo: '/catalog/flavours/f1',
      }),
    )
  })
})
