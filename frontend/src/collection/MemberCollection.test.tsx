import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import MemberCollection from './MemberCollection'
import * as collectionApi from '../api/collection'
import type { CollectionItem, MemberCollection as MemberCollectionData } from '../api/collection'
import * as router from '../app/router'
import { en } from '../i18n/en'
import { ApiError } from '../api/client'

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

function envelope(
  items: CollectionItem[],
  overrides?: Partial<MemberCollectionData['user']>,
): MemberCollectionData {
  return {
    user: { id: 'u-other', displayName: 'Alice', formerMember: false, ...overrides },
    items,
  }
}

function cardButtons() {
  return screen
    .getAllByRole('button')
    .filter((btn) => btn.getAttribute('aria-label')?.startsWith('Open '))
}

describe('MemberCollection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(collectionApi.getUserCollection).mockReturnValue(new Promise(() => {}))
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)
    expect(screen.getByRole('status')).toHaveTextContent(en.memberCollection.loading)
  })

  it('shows error state with fallback message and retry refetches', async () => {
    vi.mocked(collectionApi.getUserCollection).mockRejectedValueOnce(new Error('boom'))
    vi.mocked(collectionApi.getUserCollection).mockResolvedValueOnce(envelope([mockItem1]))

    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.memberCollection.errors.loadFailed)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByText("Alice's collection")).toBeInTheDocument()
    })
    expect(collectionApi.getUserCollection).toHaveBeenCalledTimes(2)
    expect(collectionApi.getUserCollection).toHaveBeenLastCalledWith('u-other')
  })

  it('shows the ApiError message when the fetch fails with one', async () => {
    vi.mocked(collectionApi.getUserCollection).mockRejectedValue(
      new ApiError(404, 'NOT_FOUND', 'Member not found'),
    )
    render(<MemberCollection userId="u-unknown" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Member not found')).toBeInTheDocument()
    expect(screen.queryByText(en.memberCollection.errors.loadFailed)).not.toBeInTheDocument()
  })

  it('shows title, cards and compare button for an active member', async () => {
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(envelope([mockItem1, mockItem2]))
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByText("Alice's collection")).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(screen.getByText('330ml')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open 500ml' })).toBeInTheDocument()
    expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: en.memberCollection.compareButton }),
    ).toBeInTheDocument()
  })

  it('renders a display name containing $& literally in the heading', async () => {
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(
      envelope([mockItem1], { displayName: 'A$&B' }),
    )
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByText("A$&B's collection")).toBeInTheDocument()
    })
    expect(screen.queryByText("A{name}B's collection")).not.toBeInTheDocument()
  })

  it('shows former member heading and note only, even when items are present', async () => {
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(
      envelope([mockItem1], { displayName: 'Former member', formerMember: true }),
    )
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByText(en.memberCollection.formerMember)).toBeInTheDocument()
    })
    expect(screen.getByText(en.memberCollection.formerMemberNote)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open 330ml' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: en.memberCollection.compareButton }),
    ).not.toBeInTheDocument()
  })

  it('shows empty text for an active member with no items', async () => {
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(envelope([]))
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByText(en.memberCollection.empty)).toBeInTheDocument()
    })
    expect(screen.getByText("Alice's collection")).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: en.memberCollection.compareButton }),
    ).toBeInTheDocument()
  })

  it('hides the compare button when viewing own collection', async () => {
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(envelope([mockItem1]))
    render(<MemberCollection userId="u-me" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(
      screen.queryByRole('button', { name: en.memberCollection.compareButton }),
    ).not.toBeInTheDocument()
  })

  it('tapping compare shows the compare view and back returns to the collection', async () => {
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(envelope([mockItem1, mockItem2]))
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: en.memberCollection.compareButton }),
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.memberCollection.compareButton }))

    await waitFor(() => {
      expect(screen.getByText(en.memberCollection.compareTitle)).toBeInTheDocument()
    })
    expect(screen.getByText('1 both · 0 only me · 1 only them')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open 500ml' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.memberCollection.compareBack }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: en.memberCollection.compareButton }),
      ).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Open 500ml' })).toBeInTheDocument()
  })

  it('paginates with load more for 21 items', async () => {
    const manyItems: CollectionItem[] = Array.from({ length: 21 }, (_, i) => ({
      ...mockItem1,
      findId: `f${i}`,
      editionId: `e${i}`,
      editionName: `Edition ${i}`,
    }))
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(envelope(manyItems))
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
    })
    expect(cardButtons()).toHaveLength(20)

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
    })
    expect(cardButtons()).toHaveLength(21)
  })

  it('resets pagination when the userId changes', async () => {
    const manyItems: CollectionItem[] = Array.from({ length: 21 }, (_, i) => ({
      ...mockItem1,
      findId: `f${i}`,
      editionId: `e${i}`,
      editionName: `Edition ${i}`,
    }))
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(envelope(manyItems))
    const { rerender } = render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => {
      expect(cardButtons()).toHaveLength(21)
    })

    rerender(<MemberCollection userId="u-other-2" currentUserId="u-me" />)

    await waitFor(() => {
      expect(cardButtons()).toHaveLength(20)
    })
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
    expect(collectionApi.getUserCollection).toHaveBeenLastCalledWith('u-other-2')
  })

  it('navigates to the edition page when a card is tapped', async () => {
    vi.mocked(collectionApi.getUserCollection).mockResolvedValue(envelope([mockItem1]))
    render(<MemberCollection userId="u-other" currentUserId="u-me" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open 330ml' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })
})
