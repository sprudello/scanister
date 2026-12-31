import { render, screen, fireEvent } from '@testing-library/react'
import CollectionItemCard from './CollectionItemCard'
import type { CollectionItem } from '../api/collection'
import * as router from '../app/router'
import { en } from '../i18n/en'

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

describe('CollectionItemCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders display name, brand · flavour, formatted date, place/country and discoverer badge', () => {
    render(<CollectionItemCard item={mockItem1} />)

    const img = screen.getByAltText('330ml')
    expect(img).toHaveAttribute('src', '/api/photos/tp1/preview')

    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(screen.getByText('330ml')).toBeInTheDocument()
    expect(screen.getByText('15.01.2026')).toBeInTheDocument()

    const card = screen.getByRole('button', { name: 'Open 330ml' })
    expect(card).toHaveAttribute('data-testid', 'collection-item-e1')
    expect(card.textContent).toContain('Berlin (Germany)')

    expect(screen.getByText(en.collection.discoverer)).toBeInTheDocument()
  })

  it('displays a STANDARD edition with its flavour name', () => {
    const standardItem: CollectionItem = {
      ...mockItem1,
      editionName: 'Standard',
      editionType: 'STANDARD',
      flavourName: 'Original',
    }
    render(<CollectionItemCard item={standardItem} />)

    expect(screen.getByRole('button', { name: 'Open Original' })).toBeInTheDocument()
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.getByAltText('Original')).toBeInTheDocument()
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
  })

  it('shows country alone exactly once when placeText is null', () => {
    render(<CollectionItemCard item={{ ...mockItem1, placeText: null, placeCountry: 'DE' }} />)

    const card = screen.getByRole('button', { name: 'Open 330ml' })
    expect(card.textContent).toContain('Germany')
    expect(card.textContent?.match(/Germany/g)).toHaveLength(1)
    expect(card.textContent).not.toContain('()')
  })

  it('shows place text alone when placeCountry is null', () => {
    render(<CollectionItemCard item={{ ...mockItem1, placeText: 'Berlin', placeCountry: null }} />)

    const card = screen.getByRole('button', { name: 'Open 330ml' })
    expect(card.textContent).toContain('Berlin')
    expect(card.textContent).not.toContain('Germany')
    expect(card.textContent).not.toContain('(')
  })

  it('hides the place line when both placeText and placeCountry are null', () => {
    render(<CollectionItemCard item={mockItem2} />)

    const card = screen.getByRole('button', { name: 'Open 500ml' })
    expect(card.textContent).not.toMatch(/Berlin|Germany/)
  })

  it('prefers titlePhotoId over photoId for the preview', () => {
    render(
      <CollectionItemCard item={{ ...mockItem1, photoId: 'p-regular', titlePhotoId: 'p-title' }} />,
    )

    expect(screen.getByAltText('330ml')).toHaveAttribute('src', '/api/photos/p-title/preview')
  })

  it('falls back to photoId when titlePhotoId is null', () => {
    render(<CollectionItemCard item={{ ...mockItem1, photoId: 'p-only', titlePhotoId: null }} />)

    expect(screen.getByAltText('330ml')).toHaveAttribute('src', '/api/photos/p-only/preview')
  })

  it('shows placeholder when no photo exists', () => {
    render(<CollectionItemCard item={mockItem2} />)

    expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    expect(screen.queryByAltText('500ml')).not.toBeInTheDocument()
  })

  it('shows placeholder when the image fails to load', () => {
    render(<CollectionItemCard item={mockItem1} />)

    const img = screen.getByAltText('330ml')
    fireEvent.error(img)

    expect(screen.queryByAltText('330ml')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
  })

  it('click navigates to the encoded edition page', () => {
    render(<CollectionItemCard item={mockItem1} />)

    fireEvent.click(screen.getByRole('button', { name: 'Open 330ml' }))

    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('encodes special characters in the edition id', () => {
    render(<CollectionItemCard item={{ ...mockItem1, editionId: 'e/with spaces&specials' }} />)

    fireEvent.click(screen.getByRole('button', { name: 'Open 330ml' }))

    expect(router.navigate).toHaveBeenCalledWith('/editions/e%2Fwith%20spaces%26specials')
  })

  it('deleted item is not a button and shows the edition removed message', () => {
    render(<CollectionItemCard item={{ ...mockItem1, deleted: true }} />)

    expect(screen.getByText(en.collection.editionRemoved)).toBeInTheDocument()
    expect(screen.getByText('330ml')).toBeInTheDocument()
    expect(screen.getByTestId('collection-item-e1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open 330ml' })).not.toBeInTheDocument()
    expect(screen.queryByAltText('330ml')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('collection-item-e1'))
    expect(router.navigate).not.toHaveBeenCalled()
  })

  it('displays a deleted STANDARD item with its flavour name', () => {
    render(
      <CollectionItemCard
        item={{
          ...mockItem1,
          editionName: 'Standard',
          editionType: 'STANDARD',
          flavourName: 'Original',
          deleted: true,
        }}
      />,
    )

    expect(screen.getByText(en.collection.editionRemoved)).toBeInTheDocument()
    expect(screen.getByText('Original')).toBeInTheDocument()
  })

  it('shows the pending badge when pending is true', () => {
    render(<CollectionItemCard item={{ ...mockItem1, pending: true }} />)

    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open 330ml' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('does not show the pending badge when pending is false or absent', () => {
    const { rerender } = render(<CollectionItemCard item={mockItem1} />)
    expect(screen.queryByText(en.pending.itemWaiting)).not.toBeInTheDocument()

    rerender(<CollectionItemCard item={{ ...mockItem1, pending: false }} />)
    expect(screen.queryByText(en.pending.itemWaiting)).not.toBeInTheDocument()
  })
})
