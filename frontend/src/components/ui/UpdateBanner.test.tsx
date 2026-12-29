import { render, screen, fireEvent } from '@testing-library/react'
import UpdateBanner from './UpdateBanner'

describe('UpdateBanner', () => {
  it('renders update message and reload button', () => {
    render(<UpdateBanner />)

    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText('A new version is available.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
  })

  it('calls onReload when button is clicked', () => {
    const mockOnReload = vi.fn()
    render(<UpdateBanner onReload={mockOnReload} />)

    const button = screen.getByRole('button', { name: 'Reload' })
    fireEvent.click(button)

    expect(mockOnReload).toHaveBeenCalledTimes(1)
  })

  it('applies secondary button styling and min-h-11 class', () => {
    render(<UpdateBanner />)

    const button = screen.getByRole('button', { name: 'Reload' })
    expect(button.className).toContain('min-h-11')
    expect(button.className).toContain('bg-card')
  })

  it('renders with Card styling', () => {
    render(<UpdateBanner />)

    const status = screen.getByRole('status')
    expect(status.className).toContain('bg-card')
  })
})
