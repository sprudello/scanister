import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import PointsBreakdown from './PointsBreakdown'
import * as pointsApi from '../api/points'
import type { MyPoints } from '../api/points'
import { ApiError } from '../api/client'
import * as router from '../app/router'
import { en } from '../i18n/en'

vi.mock('../api/points')
vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return {
    ...actual,
    navigate: vi.fn(),
  }
})

/**
 * Local item type for PointsBreakdown tests. The shared `PointsBreakdownEdition`
 * type in api/points.ts does not include `editionType`; this local type adds it
 * as optional so Standard/Special display can be tested without editing the API.
 */
type BreakdownItemWithEditionType = MyPoints['breakdown'][number] & {
  editionType?: 'STANDARD' | 'SPECIAL'
}

const mockPoints: MyPoints = {
  score: 42,
  rank: 3,
  discoveries: 5,
  activeMembers: 8,
  raritySum: 30,
  bonusSum: 12,
  breakdown: [
    {
      editionId: 'e1',
      editionName: '330ml',
      brandId: 'b1',
      brandName: 'Red Bull',
      flavourId: 'fl1',
      flavourName: 'Original',
      rarity: 4,
      owners: 2,
      activeMembers: 8,
      bonus: 10,
    },
    {
      editionId: 'e2',
      editionName: '500ml',
      brandId: 'b2',
      brandName: 'Coca-Cola',
      flavourId: 'fl2',
      flavourName: 'Classic',
      rarity: 3,
      owners: 1,
      activeMembers: 8,
      bonus: 0,
    },
  ],
  rarityExplanation: 'Rarity is based on how many friends own the edition.',
}

