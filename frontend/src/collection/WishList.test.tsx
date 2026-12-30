import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import WishList from './WishList'
import * as wishlistApi from '../api/wishlist'
import type { WishlistItem } from '../api/wishlist'
import * as router from '../app/router'
import { en } from '../i18n/en'
import { NetworkError } from '../lib/errors'

vi.mock('../api/wishlist')
vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return {
    ...actual,
    navigate: vi.fn(),
  }
})
// Offline fallback modules (E5-S3): default to online with no local data.
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))
vi.mock('../offline/localCatalog', () => ({
  readLocalWishlist: vi.fn(async () => []),
  applyPendingWishlistOverlay: vi.fn(async (items: WishlistItem[]) => items),
  isLocalCatalogueSynced: vi.fn(async () => false),
}))

import useOnlineStatus from '../lib/useOnlineStatus'
import * as localCatalog from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'

const mockItem1: WishlistItem = {
  editionId: 'e1',
  editionName: '330ml',
  brandId: 'b1',
  brandName: 'Red Bull',
  flavourId: 'f1',
  flavourName: 'Original',
  titlePhotoId: 'tp1',
  discovererId: 'u2',
  discovererName: 'Alice',
  ownerCount: 2,
  owners: [
    { userId: 'u1', displayName: 'Bob', isDiscoverer: false },
    { userId: 'u2', displayName: 'Alice', isDiscoverer: true },
  ],
  places: [
    {
      userId: 'u2',
      displayName: 'Alice',
      placeText: 'Berlin',
      placeCountry: 'DE',
      foundAt: '2026-01-15T10:30:00.000Z',
    },
  ],
  createdAt: '2026-01-10T08:00:00.000Z',
}

const mockItem2: WishlistItem = {
  editionId: 'e2',
  editionName: '500ml',
  brandId: 'b2',
  brandName: 'Coca-Cola',
  flavourId: 'f2',
  flavourName: 'Classic',
  titlePhotoId: null,
  discovererId: null,
  discovererName: null,
  ownerCount: 0,
  owners: [],
  places: [],
  createdAt: '2026-02-20T14:45:00.000Z',
}

