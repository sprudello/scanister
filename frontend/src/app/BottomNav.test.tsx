import { render, screen, fireEvent } from '@testing-library/react'
import BottomNav from './BottomNav'

describe('BottomNav', () => {
  it('renders all four navigation buttons with labels', () => {
    render(<BottomNav active="scan" onNavigate={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Scan' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Catalogue' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Feed' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
  })

  it('marks the active tab with aria-current', () => {
    render(<BottomNav active="feed" onNavigate={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Feed' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Scan' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('button', { name: 'Catalogue' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('button', { name: 'Me' })).not.toHaveAttribute('aria-current')
  })

  it('calls onNavigate with the tab when a button is clicked', () => {
    const onNavigate = vi.fn()
    render(<BottomNav active="scan" onNavigate={onNavigate} />)

    fireEvent.click(screen.getByRole('button', { name: 'Catalogue' }))
    expect(onNavigate).toHaveBeenCalledWith('catalogue')

    fireEvent.click(screen.getByRole('button', { name: 'Feed' }))
    expect(onNavigate).toHaveBeenCalledWith('feed')

    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    expect(onNavigate).toHaveBeenCalledWith('me')
  })

  it('scan is the primary centre button and navigates to scan', () => {
    const onNavigate = vi.fn()
    render(<BottomNav active="catalogue" onNavigate={onNavigate} />)

    const scanButton = screen.getByRole('button', { name: 'Scan' })
    // Primary centre action: large gold circular button, elevated above the bar
    expect(scanButton.className).toContain('bg-accent')
    expect(scanButton.className).toContain('rounded-full')
    fireEvent.click(scanButton)
    expect(onNavigate).toHaveBeenCalledWith('scan')
  })
})
