import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import MeScreen from './MeScreen'
import * as pointsApi from '../api/points'
import type { MyPoints } from '../api/points'
import * as collectionApi from '../api/collection'
import type { CollectionItem } from '../api/collection'
import * as router from '../app/router'
import { en } from '../i18n/en'
import { NetworkError } from '../lib/errors'
import { ApiError } from '../api/client'

vi.mock('../api/points')
vi.mock('../api/collection')
vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return {
    ...actual,
    navigate: vi.fn(),
  }
})
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))
vi.mock('../offline/localCatalog', () => ({
  readLocalCollection: vi.fn(async () => []),
}))

import useOnlineStatus from '../lib/useOnlineStatus'
import * as localCatalog from '../offline/localCatalog'
import type { LocalCollectionItem } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'

const defaultPoints: MyPoints = {
  score: 42,
  rank: 2,
  discoveries: 3,
  activeMembers: 5,
  raritySum: 32,
  bonusSum: 10,
  breakdown: [],
  rarityExplanation: '',
}

const baseItem: CollectionItem = {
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

function makeItem(overrides: Partial<CollectionItem>): CollectionItem {
  return { ...baseItem, ...overrides }
}

const mockItem1 = makeItem({})
const mockItem2 = makeItem({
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
})

function tileButtons() {
  return screen
    .getAllByRole('button', { name: /^Open / })
    .map((button) => button.getAttribute('aria-label'))
}

describe('MeScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([])
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(defaultPoints)
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([])
  })

  it('shows points loading text while points are loading', () => {
    vi.mocked(pointsApi.getMyPoints).mockReturnValue(new Promise(() => {}))
    render(<MeScreen displayName="Ada" />)

    expect(screen.getByTestId('signed-in-name')).toHaveTextContent('Ada')
    expect(screen.getByText(en.me.pointsLoading)).toBeInTheDocument()
  })

  it('shows data from getMyPoints', async () => {
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText('42 points')).toBeInTheDocument()
    })
    expect(screen.getByTestId('signed-in-name')).toHaveTextContent('Ada')
    expect(screen.getByText('Rank #2 of 5 friends')).toBeInTheDocument()
    expect(screen.getByText('3 discoveries')).toBeInTheDocument()
    expect(screen.getByText('★')).toBeInTheDocument()
  })

  it('profile card accessible name separates name and summary parts with whitespace', async () => {
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /Ada\s+42 points\s+Rank #2 of 5 friends\s+3 discoveries/,
        }),
      ).toBeInTheDocument()
    })
    expect(
      screen.getByRole('button', {
        name: /Ada\s+42 points\s+Rank #2 of 5 friends\s+3 discoveries/,
      }),
    ).toHaveAttribute('data-testid', 'me-profile-card')
  })

  it('profile card accessible name separates the name from loading text with whitespace', () => {
    vi.mocked(pointsApi.getMyPoints).mockReturnValue(new Promise(() => {}))
    render(<MeScreen displayName="Ada" />)

    expect(
      screen.getByRole('button', { name: new RegExp(`Ada\\s+${en.me.pointsLoading}`) }),
    ).toHaveAttribute('data-testid', 'me-profile-card')
  })

  it('shows Not ranked when rank is null', async () => {
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue({ ...defaultPoints, rank: null })
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText(en.points.breakdownUnranked)).toBeInTheDocument()
    })
    expect(screen.queryByText(/Rank #/)).not.toBeInTheDocument()
  })

  it('uses singular score and discovery wording', async () => {
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue({
      ...defaultPoints,
      score: 1,
      discoveries: 1,
    })
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText('1 point')).toBeInTheDocument()
    })
    expect(screen.getByText('1 discovery')).toBeInTheDocument()
  })

  it('shows pointsUnavailable on profile fetch error and card still navigates', async () => {
    vi.mocked(pointsApi.getMyPoints).mockRejectedValue(new NetworkError())
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText(en.me.pointsUnavailable)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('me-profile-card'))
    expect(router.navigate).toHaveBeenCalledWith('/points')
  })

  it('profile card click navigates to /points', async () => {
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText('42 points')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('me-profile-card'))
    expect(router.navigate).toHaveBeenCalledWith('/points')
  })

  it('shows latest cans loading text', () => {
    vi.mocked(collectionApi.getMyCollection).mockReturnValue(new Promise(() => {}))
    render(<MeScreen displayName="Ada" />)

    expect(screen.getByRole('status')).toHaveTextContent(en.me.latestCansLoading)
  })

  it('shows latest cans error with Retry, then reloads successfully', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValueOnce(new Error('boom'))
    vi.mocked(collectionApi.getMyCollection).mockResolvedValueOnce([mockItem1])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.me.latestCansLoadFailed)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).toHaveBeenCalledTimes(2)
  })

  it('shows empty state with See all still present', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText(en.me.noCans)).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: en.me.seeAll })).toBeInTheDocument()
  })

  it('renders max 6 newest first by effectiveFoundAt and skips deleted items', async () => {
    const items: CollectionItem[] = [
      makeItem({
        findId: 'f-old',
        editionId: 'e-old',
        editionName: 'Old',
        effectiveFoundAt: '2026-01-01T00:00:00.000Z',
      }),
      makeItem({
        findId: 'f-new',
        editionId: 'e-new',
        editionName: 'Newest',
        effectiveFoundAt: '2026-08-01T00:00:00.000Z',
      }),
      makeItem({
        findId: 'f-mid',
        editionId: 'e-mid',
        editionName: 'Middle',
        effectiveFoundAt: '2026-05-01T00:00:00.000Z',
      }),
      makeItem({
        findId: 'f-del',
        editionId: 'e-del',
        editionName: 'Deleted',
        effectiveFoundAt: '2026-09-01T00:00:00.000Z',
        deleted: true,
      }),
      makeItem({
        findId: 'f-4',
        editionId: 'e-4',
        editionName: 'Fourth',
        effectiveFoundAt: '2026-04-01T00:00:00.000Z',
      }),
      makeItem({
        findId: 'f-3',
        editionId: 'e-3',
        editionName: 'Third',
        effectiveFoundAt: '2026-03-01T00:00:00.000Z',
      }),
      makeItem({
        findId: 'f-2',
        editionId: 'e-2',
        editionName: 'Second',
        effectiveFoundAt: '2026-02-01T00:00:00.000Z',
      }),
      makeItem({
        findId: 'f-1',
        editionId: 'e-1',
        editionName: 'First',
        effectiveFoundAt: '2026-01-15T00:00:00.000Z',
      }),
    ]
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue(items)
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open Newest' })).toBeInTheDocument()
    })
    expect(tileButtons()).toEqual([
      'Open Newest',
      'Open Middle',
      'Open Fourth',
      'Open Third',
      'Open Second',
      'Open First',
    ])
    expect(screen.queryByRole('button', { name: 'Open Deleted' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open Old' })).not.toBeInTheDocument()
  })

  it('merges pending local-only item online and does not duplicate same editionId', async () => {
    const pendingItem: LocalCollectionItem = {
      ...makeItem({
        findId: 'f-pending',
        editionId: 'e-pending',
        editionName: 'Pending Can',
        effectiveFoundAt: '2026-03-01T00:00:00.000Z',
      }),
      pending: true,
    }
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([pendingItem])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open Pending Can' })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Open 330ml' })).toHaveLength(1)
  })

  it('does not duplicate a pending local item whose editionId is in the API result', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([
      { ...mockItem1, findId: 'f-dup', pending: true },
    ])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Open 330ml' })).toHaveLength(1)
    })
  })

  it('preview image src uses titlePhotoId ?? photoId', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([
      mockItem1,
      makeItem({
        findId: 'f-only',
        editionId: 'e-only',
        editionName: 'Only Photo',
        photoId: 'p-only',
        titlePhotoId: null,
      }),
    ])
    const { container } = render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(container.querySelectorAll('img')).toHaveLength(2)
    })
    const srcs = Array.from(container.querySelectorAll('img')).map((img) => img.getAttribute('src'))
    expect(srcs).toContain('/api/photos/tp1/preview')
    expect(srcs).toContain('/api/photos/p-only/preview')
  })

  it('shows placeholder when no photo', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem2])
    const { container } = render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 500ml' })).toBeInTheDocument()
    })
    expect(container.querySelector('img')).toBeNull()
  })

  it('image error switches to placeholder', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem1])
    const { container } = render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(container.querySelector('img')).toBeInTheDocument()
    })
    const img = container.querySelector('img')!
    fireEvent.error(img)

    await waitFor(() => {
      expect(container.querySelector('img')).toBeNull()
    })
    expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
  })

  it('tile click navigates to encoded edition page', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([
      makeItem({ editionId: 'e/with spaces&specials' }),
    ])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open 330ml' }))
    expect(router.navigate).toHaveBeenCalledWith('/editions/e%2Fwith%20spaces%26specials')
  })

  it('See all navigates to /collection', async () => {
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText(en.me.noCans)).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.me.seeAll }))
    expect(router.navigate).toHaveBeenCalledWith('/collection')
  })

  it('offline reads local collection and does not call getMyCollection', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([mockItem1])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(collectionApi.getMyCollection).not.toHaveBeenCalled()
  })

  it('offline with null local collection shows error', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue(
      null as unknown as LocalCollectionItem[],
    )
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.me.latestCansLoadFailed)).toBeInTheDocument()
  })

  it('online network error falls back to local collection', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([mockItem1])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open 330ml' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('online network error with null local collection shows error', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue(
      null as unknown as LocalCollectionItem[],
    )
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.me.latestCansLoadFailed)).toBeInTheDocument()
  })

  it('non-network error shows error state with Retry', async () => {
    vi.mocked(collectionApi.getMyCollection).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([mockItem1])
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Server exploded')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open 330ml' })).not.toBeInTheDocument()
  })

  it('refreshes silently on CATALOGUE_UPDATED_EVENT', async () => {
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([mockItem2])
    render(<MeScreen displayName="Ada" />)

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
    render(<MeScreen displayName="Ada" />)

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

  it('four tiles navigate to their destinations', async () => {
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText(en.me.noCans)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.me.achievements }))
    expect(router.navigate).toHaveBeenCalledWith('/achievements')

    fireEvent.click(screen.getByRole('button', { name: en.points.leaderboardButton }))
    expect(router.navigate).toHaveBeenCalledWith('/leaderboard')

    fireEvent.click(screen.getByRole('button', { name: en.wishlist.button }))
    expect(router.navigate).toHaveBeenCalledWith('/wishlist')

    fireEvent.click(screen.getByRole('button', { name: en.me.wrapped }))
    expect(router.navigate).toHaveBeenCalledWith('/wrapped')
  })

  it('Settings row navigates to /settings', async () => {
    render(<MeScreen displayName="Ada" />)

    await waitFor(() => {
      expect(screen.getByText(en.me.noCans)).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.me.settings }))
    expect(router.navigate).toHaveBeenCalledWith('/settings')
  })
})
