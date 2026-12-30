import { render, screen } from '@testing-library/react'
import PlaceholderCard from './PlaceholderCard'

describe('PlaceholderCard', () => {
  it('renders the edition name in bold', () => {
    render(<PlaceholderCard name="Red Bull Summer" />)
    const name = screen.getByText('Red Bull Summer')
    expect(name).toBeInTheDocument()
    expect(name.className).toContain('font-bold')
  })

  it('shows the default "Not discovered yet" message when no message is given', () => {
    render(<PlaceholderCard name="Red Bull Summer" />)
    expect(screen.getByText('Not discovered yet')).toBeInTheDocument()
  })

  it('renders a custom message when provided', () => {
    render(<PlaceholderCard name="Red Bull Summer" message="Nobody has it yet" />)
    expect(screen.getByText('Nobody has it yet')).toBeInTheDocument()
    expect(screen.queryByText('Not discovered yet')).not.toBeInTheDocument()
  })

  it('renders the can outline icon as a decorative svg', () => {
    const { container } = render(<PlaceholderCard name="Red Bull Summer" />)
    const svg = container.querySelector('svg')
    expect(svg).toBeInTheDocument()
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('width', '64')
  })

  it('applies the grey card styling and extra class names', () => {
    const { container } = render(<PlaceholderCard name="Red Bull Summer" className="mt-2" />)
    const card = container.firstElementChild as HTMLElement
    expect(card.className).toContain('bg-card')
    expect(card.className).toContain('rounded-lg')
    expect(card.className).toContain('p-4')
    expect(card.className).toContain('mt-2')
  })
})
