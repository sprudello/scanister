import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import AchievementsScreen from './AchievementsScreen'
import * as achievementsApi from '../api/achievements'
import type { Achievement, MyAchievements } from '../api/achievements'
import { ApiError } from '../api/client'
import { en } from '../i18n/en'

vi.mock('../api/achievements')

function makeAchievement(overrides: Partial<Achievement> = {}): Achievement {
  return {
    code: 'FIRST_FIND',
    name: 'First Find',
    description: 'Find your first can.',
    icon: 'can',
    tier: 'BRONZE',
    secret: false,
    ruleType: 'FIRST_FIND',
    sortOrder: 1,
    earned: true,
    earnedAt: '2026-01-02T10:00:00Z',
    locked: false,
    progress: null,
    ...overrides,
  }
}

const lockedSecret: Achievement = {
  code: null,
  name: null,
  description: null,
  icon: null,
  tier: null,
  secret: true,
  ruleType: null,
  sortOrder: null,
  earned: false,
  earnedAt: null,
  locked: true,
  progress: null,
}

describe('AchievementsScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(achievementsApi.getMyAchievements).mockReturnValue(new Promise(() => {}))
    render(<AchievementsScreen />)
    expect(screen.getByRole('status')).toHaveTextContent(en.achievements.loading)
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(achievementsApi.getMyAchievements).mockRejectedValue(new Error('Network down'))
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.achievements.loadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.common.retry })).toBeInTheDocument()
  })

  it('shows ApiError message when present', async () => {
    vi.mocked(achievementsApi.getMyAchievements).mockRejectedValue(
      new ApiError(500, 'ERROR', 'Custom error'),
    )
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Custom error')).toBeInTheDocument()
  })

  it('retry button reloads achievements', async () => {
    vi.mocked(achievementsApi.getMyAchievements).mockRejectedValueOnce(new Error('Network down'))
    vi.mocked(achievementsApi.getMyAchievements).mockResolvedValueOnce({
      earnedCount: 1,
      totalCount: 1,
      achievements: [makeAchievement()],
    })

    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))

    await waitFor(() => {
      expect(screen.getByText('First Find')).toBeInTheDocument()
    })
    expect(achievementsApi.getMyAchievements).toHaveBeenCalledTimes(2)
  })

  it('shows empty state when there are no achievements', async () => {
    vi.mocked(achievementsApi.getMyAchievements).mockResolvedValue({
      earnedCount: 0,
      totalCount: 0,
      achievements: [],
    })
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getByText(en.achievements.empty)).toBeInTheDocument()
    })
    expect(screen.queryByTestId('achievements-summary')).not.toBeInTheDocument()
  })

  it('shows heading, summary and orders earned first by sortOrder, then unearned in server order', async () => {
    // Server array is in definition sortOrder order: earned entries are
    // scattered (slots 1 and 5) and the locked secret (hidden sortOrder,
    // definition slot 3) sits between two unearned entries.
    const data: MyAchievements = {
      earnedCount: 2,
      totalCount: 5,
      achievements: [
        makeAchievement({ code: 'EARLIER_EARNED', name: 'Earlier Earned', sortOrder: 1 }),
        makeAchievement({
          code: 'EARLY_UNEARNED',
          name: 'Early Unearned',
          sortOrder: 2,
          earned: false,
          earnedAt: null,
          progress: null,
        }),
        lockedSecret,
        makeAchievement({
          code: 'LATE_UNEARNED',
          name: 'Late Unearned',
          sortOrder: 4,
          earned: false,
          earnedAt: null,
          progress: null,
        }),
        makeAchievement({ code: 'LATER_EARNED', name: 'Later Earned', sortOrder: 5 }),
      ],
    }
    vi.mocked(achievementsApi.getMyAchievements).mockResolvedValue(data)
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getByTestId('achievements-summary')).toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: en.achievements.title })).toBeInTheDocument()
    expect(screen.getByTestId('achievements-summary')).toHaveTextContent(
      en.achievements.summary.replace('{earned}', '2').replace('{total}', '5'),
    )

    const items = screen.getByRole('list').querySelectorAll('li')
    expect(items).toHaveLength(5)
    expect(items[0]).toHaveTextContent('Earlier Earned')
    expect(items[1]).toHaveTextContent('Later Earned')
    expect(items[2]).toHaveTextContent('Early Unearned')
    expect(items[3]).toHaveTextContent(en.achievements.lockedSecretName)
    expect(items[4]).toHaveTextContent('Late Unearned')
  })

  it('renders locked and earned secrets', async () => {
    vi.mocked(achievementsApi.getMyAchievements).mockResolvedValue({
      earnedCount: 1,
      totalCount: 2,
      achievements: [
        lockedSecret,
        makeAchievement({
          code: 'SECRET_ONE',
          name: 'Secret One',
          description: 'You found the secret.',
          icon: 'star',
          tier: 'GOLD',
          secret: true,
          ruleType: 'SECRET_RULE',
          sortOrder: 5,
        }),
      ],
    })
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getByText('Secret One')).toBeInTheDocument()
    })
    expect(screen.getByText(en.achievements.lockedSecretName)).toBeInTheDocument()
    const badges = screen.getAllByTestId('achievement-badge')
    expect(badges).toHaveLength(2)
    expect(badges[0]).toHaveAttribute('data-locked', 'false')
    expect(badges[1]).toHaveAttribute('data-locked', 'true')
  })

  it('renders 50 items', async () => {
    const achievements = Array.from({ length: 50 }, (_, i) =>
      makeAchievement({
        code: `ACH_${i}`,
        name: `Achievement ${i}`,
        sortOrder: i + 1,
        earned: i % 2 === 0,
        earnedAt: i % 2 === 0 ? '2026-01-02T10:00:00Z' : null,
        progress: null,
      }),
    )
    vi.mocked(achievementsApi.getMyAchievements).mockResolvedValue({
      earnedCount: 25,
      totalCount: 50,
      achievements,
    })
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getAllByTestId('achievement-badge')).toHaveLength(50)
    })
    expect(screen.getByTestId('achievements-summary')).toHaveTextContent(
      en.achievements.summary.replace('{earned}', '25').replace('{total}', '50'),
    )
  })

  it('renders 50 locked secret placeholders when none are earned', async () => {
    vi.mocked(achievementsApi.getMyAchievements).mockResolvedValue({
      earnedCount: 0,
      totalCount: 50,
      achievements: Array.from({ length: 50 }, () => ({ ...lockedSecret })),
    })
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(screen.getAllByTestId('achievement-badge')).toHaveLength(50)
    })
    expect(screen.getByTestId('achievements-summary')).toHaveTextContent(
      en.achievements.summary.replace('{earned}', '0').replace('{total}', '50'),
    )
    const badges = screen.getAllByTestId('achievement-badge')
    expect(badges).toHaveLength(50)
    for (const badge of badges) {
      expect(badge).toHaveAttribute('data-earned', 'false')
      expect(badge).toHaveAttribute('data-locked', 'true')
    }
    expect(screen.getAllByText(en.achievements.lockedSecretName)).toHaveLength(50)
  })

  it('calls getMyAchievements on mount', async () => {
    vi.mocked(achievementsApi.getMyAchievements).mockResolvedValue({
      earnedCount: 0,
      totalCount: 0,
      achievements: [],
    })
    render(<AchievementsScreen />)

    await waitFor(() => {
      expect(achievementsApi.getMyAchievements).toHaveBeenCalledTimes(1)
    })
  })
})
