import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import MyCollection from './MyCollection'
import * as collectionApi from '../api/collection'
import type { CollectionItem } from '../api/collection'
import * as router from '../app/router'
import { en } from '../i18n/en'

vi.mock('../api/collection')
vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return {
    ...actual,
    navigate: vi.fn(),
  }
})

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
  })

  it('shows loading state initially', () => {
    vi.mocked(collectionApi.getMyCollection).mockReturnValue(new Promise(() => {}))
    render(<MyCollection />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading your collection…')
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(new Error('Network down'))
    render(<MyCollection />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Generic errors are mapped to the friendly i18n message, not the raw one.
    expect(screen.getByText(en.collection.errors.loadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('retry button reloads the collection', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValueOnce(new Error('Network down'))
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
})
