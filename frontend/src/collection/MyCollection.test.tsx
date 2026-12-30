import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import MyCollection from './MyCollection'
import * as collectionApi from '../api/collection'
import type { CollectionItem } from '../api/collection'
import * as router from '../app/router'
import { en } from '../i18n/en'
import { NetworkError } from '../lib/errors'

vi.mock('../api/collection')
vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return {
    ...actual,
    navigate: vi.fn(),
  }
})
// Offline fallback modules (E2-S7): default to online with no local data.
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))
vi.mock('../offline/localCatalog', () => ({
  readLocalCollection: vi.fn(async () => []),
  isLocalCatalogueSynced: vi.fn(async () => false),
}))

import useOnlineStatus from '../lib/useOnlineStatus'
import * as localCatalog from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'

const mockItem1: CollectionItem = {
  findId: 'f1',
  editionId: 'e1',
  editionName: '330ml',
  brandId: 'b1',
  brandName: 'Red Bull',
  flavourId: 'fl1',
  flavourName: 'Original',
  photoId: 'p1',
  titlePhotoId: 'tp1',
  effectiveFoundAt: '2026-01-15T10:30:00.000Z',
  placeText: 'Berlin',
  placeCountry: 'DE',
  isDiscoverer: true,
  deleted: false,
}

const mockItem2: CollectionItem = {
  findId: 'f2',
  editionId: 'e2',
  editionName: '500ml',
  brandId: 'b2',
  brandName: 'Coca-Cola',
  flavourId: 'fl2',
  flavourName: 'Classic',
  photoId: null,
  titlePhotoId: null,
  effectiveFoundAt: '2026-02-20T14:45:00.000Z',
  placeText: null,
  placeCountry: null,
  isDiscoverer: false,
  deleted: false,
}

