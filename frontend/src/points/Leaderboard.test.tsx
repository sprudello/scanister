import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import Leaderboard from './Leaderboard'
import * as pointsApi from '../api/points'
import type { RankingEntry } from '../api/points'
import { ApiError } from '../api/client'
import { en } from '../i18n/en'
import * as router from '../app/router'

vi.mock('../api/points')
vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return {
    ...actual,
    navigate: vi.fn(),
  }
})

const mockEntries: RankingEntry[] = [
  {
    rank: 1,
    userId: 'u1',
    displayName: 'Alice',
    role: 'MEMBER',
    user: { id: 'u1', displayName: 'Alice', role: 'MEMBER' },
    points: 100,
    ownedCount: 10,
    discoveries: 8,
    isCurrentUser: false,
  },
  {
    rank: 2,
    userId: 'u2',
    displayName: 'Bob',
    role: 'MEMBER',
    user: { id: 'u2', displayName: 'Bob', role: 'MEMBER' },
    points: 85,
    ownedCount: 9,
    discoveries: 7,
    isCurrentUser: true,
  },
  {
    rank: 3,
    userId: 'u3',
    displayName: 'Charlie',
    role: 'ADMIN',
    user: { id: 'u3', displayName: 'Charlie', role: 'ADMIN' },
    points: 70,
    ownedCount: 8,
    discoveries: 6,
    isCurrentUser: false,
  },
]