describe('PointsBreakdown', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(pointsApi.getMyPoints).mockReturnValue(new Promise(() => {}))
    render(<PointsBreakdown />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading your points…')
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(pointsApi.getMyPoints).mockRejectedValue(new Error('Network down'))
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Generic errors are mapped to the friendly i18n message, not the raw one.
    expect(screen.getByText(en.points.loadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows ApiError message when present', async () => {
    vi.mocked(pointsApi.getMyPoints).mockRejectedValue(new ApiError(500, 'ERROR', 'Custom error'))
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Custom error')).toBeInTheDocument()
  })

  it('retry button reloads the points breakdown', async () => {
    vi.mocked(pointsApi.getMyPoints).mockRejectedValueOnce(new Error('Network down'))
    vi.mocked(pointsApi.getMyPoints).mockResolvedValueOnce(mockPoints)

    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    const retryButton = screen.getByRole('button', { name: 'Retry' })
    fireEvent.click(retryButton)

    // After retry, the breakdown loads and is rendered.
    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })
    expect(pointsApi.getMyPoints).toHaveBeenCalledTimes(2)
  })

  it('renders full data with score, rank, rarity sum, bonus sum, discoveries, explanation, and breakdown items', async () => {
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(mockPoints)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })

    expect(
      screen.getByRole('heading', { level: 1, name: en.points.breakdownTitle }),
    ).toBeInTheDocument()

    // Check score
    expect(screen.getByText('42 points')).toBeInTheDocument()

    // Check rank
    expect(screen.getByText('Rank #3 of 8 friends')).toBeInTheDocument()

    // Check rarity sum, bonus sum, discoveries
    expect(screen.getByTestId('points-rarity-sum')).toHaveTextContent('30')
    expect(screen.getByTestId('points-bonus-sum')).toHaveTextContent('12')
    expect(screen.getByText('5')).toBeInTheDocument() // discoveries count

    // Check explanation uses i18n text, not API rarityExplanation
    expect(screen.getByText(en.points.rarityExplanation)).toBeInTheDocument()

    // Check breakdown items
    expect(screen.getByText('330ml')).toBeInTheDocument()
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(screen.getByText('Rarity 4 · Owned by 2 of 8 friends')).toBeInTheDocument()
    expect(screen.getByText('+10 bonus')).toBeInTheDocument()

    expect(screen.getByText('500ml')).toBeInTheDocument()
    expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    expect(screen.getByText('Rarity 3 · Owned by 1 of 8 friends')).toBeInTheDocument()
    // No bonus text for the second item (bonus is 0)
  })

  it('shows the flavour name for a Standard edition in the breakdown', async () => {
    const standardPoints: MyPoints = {
      ...mockPoints,
      breakdown: [
        {
          editionId: 'e1',
          editionName: '330ml',
          brandId: 'b1',
          brandName: 'Red Bull',
          flavourId: 'fl1',
          flavourName: 'Original',
          rarity: 4,
          owners: 2,
          activeMembers: 8,
          bonus: 0,
          editionType: 'STANDARD',
        } as BreakdownItemWithEditionType,
      ],
    }
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(standardPoints)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })

    // Standard edition shows the flavour name, not its own name.
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.queryByText('330ml')).not.toBeInTheDocument()
  })

  it('shows its own name for a Special edition in the breakdown', async () => {
    const specialPoints: MyPoints = {
      ...mockPoints,
      breakdown: [
        {
          editionId: 'e1',
          editionName: '330ml',
          brandId: 'b1',
          brandName: 'Red Bull',
          flavourId: 'fl1',
          flavourName: 'Original',
          rarity: 4,
          owners: 2,
          activeMembers: 8,
          bonus: 0,
          editionType: 'SPECIAL',
        } as BreakdownItemWithEditionType,
      ],
    }
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(specialPoints)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })

    // Special edition keeps its own name even with a flavourName present.
    expect(screen.getByText('330ml')).toBeInTheDocument()
  })

  it('renders empty breakdown message when breakdown is empty', async () => {
    const emptyPoints: MyPoints = {
      ...mockPoints,
      breakdown: [],
    }
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(emptyPoints)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })

    expect(screen.getByText(en.points.breakdownEmpty)).toBeInTheDocument()
  })

  it('renders zero-points empty state with Not ranked', async () => {
    const zeroPoints: MyPoints = {
      score: 0,
      rank: null,
      discoveries: 0,
      activeMembers: 5,
      raritySum: 0,
      bonusSum: 0,
      breakdown: [],
      rarityExplanation: 'API text',
    }
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(zeroPoints)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })

    expect(screen.getByText('0 points')).toBeInTheDocument()
    expect(screen.getByText('Not ranked')).toBeInTheDocument()
    expect(screen.getByTestId('points-rarity-sum')).toHaveTextContent('0')
    expect(screen.getByTestId('points-bonus-sum')).toHaveTextContent('0')
    expect(screen.getByText(en.points.breakdownEmpty)).toBeInTheDocument()
  })

  it('renders singular "1 point" when score is 1', async () => {
    const onePoint: MyPoints = {
      ...mockPoints,
      score: 1,
    }
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(onePoint)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })

    expect(screen.getByText('1 point')).toBeInTheDocument()
  })

  it('renders "Not ranked" when rank is null', async () => {
    const unranked: MyPoints = {
      ...mockPoints,
      rank: null,
    }
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(unranked)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })

    expect(screen.getByText('Not ranked')).toBeInTheDocument()
  })

  it('clicking edition row calls navigate with encoded edition id', async () => {
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(mockPoints)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByText('330ml')).toBeInTheDocument()
    })

    const button = screen.getByRole('button', { name: /330ml/ })
    fireEvent.click(button)

    expect(router.navigate).toHaveBeenCalledWith('/editions/e1')
  })

  it('encodes special characters in edition id', async () => {
    const pointsWithSpecialId: MyPoints = {
      ...mockPoints,
      breakdown: [
        {
          editionId: 'e/with spaces&specials',
          editionName: '330ml',
          brandId: 'b1',
          brandName: 'Red Bull',
          flavourId: 'fl1',
          flavourName: 'Original',
          rarity: 4,
          owners: 2,
          activeMembers: 8,
          bonus: 10,
        },
      ],
    }
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(pointsWithSpecialId)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(screen.getByText('330ml')).toBeInTheDocument()
    })

    const button = screen.getByRole('button', { name: /330ml/ })
    fireEvent.click(button)

    expect(router.navigate).toHaveBeenCalledWith('/editions/e%2Fwith%20spaces%26specials')
  })

  it('calls getMyPoints on mount', async () => {
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue(mockPoints)
    render(<PointsBreakdown />)

    await waitFor(() => {
      expect(pointsApi.getMyPoints).toHaveBeenCalledTimes(1)
    })
  })
})
