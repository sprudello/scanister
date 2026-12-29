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

  it('normal tab buttons share h-full and justify-center for a common baseline', () => {
    render(<BottomNav active="catalogue" onNavigate={vi.fn()} />)

    const catalogue = screen.getByRole('button', { name: 'Catalogue' })
    const feed = screen.getByRole('button', { name: 'Feed' })
    const me = screen.getByRole('button', { name: 'Me' })

    for (const button of [catalogue, feed, me]) {
      expect(button.className).toContain('h-full')
      expect(button.className).toContain('justify-center')
      expect(button.className).toContain('pb-1')
      expect(button.className).toContain('leading-none')
    }
  })

  it('nav keeps the safe-area bottom padding and stretches grid items', () => {
    const { container } = render(<BottomNav active="catalogue" onNavigate={vi.fn()} />)

    const nav = container.querySelector('nav')
    expect(nav).not.toBeNull()
    expect(nav?.className).toContain('pb-[env(safe-area-inset-bottom)]')

    const grid = nav?.firstElementChild
    expect(grid?.className).toContain('grid-cols-5')
    expect(grid?.className).toContain('items-stretch')
    expect(grid?.className).not.toContain('items-end')
  })

  it('catalogue spans the first two columns', () => {
    render(<BottomNav active="catalogue" onNavigate={vi.fn()} />)
    const catalogue = screen.getByRole('button', { name: 'Catalogue' })
    expect(catalogue.className).toContain('col-span-2')
  })

  it('scan button sits in the third grid cell inside a centred wrapper, raised by transform only', () => {
    const { container } = render(<BottomNav active="catalogue" onNavigate={vi.fn()} />)

    const nav = container.querySelector('nav')
    const grid = nav?.firstElementChild
    expect(grid).not.toBeNull()

    // Grid children in DOM order: catalogue (cols 1-2), scan wrapper (col 3), feed (col 4), me (col 5)
    const cells = Array.from(grid?.children ?? [])
    expect(cells).toHaveLength(4)

    const scanWrapper = cells[1]
    expect(scanWrapper.tagName).toBe('DIV')
    expect(scanWrapper.className).toContain('flex')
    expect(scanWrapper.className).toContain('items-center')
    expect(scanWrapper.className).toContain('justify-center')

    const scanButton = screen.getByRole('button', { name: 'Scan' })
    expect(scanButton.parentElement).toBe(scanWrapper)
    // Transform raises the button without shifting grid centring.
    expect(scanButton.className).toContain('-translate-y-3')
    expect(scanButton.className).not.toContain('mx-auto')
    expect(scanButton.className).not.toContain('-mt-6')
  })

  it('active scan keeps its ring highlight', () => {
    render(<BottomNav active="scan" onNavigate={vi.fn()} />)
    const scanButton = screen.getByRole('button', { name: 'Scan' })
    expect(scanButton.className).toContain('ring-2')
  })
})