describe('WishList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset offline fallback defaults so per-test overrides don't leak.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([])
    vi.mocked(localCatalog.applyPendingWishlistOverlay).mockImplementation(async (items) => items)
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
  })

  it('shows loading state initially', () => {
    vi.mocked(wishlistApi.getWishlist).mockReturnValue(new Promise(() => {}))
    render(<WishList />)
    expect(screen.getByRole('status')).toHaveTextContent(en.wishlist.loading)
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(wishlistApi.getWishlist).mockRejectedValue(new NetworkError())
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Generic errors are mapped to the friendly i18n message, not the raw one.
    expect(screen.getByText(en.wishlist.errors.loadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('retry button reloads the wish list', async () => {
    vi.mocked(wishlistApi.getWishlist).mockRejectedValueOnce(new NetworkError())
    vi.mocked(wishlistApi.getWishlist).mockResolvedValueOnce([mockItem1])

    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    const retryButton = screen.getByRole('button', { name: 'Retry' })
    fireEvent.click(retryButton)

    // After retry, the wish list loads and the row is rendered.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(wishlistApi.getWishlist).toHaveBeenCalledTimes(2)
  })

  it('renders local wish list when the API fails while online', async () => {
    vi.mocked(wishlistApi.getWishlist).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error state for a server error even when local data exists', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(wishlistApi.getWishlist).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    // Local data would be available but must not be used for HTTP/API errors.
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // ApiError messages are preserved by errorMessageFor.
    expect(screen.getByText('Server exploded')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Open 330ml/ })).not.toBeInTheDocument()
    expect(localCatalog.readLocalWishlist).not.toHaveBeenCalled()
  })

  it('shows the empty state when a network error falls back to a synced empty local list', async () => {
    vi.mocked(wishlistApi.getWishlist).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByText(en.wishlist.empty)).toBeInTheDocument()
    })
    // A synced empty list is a real empty state, not an error.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders local wish list when offline without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    expect(wishlistApi.getWishlist).not.toHaveBeenCalled()
    // Inline offline notice is visible above the list.
    expect(screen.getByText(en.wishlist.offline)).toBeInTheDocument()
  })

  it('shows the offline notice when offline, unsynced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.wishlistNotSaved)
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows the existing empty state when offline, synced and empty', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(true)
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByText(en.wishlist.empty)).toBeInTheDocument()
    })
    expect(screen.getByText(en.wishlist.emptyHint)).toBeInTheDocument()
    // The inline offline indicator is shown above the empty state too.
    expect(screen.getByRole('status')).toHaveTextContent(en.wishlist.offline)
    expect(screen.queryByText(en.offline.wishlistNotSaved)).not.toBeInTheDocument()
  })

  it('shows the empty state with hint when online and empty', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByText(en.wishlist.empty)).toBeInTheDocument()
    })
    expect(screen.getByText(en.wishlist.emptyHint)).toBeInTheDocument()
    // Online: no offline indicator.
    expect(screen.queryByText(en.wishlist.offline)).not.toBeInTheDocument()
  })

  it('applies the pending overlay to the API response when online', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1])
    const overlaid = [{ ...mockItem1, pending: true }]
    vi.mocked(localCatalog.applyPendingWishlistOverlay).mockResolvedValue(overlaid)

    render(<WishList />)

    await waitFor(() => {
      expect(localCatalog.applyPendingWishlistOverlay).toHaveBeenCalledWith([mockItem1])
    })
    // The overlaid item is rendered with the pending badge.
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
  })

  it('renders rows with preview images, names, discoverer and places', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })

    // Check preview image uses titlePhotoId with preview=true. The alt text is
    // empty and the image is aria-hidden: the button's accessible name already
    // carries the edition via the sr-only prefix plus visible content.
    const img = screen.getByAltText('')
    expect(img).toHaveAttribute('src', '/api/photos/tp1/preview')
    expect(img).toHaveAttribute('alt', '')
    expect(img).toHaveAttribute('aria-hidden', 'true')

    // Brand/flavour line and edition name.
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(screen.getByText('330ml')).toBeInTheDocument()

    // Discoverer attribution.
    expect(
      screen.getByText(en.wishlist.discovererLabel.replace('{name}', 'Alice')),
    ).toBeInTheDocument()

    // Places section: heading, who found it, place text and country name.
    expect(screen.getByText(en.wishlist.placesHeading)).toBeInTheDocument()
    const row = screen.getByRole('button', { name: /Open 330ml/ })
    expect(row.textContent).toContain('Alice')
    expect(row.textContent).toContain('Berlin')
    expect(row.textContent).toContain('(Germany)')
  })

  it('shows the placeholder when no photo exists', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem2])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    })

    // Should not have an img element for this item.
    expect(screen.queryByAltText('')).not.toBeInTheDocument()
  })

  it('shows the placeholder when the image fails to load', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByAltText('')).toBeInTheDocument()
    })

    const img = screen.getByAltText('')
    fireEvent.error(img)

    // After error, should show placeholder instead of image.
    await waitFor(() => {
      expect(screen.queryByAltText('')).not.toBeInTheDocument()
    })
  })

  it('shows the not-discovered-yet line when nobody owns the edition', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem2])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 500ml/ })).toBeInTheDocument()
    })
    expect(screen.getByText(en.wishlist.notDiscoveredYet)).toBeInTheDocument()
  })

  it('displays a STANDARD item with its flavour name', async () => {
    const standardItem: WishlistItem = {
      ...mockItem1,
      editionName: 'Standard',
      editionType: 'STANDARD',
      flavourName: 'Original',
    }
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([standardItem])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open Original/ })).toBeInTheDocument()
    })

    // Visible edition name is the flavour name, not the raw 'Standard'.
    expect(screen.getByText('Original')).toBeInTheDocument()
    const row = screen.getByRole('button', { name: /Open Original/ })
    // The accessible name starts with the open-edition prefix and includes the
    // visible content (sr-only prefix pattern), not just the prefix alone.
    expect(row).toHaveAccessibleName(/^Open Original/)
  })

  it('shows a place with only a display name when text and country are missing', async () => {
    const itemWithBarePlace: WishlistItem = {
      ...mockItem1,
      places: [
        {
          userId: 'u2',
          displayName: 'Alice',
          placeText: null,
          placeCountry: null,
          foundAt: '2026-01-15T10:30:00.000Z',
        },
      ],
    }
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([itemWithBarePlace])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })

    expect(screen.getByText(en.wishlist.placesHeading)).toBeInTheDocument()
    const row = screen.getByRole('button', { name: /Open 330ml/ })
    expect(row.textContent).toContain('Alice')
    // No place text or country fragments rendered.
    expect(row.textContent).not.toContain('Berlin')
    expect(row.textContent).not.toContain('Germany')
    expect(row.textContent).not.toContain('(')
  })

  it('shows the pending badge on items waiting to sync', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([{ ...mockItem1, pending: true }])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    // Pending badge is visible on the row.
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
    // Row still navigates to the edition page.
    fireEvent.click(screen.getByRole('button', { name: /Open 330ml/ }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('tap navigates to encoded edition page', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })

    const row = screen.getByRole('button', { name: /Open 330ml/ })
    fireEvent.click(row)

    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('encodes special characters in edition id', async () => {
    const itemWithSpecialId: WishlistItem = {
      ...mockItem1,
      editionId: 'e/with spaces&specials',
    }
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([itemWithSpecialId])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })

    const row = screen.getByRole('button', { name: /Open 330ml/ })
    fireEvent.click(row)

    expect(router.navigate).toHaveBeenCalledWith('/editions/e%2Fwith%20spaces%26specials')
  })

  it('calls getWishlist on mount', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([])
    render(<WishList />)

    await waitFor(() => {
      expect(wishlistApi.getWishlist).toHaveBeenCalledTimes(1)
    })
  })

  it('refreshes silently on CATALOGUE_UPDATED_EVENT', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem2])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 500ml/ })).toBeInTheDocument()
    })
    expect(wishlistApi.getWishlist).toHaveBeenCalledTimes(1)

    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1, mockItem2])
    act(() => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    expect(wishlistApi.getWishlist).toHaveBeenCalledTimes(2)
  })

  it('refreshes silently on OUTBOX_CHANGED_EVENT', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem2])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 500ml/ })).toBeInTheDocument()
    })
    expect(wishlistApi.getWishlist).toHaveBeenCalledTimes(1)

    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1, mockItem2])
    act(() => {
      window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    expect(wishlistApi.getWishlist).toHaveBeenCalledTimes(2)
  })

  it('clears the offline notice and refetches when coming back online', async () => {
    // Start offline with nothing saved locally: calm status notice.
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([])
    vi.mocked(localCatalog.isLocalCatalogueSynced).mockResolvedValue(false)
    const { rerender } = render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(en.offline.wishlistNotSaved)
    })
    expect(wishlistApi.getWishlist).not.toHaveBeenCalled()

    // Back online: the notice clears and the API is called again.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1])
    rerender(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    expect(screen.queryByText(en.offline.wishlistNotSaved)).not.toBeInTheDocument()
    expect(wishlistApi.getWishlist).toHaveBeenCalledTimes(1)
  })

  it('does not update state after unmount while the request is pending', async () => {
    let resolveFetch: (items: WishlistItem[]) => void = () => {}
    vi.mocked(wishlistApi.getWishlist).mockReturnValue(
      new Promise<WishlistItem[]>((resolve) => {
        resolveFetch = resolve
      }),
    )

    const { unmount } = render(<WishList />)
    // Loading state is visible while the request is pending.
    expect(screen.getByRole('status')).toHaveTextContent(en.wishlist.loading)

    unmount()

    // Resolve after unmount: the cancelled guard must swallow it without a
    // React state update (no act() warning / no crash).
    await act(async () => {
      resolveFetch([mockItem1])
    })
    // The component is unmounted; nothing was rendered into it.
    expect(screen.queryByRole('button', { name: /Open 330ml/ })).not.toBeInTheDocument()
  })

  it('row accessible name contains the open-edition prefix plus visible content', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    const row = screen.getByRole('button', { name: /Open 330ml/ })
    // The sr-only prefix is part of the accessible name, followed by the
    // visible content (SearchScreen result-row pattern).
    expect(row).toHaveAccessibleName(/^Open 330ml.*Red Bull · Original.*Discovered by Alice/)
    // Discoverer, owners and places participate in the accessible name.
    expect(row).toHaveAccessibleName(/Discovered by Alice/)
    expect(row).toHaveAccessibleName(/Owned by Bob, Alice/)
    expect(row).toHaveAccessibleName(/Berlin/)
    expect(row).toHaveAccessibleName(/\(Germany\)/)
  })

  it('renders the owners line when the item has owners', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem1])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    // Owners line lists all owner display names.
    expect(
      screen.getByText(en.wishlist.ownersLabel.replace('{names}', 'Bob, Alice')),
    ).toBeInTheDocument()
    // Discoverer line is still shown alongside it.
    expect(
      screen.getByText(en.wishlist.discovererLabel.replace('{name}', 'Alice')),
    ).toBeInTheDocument()
  })

  it('does not render the owners line when there are no owners', async () => {
    vi.mocked(wishlistApi.getWishlist).mockResolvedValue([mockItem2])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 500ml/ })).toBeInTheDocument()
    })
    expect(screen.queryByText(/Owned by/)).not.toBeInTheDocument()
  })

  it('offline rows do not require the owners line', async () => {
    // Offline local items carry no owners; discoverer and places still show.
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalWishlist).mockResolvedValue([{ ...mockItem1, owners: [] }])
    render(<WishList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open 330ml/ })).toBeInTheDocument()
    })
    expect(screen.queryByText(/Owned by/)).not.toBeInTheDocument()
    expect(
      screen.getByText(en.wishlist.discovererLabel.replace('{name}', 'Alice')),
    ).toBeInTheDocument()
    expect(screen.getByText('Berlin')).toBeInTheDocument()
  })
})
