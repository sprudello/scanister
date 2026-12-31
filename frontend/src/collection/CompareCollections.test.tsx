import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import CompareCollections from './CompareCollections'
import * as collectionApi from '../api/collection'
import type { CollectionItem } from '../api/collection'
import { en } from '../i18n/en'
import { ApiError } from '../api/client'

vi.mock('../api/collection')

const sharedItem: CollectionItem = {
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

const onlyMeItem: CollectionItem = {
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

const onlyThemItem: CollectionItem = {
  findId: 'f3',
  editionId: 'e3',
  editionName: '330ml',
  brandId: 'b3',
  brandName: 'Pepsi',
  flavourId: 'fl3',
  flavourName: 'Max',
  photoId: null,
  titlePhotoId: null,
  effectiveFoundAt: '2026-03-10T09:00:00.000Z',
  placeText: null,
  placeCountry: null,
  isDiscoverer: false,
  deleted: false,
}

function cardButtons() {
  return screen
    .getAllByRole('button')
    .filter((btn) => btn.getAttribute('aria-label')?.startsWith('Open '))
}

function makeItem(prefix: string, i: number): CollectionItem {
  return {
    ...sharedItem,
    findId: `${prefix}-f${i}`,
    editionId: `${prefix}-e${i}`,
    editionName: `Edition ${prefix} ${i}`,
  }
}

describe('CompareCollections', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(collectionApi.getMyCollection).mockReturnValue(new Promise(() => {}))
    render(<CompareCollections theirs={[sharedItem]} onBack={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent(en.memberCollection.loading)
  })

  it('shows error state with fallback message and retry refetches', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValueOnce(new Error('boom'))
    vi.mocked(collectionApi.getMyCollection).mockResolvedValueOnce([sharedItem])

    render(<CompareCollections theirs={[sharedItem]} onBack={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.memberCollection.errors.myLoadFailed)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByText('1 both · 0 only me · 0 only them')).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(2)
  })

  it('shows the ApiError message when the fetch fails with one', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    render(<CompareCollections theirs={[sharedItem]} onBack={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Server exploded')).toBeInTheDocument()
    expect(screen.queryByText(en.memberCollection.errors.myLoadFailed)).not.toBeInTheDocument()
  })

  it('shows summary counts and the Both tab by default', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([sharedItem, onlyMeItem])
    render(<CompareCollections theirs={[sharedItem, onlyThemItem]} onBack={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('1 both · 1 only me · 1 only them')).toBeInTheDocument()
    })
    expect(screen.getByText(en.memberCollection.compareTitle)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Both (1)' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Only me (1)' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByRole('button', { name: 'Only them (1)' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    // Default tab lists only the shared edition.
    expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open 500ml' })).not.toBeInTheDocument()
    expect(screen.queryByText('Pepsi · Max')).not.toBeInTheDocument()
  })

  it('switches to Only me and Only them lists', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([sharedItem, onlyMeItem])
    render(<CompareCollections theirs={[sharedItem, onlyThemItem]} onBack={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Only me (1)' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Only me (1)' }))
    expect(screen.getByRole('button', { name: 'Only me (1)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Open 500ml' })).toBeInTheDocument()
    expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    expect(screen.queryByText('Red Bull · Original')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Only them (1)' }))
    expect(screen.getByRole('button', { name: 'Only them (1)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('Pepsi · Max')).toBeInTheDocument()
    expect(screen.queryByText('Coca-Cola · Classic')).not.toBeInTheDocument()
  })

  it('shows empty messages for empty categories', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([sharedItem])
    render(<CompareCollections theirs={[sharedItem]} onBack={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('1 both · 0 only me · 0 only them')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Only me (0)' }))
    expect(screen.getByText(en.memberCollection.onlyMeEmpty)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Only them (0)' }))
    expect(screen.getByText(en.memberCollection.onlyThemEmpty)).toBeInTheDocument()
  })

  it('shows the no-overlap empty message on the Both tab', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([onlyMeItem])
    render(<CompareCollections theirs={[onlyThemItem]} onBack={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('0 both · 1 only me · 1 only them')).toBeInTheDocument()
    })
    expect(screen.getByText(en.memberCollection.bothEmpty)).toBeInTheDocument()
    expect(screen.queryByText('Coca-Cola · Classic')).not.toBeInTheDocument()
    expect(screen.queryByText('Pepsi · Max')).not.toBeInTheDocument()
  })

  it('shows the heading and back button while loading and calls onBack', () => {
    const onBack = vi.fn()
    vi.mocked(collectionApi.getMyCollection).mockReturnValue(new Promise(() => {}))
    render(<CompareCollections theirs={[sharedItem]} onBack={onBack} />)

    expect(screen.getByRole('status')).toHaveTextContent(en.memberCollection.loading)
    expect(screen.getByText(en.memberCollection.compareTitle)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.memberCollection.compareBack }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('shows the heading and back button while showing an error and calls onBack', async () => {
    const onBack = vi.fn()
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(new Error('boom'))
    render(<CompareCollections theirs={[sharedItem]} onBack={onBack} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.memberCollection.compareTitle)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.memberCollection.compareBack }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('paginates tabs with load more and resets visible count when switching tabs', async () => {
    const sharedMine = Array.from({ length: 21 }, (_, i) => makeItem('shared', i))
    const sharedTheirs = Array.from({ length: 21 }, (_, i) => makeItem('theirs', i)).map(
      (item, i) => ({ ...item, editionId: `shared-e${i}` }),
    )
    const onlyMe = Array.from({ length: 21 }, (_, i) => makeItem('onlyme', i))
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([...sharedMine, ...onlyMe])
    render(<CompareCollections theirs={sharedTheirs} onBack={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('21 both · 21 only me · 0 only them')).toBeInTheDocument()
    })
    expect(cardButtons()).toHaveLength(20)
    expect(screen.getByRole('button', { name: en.collection.loadMore })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.collection.loadMore }))
    await waitFor(() => {
      expect(cardButtons()).toHaveLength(21)
    })
    expect(screen.queryByRole('button', { name: en.collection.loadMore })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Only me (21)' }))
    await waitFor(() => {
      expect(cardButtons()).toHaveLength(20)
    })
    expect(screen.getByRole('button', { name: en.collection.loadMore })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.collection.loadMore }))
    await waitFor(() => {
      expect(cardButtons()).toHaveLength(21)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Both (21)' }))
    await waitFor(() => {
      expect(cardButtons()).toHaveLength(20)
    })
    expect(screen.getByRole('button', { name: en.collection.loadMore })).toBeInTheDocument()
  })

  it('calls onBack when the back button is tapped', async () => {
    const onBack = vi.fn()
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([sharedItem])
    render(<CompareCollections theirs={[sharedItem]} onBack={onBack} />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: en.memberCollection.compareBack }),
      ).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.memberCollection.compareBack }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
