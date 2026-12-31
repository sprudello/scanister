import { render, screen } from '@testing-library/react'
import PointsChip from './PointsChip'

describe('PointsChip', () => {
  it('renders rarity, discoverer bonus, and ownership when points provided', () => {
    const points = {
      rarity: 4,
      ownerCount: 2,
      activeMembers: 5,
      discovererBonus: 10,
      activeBonus: true,
    }

    render(<PointsChip points={points} />)

    expect(screen.getByTestId('points-chip')).toBeInTheDocument()
    expect(screen.getByText('Rarity 4')).toBeInTheDocument()
    expect(screen.getByText('+10 discoverer bonus')).toBeInTheDocument()
    expect(screen.getByText('Owned by 2 of 5 friends')).toBeInTheDocument()

    // Star span has gold class when rarity > 0
    const starSpan = screen.getByText('★')
    expect(starSpan).toHaveClass('text-accent-text')

    // Active bonus text has bold and gold classes
    const bonusSpan = screen.getByText('+10 discoverer bonus')
    expect(bonusSpan).toHaveClass('font-bold', 'text-accent-text')
  })

  it('renders single friend ownership text when activeMembers is 1', () => {
    const points = {
      rarity: 5,
      ownerCount: 1,
      activeMembers: 1,
      discovererBonus: 0,
      activeBonus: false,
    }

    render(<PointsChip points={points} />)

    expect(screen.getByText('Owned by 1 of 1 friend')).toBeInTheDocument()
    expect(screen.queryByText(/discoverer bonus/)).not.toBeInTheDocument()
  })

  it('renders "No owners yet" when rarity is 0 or ownerCount is 0', () => {
    const points = {
      rarity: 0,
      ownerCount: 0,
      activeMembers: 5,
      discovererBonus: 0,
      activeBonus: false,
    }

    render(<PointsChip points={points} />)

    expect(screen.getByText('No owners yet')).toBeInTheDocument()
    expect(screen.getByText('Owned by 0 of 5 friends')).toBeInTheDocument()
  })

  it('renders inactive discoverer bonus text when activeBonus is false', () => {
    const points = {
      rarity: 3,
      ownerCount: 1,
      activeMembers: 4,
      discovererBonus: 10,
      activeBonus: false,
    }

    render(<PointsChip points={points} />)

    expect(screen.getByText('+10 discoverer bonus (inactive)')).toBeInTheDocument()

    // Inactive bonus has muted class and no gold accent
    const bonusSpan = screen.getByText('+10 discoverer bonus (inactive)')
    expect(bonusSpan).toHaveClass('text-text-muted')
    expect(bonusSpan).not.toHaveClass('text-accent-text')
  })

  it('renders nothing when points is undefined', () => {
    const { container } = render(<PointsChip points={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing when points is null', () => {
    const { container } = render(<PointsChip points={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
