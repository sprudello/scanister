import { render, screen, fireEvent } from '@testing-library/react'
import Button from './Button'
import Card from './Card'
import ErrorState from './ErrorState'
import LoadingState from './LoadingState'

describe('Button', () => {
  it('renders a button with default type=button and 44px minimum height', () => {
    render(<Button>Save</Button>)
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button.className).toContain('min-h-11')
  })

  it('applies variant classes and forwards extra props', () => {
    render(
      <Button variant="secondary" onClick={vi.fn()} disabled>
        Cancel
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Cancel' })
    expect(button.className).toContain('bg-canvas')
    expect(button).toBeDisabled()
    fireEvent.click(button)
  })

  it('renders primary variant with accent background', () => {
    render(<Button>Go</Button>)
    expect(screen.getByRole('button', { name: 'Go' }).className).toContain('bg-accent')
  })

  it('shows spinner and disables button when loading', () => {
    render(<Button loading>Submit</Button>)
    const button = screen.getByRole('button', { name: /Submit/ })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('button-spinner')).toBeInTheDocument()
  })

  it('does not show spinner when not loading', () => {
    render(<Button>Submit</Button>)
    const button = screen.getByRole('button', { name: 'Submit' })
    expect(button).not.toBeDisabled()
    expect(button).not.toHaveAttribute('aria-busy')
    expect(screen.queryByTestId('button-spinner')).not.toBeInTheDocument()
  })

  it('renders secondary variant with visible border and background', () => {
    render(<Button variant="secondary">Cancel</Button>)
    const button = screen.getByRole('button', { name: 'Cancel' })
    expect(button.className).toContain('bg-canvas')
    expect(button.className).toContain('border-text/25')
  })

  it('renders ghost variant with visible outline', () => {
    render(<Button variant="ghost">Skip</Button>)
    const button = screen.getByRole('button', { name: 'Skip' })
    expect(button.className).toContain('bg-transparent')
    expect(button.className).toContain('border-text/15')
  })
})

describe('Card', () => {
  it('renders a card container with card styling', () => {
    render(<Card data-testid="card">Content</Card>)
    const card = screen.getByTestId('card')
    expect(card).toBeInTheDocument()
    expect(card.className).toContain('bg-card')
    expect(screen.getByText('Content')).toBeInTheDocument()
  })
})

describe('LoadingState', () => {
  it('renders a status role with the given message', () => {
    render(<LoadingState message="Loading passkeys…" />)
    const status = screen.getByRole('status')
    expect(status).toBeInTheDocument()
    expect(status).toHaveTextContent('Loading passkeys…')
  })

  it('defaults to the loading string from i18n', () => {
    render(<LoadingState />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })
})

describe('ErrorState', () => {
  it('renders an alert with the message and no retry button by default', () => {
    render(<ErrorState message="Something broke" />)
    const alert = screen.getByRole('alert')
    expect(alert).toBeInTheDocument()
    expect(alert).toHaveTextContent('Something broke')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('calls onRetry when the retry button is clicked', () => {
    const onRetry = vi.fn()
    render(<ErrorState message="Network down" onRetry={onRetry} />)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