describe('MyCollection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset offline fallback defaults so per-test overrides don't leak.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
  })

  it('shows loading state initially', () => {
    vi.mocked(collectionApi.getMyCollection).mockReturnValue(new Promise(() => {}))
    render(<MyCollection />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading your collection…')
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(new NetworkError())
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Generic errors are mapped to the friendly i18n message, not the raw one.
    expect(screen.getByText(en.collection.errors.loadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('retry button reloads the collection', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValueOnce(new NetworkError())
    vi.mocked(collectionApi.getMyCollection).mockResolvedValueOnce([mockItem1])

    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    const retryButton = screen.getByRole('button', { name: 'Retry' })
    fireEvent.click(retryButton)

    // After retry, the collection loads and the card is rendered.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(2)
  })

  it('shows empty state with scan button when collection is empty', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByText('Scan your first can to start your collection')).toBeInTheDocument()
    })

    const scanButton = screen.getByRole('button', { name: 'Scan a can' })
    fireEvent.click(scanButton)

    expect(router.navigate).toHaveBeenCalledWith('/scan')
  })

  it('renders cards with preview images, names, date, place and discoverer badge', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('img', { hidden: true })).toBeInTheDocument()
    })

    // Check preview image uses titlePhotoId with preview=true
    const img = screen.getByAltText('330ml')
    expect(img).toHaveAttribute('src', '/api/photos/tp1/preview')

    // Check brand/flavour names
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()

    // Check edition name
    expect(screen.getByText('330ml')).toBeInTheDocument()

    // Check found date (DD.MM.YYYY)
    expect(screen.getByText('15.01.2026')).toBeInTheDocument()

    // Check place: text and country combined, country parenthesized once
    const card = screen.getByRole('button', { name: 'Open 330ml' })
    expect(card.textContent).toContain('Berlin (Germany)')

    // Check discoverer badge
    expect(screen.getByText('Discoverer')).toBeInTheDocument()
  })

  it('shows country alone exactly once when placeText is null', async () => {
    const countryOnlyItem: CollectionItem = {
      ...mockItem1,
      placeText: null,
      placeCountry: 'DE',
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([countryOnlyItem])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })

    const card = screen.getByRole('button', { name: 'Open 330ml' })
    // Country rendered exactly once, no parentheses, no duplication.
    expect(card.textContent).toContain('Germany')
    expect(card.textContent?.match(/Germany/g)).toHaveLength(1)
    expect(card.textContent).not.toContain('()')
  })

  it('shows place text alone when placeCountry is null', async () => {
    const textOnlyItem: CollectionItem = {
      ...mockItem1,
      placeText: 'Berlin',
      placeCountry: null,
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([textOnlyItem])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })

    const card = screen.getByRole('button', { name: 'Open 330ml' })
    // Text rendered alone, no country, no parentheses.
    expect(card.textContent).toContain('Berlin')
    expect(card.textContent).not.toContain('Germany')
    expect(card.textContent).not.toContain('(')
  })

  it('prefers titlePhotoId over photoId for preview', async () => {
    const itemWithBothPhotos: CollectionItem = {
      ...mockItem1,
      photoId: 'p-regular',
      titlePhotoId: 'p-title',
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([itemWithBothPhotos])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('img', { hidden: true })).toBeInTheDocument()
    })

    const img = screen.getByAltText('330ml')
    expect(img).toHaveAttribute('src', '/api/photos/p-title/preview')
  })

  it('falls back to photoId when titlePhotoId is null', async () => {
    const itemWithOnlyPhoto: CollectionItem = {
      ...mockItem1,
      photoId: 'p-only',
      titlePhotoId: null,
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([itemWithOnlyPhoto])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('img', { hidden: true })).toBeInTheDocument()
    })

    const img = screen.getByAltText('330ml')
    expect(img).toHaveAttribute('src', '/api/photos/p-only/preview')
  })

  it('shows placeholder when no photo exists', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem2])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    })

    // Should not have an img element for this item
    expect(screen.queryByAltText('500ml')).not.toBeInTheDocument()
  })

  it('shows placeholder when image fails to load', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('img', { hidden: true })).toBeInTheDocument()
    })

    const img = screen.getByAltText('330ml')
    fireEvent.error(img)

    // After error, should show placeholder instead of image
    await waitFor(() => {
      expect(screen.queryByAltText('330ml')).not.toBeInTheDocument()
    })
  })

  it('hides place line when both placeText and placeCountry are null', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem2])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    })

    // No place text should be visible
    const card = screen.getByRole('button', { name: /Open 500ml/ })
    expect(card.textContent).not.toMatch(/Berlin|Germany/)
  })

  it('tap navigates to encoded edition page', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })

    const card = screen.getByRole('button', { name: 'Open 330ml' })
    fireEvent.click(card)

    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('encodes special characters in edition id', async () => {
    const itemWithSpecialId: CollectionItem = {
      ...mockItem1,
      editionId: 'e/with spaces&specials',
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([itemWithSpecialId])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })

    const card = screen.getByRole('button', { name: 'Open 330ml' })
    fireEvent.click(card)

    expect(router.navigate).toHaveBeenCalledWith('/editions/e%2Fwith%20spaces%26specials')
  })

  it('deleted item is non-tappable and shows edition removed message', async () => {
    const deletedItem: CollectionItem = {
      ...mockItem1,
      deleted: true,
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([deletedItem])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByText('Edition removed')).toBeInTheDocument()
    })

    // Should not be a button (non-tappable)
    expect(screen.queryByRole('button', { name: 'Open 330ml' })).not.toBeInTheDocument()

    // Clicking anywhere should not navigate
    const card = screen.getByText('Edition removed').closest('div')
    if (card) {
      fireEvent.click(card)
    }
    expect(router.navigate).not.toHaveBeenCalledWith(expect.stringContaining('/editions/'))
  })

  it('shows load more button when more than 20 items', async () => {
    const manyItems: CollectionItem[] = Array.from({ length: 25 }, (_, i) => ({
      ...mockItem1,
      findId: `f${i}`,
      editionId: `e${i}`,
      editionName: `Edition ${i}`,
    }))

    vi.mocked(collectionApi.getMyCollection).mockResolvedValue(manyItems)
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
    })

    // Should show only 20 cards initially
    const buttons = screen.getAllByRole('button')
    // Filter out the Load more button and any other buttons (like theme toggle)
    const cardButtons = buttons.filter((btn) => btn.getAttribute('aria-label')?.startsWith('Open '))
    expect(cardButtons).toHaveLength(20)

    // Click load more
    const loadMoreButton = screen.getByRole('button', { name: 'Load more' })
    fireEvent.click(loadMoreButton)

    // Should now show all 25 cards and Load more button disappears
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
    })

    const updatedButtons = screen.getAllByRole('button')
    const updatedCardButtons = updatedButtons.filter((btn) =>
      btn.getAttribute('aria-label')?.startsWith('Open '),
    )
    expect(updatedCardButtons).toHaveLength(25)
  })

  it('calls getMyCollection on mount', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([])
    render(<MyCollection />)

    await waitFor(() => {
      expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(1)
    })
  })

  // --- E2-S7 offline fallback -------------------------------------------------

  it('renders local collection when the API fails while online', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([mockItem1])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error state for a server error even when local data exists', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    // Local data would be available but must not be used for HTTP/API errors.
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([mockItem1])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // ApiError messages are preserved by errorMessageFor.
    expect(screen.getByText('Server exploded')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open 330ml' })).not.toBeInTheDocument()
    expect(localCatalog.readLocalCollection).not.toHaveBeenCalled()
  })

  it('shows the empty state when a network error falls back to a synced empty local collection', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByText('Scan your first can to start your collection')).toBeInTheDocument()
    })
    // A synced empty collection is a real empty state, not an error.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders local collection when offline without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([mockItem1])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).not.toHaveBeenCalled()
  })

  it('shows the offline notice when offline, unsynced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.collectionNotSaved)
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows the existing empty state when offline, synced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByText('Scan your first can to start your collection')).toBeInTheDocument()
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows the pending badge on items waiting to sync', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([{ ...mockItem1, pending: true }])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    // Pending badge is visible on the card.
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
    // Card still navigates to the edition page.
    fireEvent.click(screen.getByRole('button', { name: 'Open 330ml' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('displays a STANDARD item with its flavour name everywhere', async () => {
    const standardItem: CollectionItem = {
      ...mockItem1,
      editionName: 'Standard',
      editionType: 'STANDARD',
      flavourName: 'Original',
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([standardItem])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open Original' })).toBeInTheDocument()
    })

    // Visible edition name is the flavour name, not the raw 'Standard'.
    expect(screen.getByText('Original')).toBeInTheDocument()
    // The card's accessible name uses the display name.
    const card = screen.getByRole('button', { name: 'Open Original' })
    expect(card).toHaveAccessibleName('Open Original')
    // Photo alt uses the display name.
    expect(screen.getByAltText('Original')).toBeInTheDocument()
    // Brand/flavour subtitle unchanged.
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
  })

  it('displays a SPECIAL item with its own name', async () => {
    const specialItem: CollectionItem = {
      ...mockItem1,
      editionName: 'Summer Edition',
      editionType: 'SPECIAL',
      flavourName: 'Original',
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([specialItem])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open Summer Edition' })).toBeInTheDocument()
    })

    // The SPECIAL edition keeps its own name everywhere.
    expect(screen.getByText('Summer Edition')).toBeInTheDocument()
    expect(screen.getByAltText('Summer Edition')).toBeInTheDocument()
    const card = screen.getByRole('button', { name: 'Open Summer Edition' })
    expect(card).toHaveAccessibleName('Open Summer Edition')
  })

  it('falls back to the own name when editionType is missing (legacy data)', async () => {
    const legacyItem: CollectionItem = {
      ...mockItem1,
      editionName: '330ml',
      flavourName: 'Original',
      // No editionType field at all.
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([legacyItem])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })

    // Missing editionType is treated as SPECIAL: own name is shown, not the flavour.
    expect(screen.getByText('330ml')).toBeInTheDocument()
    expect(screen.getByAltText('330ml')).toBeInTheDocument()
  })

  it('displays a deleted STANDARD item with its flavour name', async () => {
    const deletedStandardItem: CollectionItem = {
      ...mockItem1,
      editionName: 'Standard',
      editionType: 'STANDARD',
      flavourName: 'Original',
      deleted: true,
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([deletedStandardItem])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByText('Edition removed')).toBeInTheDocument()
    })

    // The deleted card shows the display name too.
    expect(screen.getByText('Original')).toBeInTheDocument()
  })

  it('refreshes silently on CATALOGUE_UPDATED_EVENT', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem2])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 500ml' })).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(1)

    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1, mockItem2])
    act(() => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(2)
  })

  it('refreshes silently on OUTBOX_CHANGED_EVENT', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem2])
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 500ml' })).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(1)

    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1, mockItem2])
    act(() => {
      window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(2)
  })

  it('clears the offline notice and refetches when coming back online', async () => {
    // Start offline with nothing saved locally: calm status notice.
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    const { rerender } = render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.collectionNotSaved)
    })
    expect(collectionApi.getMyCollection).not.toHaveBeenCalled()

    // Back online: the notice clears and the API is called again.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    rerender(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(screen.queryByText(en.offline.collectionNotSaved)).not.toBeInTheDocument()
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(1)
  })

  it('merges pending local-only collection items into API response when online', async () => {
    // Online, API returns empty collection, but local has a pending item not yet synced.
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([])
    const localItems = [{ ...mockItem1, pending: true }]
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue(localItems)

    render(<MyCollection />)

    // The pending item should be rendered with the badge.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
  })

  it('prefers API data over local when same edition exists in both', async () => {
    // Online, API returns one item, and local has the same edition (not pending).
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    const localItems = [{ ...mockItem2 }, { ...mockItem1, pending: false }]
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue(localItems)

    render(<MyCollection />)

    // Only the API item should be rendered (no duplicate from local).
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Open 500ml' })).not.toBeInTheDocument()
  })
})