describe('Leaderboard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(pointsApi.getRanking).mockReturnValue(new Promise(() => {}))
    render(<Leaderboard />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading leaderboard…')
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(pointsApi.getRanking).mockRejectedValue(new Error('Network down'))
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Generic errors are mapped to the friendly i18n message, not the raw one.
    expect(screen.getByText(en.points.leaderboardLoadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows ApiError message when present', async () => {
    vi.mocked(pointsApi.getRanking).mockRejectedValue(new ApiError(500, 'ERROR', 'Custom error'))
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Custom error')).toBeInTheDocument()
  })

  it('retry button reloads the leaderboard', async () => {
    vi.mocked(pointsApi.getRanking).mockRejectedValueOnce(new Error('Network down'))
    vi.mocked(pointsApi.getRanking).mockResolvedValueOnce(mockEntries)

    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    const retryButton = screen.getByRole('button', { name: 'Retry' })
    fireEvent.click(retryButton)

    // After retry, the leaderboard loads and is rendered.
    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })
    expect(pointsApi.getRanking).toHaveBeenCalledTimes(2)
  })

  it('shows empty state when no entries', async () => {
    vi.mocked(pointsApi.getRanking).mockResolvedValue([])
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByText(en.points.leaderboardEmpty)).toBeInTheDocument()
    })
  })

  it('renders entries with rank, names, points, stats, and current user highlighted', async () => {
    vi.mocked(pointsApi.getRanking).mockResolvedValue(mockEntries)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })

    // Check first entry (Alice, rank 1)
    const entry1 = screen.getByTestId('leaderboard-entry-u1')
    expect(entry1).toHaveAttribute('data-current-user', 'false')
    expect(screen.getByText('#1')).toBeInTheDocument()
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('100 points')).toBeInTheDocument()
    expect(screen.getByText('10 owned · 8 discoveries')).toBeInTheDocument()

    // Check current user (Bob, rank 2)
    const entry2 = screen.getByTestId('leaderboard-entry-u2')
    expect(entry2).toHaveAttribute('data-current-user', 'true')
    expect(screen.getByText('#2')).toBeInTheDocument()
    expect(screen.getByText('Bob')).toBeInTheDocument()
    expect(screen.getByText('You')).toBeInTheDocument() // "You" badge
    expect(screen.getByText('85 points')).toBeInTheDocument()
    expect(screen.getByText('9 owned · 7 discoveries')).toBeInTheDocument()
    // Current user card has border-accent highlight class
    expect(entry2.className).toContain('border-accent')

    // Non-current entry does not have border-accent
    expect(entry1.className).not.toContain('border-accent')

    // Check third entry (Charlie, rank 3)
    const entry3 = screen.getByTestId('leaderboard-entry-u3')
    expect(entry3).toHaveAttribute('data-current-user', 'false')
    expect(screen.getByText('#3')).toBeInTheDocument()
    expect(screen.getByText('Charlie')).toBeInTheDocument()
    expect(screen.getByText('70 points')).toBeInTheDocument()
  })

  it('renders screen-reader rank text and visible rank', async () => {
    vi.mocked(pointsApi.getRanking).mockResolvedValue(mockEntries)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })

    // Screen-reader text (sr-only span) and visible rank (#N span) are both present
    expect(screen.getByText('Rank 1')).toBeInTheDocument()
    expect(screen.getByText('#1')).toBeInTheDocument()
  })

  it('preserves order as returned by API', async () => {
    vi.mocked(pointsApi.getRanking).mockResolvedValue(mockEntries)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })

    const list = screen.getByRole('list')
    const items = list.querySelectorAll('li')
    expect(items).toHaveLength(3)
    // Check order: u1, u2, u3
    expect(items[0]).toHaveTextContent('Alice')
    expect(items[1]).toHaveTextContent('Bob')
    expect(items[2]).toHaveTextContent('Charlie')
  })

  it('renders tie entries with sequential ranks as returned by API', async () => {
    const tiedEntries: RankingEntry[] = [
      {
        rank: 1,
        userId: 'u1',
        displayName: 'Alice',
        role: 'MEMBER',
        user: { id: 'u1', displayName: 'Alice', role: 'MEMBER' },
        points: 100,
        ownedCount: 10,
        discoveries: 8,
        isCurrentUser: false,
      },
      {
        rank: 2,
        userId: 'u2',
        displayName: 'Bob',
        role: 'MEMBER',
        user: { id: 'u2', displayName: 'Bob', role: 'MEMBER' },
        points: 100, // Same points as Alice
        ownedCount: 9,
        discoveries: 7,
        isCurrentUser: false,
      },
    ]
    vi.mocked(pointsApi.getRanking).mockResolvedValue(tiedEntries)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })

    // Both should have sequential ranks (1 and 2), not grouped
    expect(screen.getByText('#1')).toBeInTheDocument()
    expect(screen.getByText('#2')).toBeInTheDocument()
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('Bob')).toBeInTheDocument()
  })

  it('renders singular "1 point" when points is 1', async () => {
    const onePointEntry: RankingEntry[] = [
      {
        rank: 1,
        userId: 'u1',
        displayName: 'Alice',
        role: 'MEMBER',
        user: { id: 'u1', displayName: 'Alice', role: 'MEMBER' },
        points: 1,
        ownedCount: 1,
        discoveries: 1,
        isCurrentUser: false,
      },
    ]
    vi.mocked(pointsApi.getRanking).mockResolvedValue(onePointEntry)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })

    expect(screen.getByText('1 point')).toBeInTheDocument()
  })

  it('renders each entry as a button with an accessible name for the member collection', async () => {
    vi.mocked(pointsApi.getRanking).mockResolvedValue(mockEntries)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })

    // Accessible name starts with the sr-only prefix and also includes the
    // visible row text (rank, name, stats, points), not just the prefix.
    expect(
      screen.getByRole('button', { name: /View Alice's collection.*Alice.*100 points/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /View Bob's collection.*You.*85 points/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /View Charlie's collection.*Charlie.*70 points/ }),
    ).toBeInTheDocument()
  })

  it('navigates to the member collection when an entry is clicked', async () => {
    vi.mocked(pointsApi.getRanking).mockResolvedValue(mockEntries)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u1')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /View Alice's collection/ }))

    expect(router.navigate).toHaveBeenCalledTimes(1)
    expect(router.navigate).toHaveBeenCalledWith('/members/u1')
  })

  it('URL-encodes the user id when navigating to a member collection', async () => {
    const specialIdEntry: RankingEntry[] = [
      {
        rank: 1,
        userId: 'u/1',
        displayName: 'Slash',
        role: 'MEMBER',
        user: { id: 'u/1', displayName: 'Slash', role: 'MEMBER' },
        points: 42,
        ownedCount: 4,
        discoveries: 3,
        isCurrentUser: false,
      },
    ]
    vi.mocked(pointsApi.getRanking).mockResolvedValue(specialIdEntry)
    render(<Leaderboard />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-entry-u/1')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /View Slash's collection/ }))

    expect(router.navigate).toHaveBeenCalledTimes(1)
    expect(router.navigate).toHaveBeenCalledWith('/members/u%2F1')
  })

  it('calls getRanking on mount', async () => {
    vi.mocked(pointsApi.getRanking).mockResolvedValue([])
    render(<Leaderboard />)

    await waitFor(() => {
      expect(pointsApi.getRanking).toHaveBeenCalledTimes(1)
    })
  })
})
