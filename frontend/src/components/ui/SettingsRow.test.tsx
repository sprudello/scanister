import { fireEvent, render, screen } from '@testing-library/react'
import SettingsRow from './SettingsRow'

describe('SettingsRow', () => {
  it('renders the label and has a 44px minimum height', () => {
    render(<SettingsRow label="Appearance" onClick={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Appearance' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button.className).toContain('min-h-11')
    expect(button.className).toContain('w-full')
  })

  it('renders optional description and value', () => {
    render(
      <SettingsRow
        label="Appearance"
        description="Choose a theme"
        value="Dark"
        onClick={vi.fn()}
      />,
    )
    expect(screen.getByText('Appearance')).toBeInTheDocument()
    expect(screen.getByText('Choose a theme')).toBeInTheDocument()
    expect(screen.getByText('Dark')).toBeInTheDocument()
  })

  it('does not render description or value when omitted', () => {
    const { container } = render(<SettingsRow label="Appearance" onClick={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Appearance' })).toBeInTheDocument()
    expect(container.textContent).toBe('Appearance')
  })

  it('shows an aria-hidden chevron only when chevron is true', () => {
    const { container, rerender } = render(
      <SettingsRow label="Appearance" onClick={vi.fn()} chevron />,
    )
    const chevron = container.querySelector('[aria-hidden="true"]')
    expect(chevron).not.toBeNull()
    expect(chevron).toHaveTextContent('›')

    rerender(<SettingsRow label="Appearance" onClick={vi.fn()} />)
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull()
    expect(screen.queryByText('›')).not.toBeInTheDocument()
  })

  it('applies the danger tone to the label', () => {
    render(<SettingsRow label="Delete account" onClick={vi.fn()} danger />)
    expect(screen.getByText('Delete account').className).toContain('text-danger')
  })

  it('does not apply the danger tone by default', () => {
    render(<SettingsRow label="Appearance" onClick={vi.fn()} />)
    expect(screen.getByText('Appearance').className).not.toContain('text-danger')
  })

  it('calls onClick when clicked', () => {
    const onClick = vi.fn()
    render(<SettingsRow label="Appearance" onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('has an accessible name containing the label and value', () => {
    render(<SettingsRow label="Appearance" value="Dark" onClick={vi.fn()} />)
    expect(screen.getByRole('button', { name: /Appearance\s+Dark/ })).toBeInTheDocument()
  })

  it('separates label, description and value with whitespace in the accessible name', () => {
    render(
      <SettingsRow
        label="Appearance"
        description="Choose a theme"
        value="Dark"
        onClick={vi.fn()}
      />,
    )
    expect(
      screen.getByRole('button', { name: /Appearance\s+Choose a theme\s+Dark/ }),
    ).toBeInTheDocument()
  })

  it('passes through testId as data-testid', () => {
    render(<SettingsRow label="Appearance" onClick={vi.fn()} testId="settings-appearance" />)
    expect(screen.getByTestId('settings-appearance')).toBeInTheDocument()
  })
})
