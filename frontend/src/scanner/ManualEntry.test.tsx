import { render, screen, fireEvent } from '@testing-library/react'
import ManualEntry from './ManualEntry'
import { en } from '../i18n/en'

describe('ManualEntry', () => {
  it('renders input and submit button', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    expect(screen.getByLabelText(en.manualEntry.label)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.manualEntry.submitButton })).toBeInTheDocument()
  })

  it('rejects non-digit input and shows error', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'abc123' } })
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(en.manualEntry.errorNonDigits)
  })

  it('rejects wrong length and shows error', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: '123456789' } }) // 9 digits
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(en.manualEntry.errorLength)
  })

  it('accepts valid EAN-8 and calls onSubmit', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: '12345678' } }) // 8 digits
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    expect(onSubmit).toHaveBeenCalledWith('12345678')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('accepts valid EAN-13 and calls onSubmit', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: '4006381333931' } }) // 13 digits
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    expect(onSubmit).toHaveBeenCalledWith('4006381333931')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('accepts valid UPC-A (12 digits) and calls onSubmit', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: '123456789012' } }) // 12 digits
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    expect(onSubmit).toHaveBeenCalledWith('123456789012')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('clears error when user types again', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    expect(screen.getByRole('alert')).toBeInTheDocument()

    // Type again to clear error
    fireEvent.change(input, { target: { value: '12345678' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('disables submit button when input is empty', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const button = screen.getByRole('button', { name: en.manualEntry.submitButton })
    expect(button).toBeDisabled()
  })

  it('enables submit button when input has content', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: '123' } })

    const button = screen.getByRole('button', { name: en.manualEntry.submitButton })
    expect(button).not.toBeDisabled()
  })

  it('submits form when Enter is pressed in input', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: '12345678' } })

    // Pressing Enter in the input submits the form
    fireEvent.submit(input.closest('form')!)

    expect(onSubmit).toHaveBeenCalledWith('12345678')
  })

  it('enables button for whitespace-only input but shows error on submit', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const input = screen.getByLabelText(en.manualEntry.label) as HTMLInputElement
    fireEvent.change(input, { target: { value: '   ' } })

    // Button should be enabled (code.length > 0)
    const button = screen.getByRole('button', { name: en.manualEntry.submitButton })
    expect(button).not.toBeDisabled()

    // Submitting shows error and does not call onSubmit
    fireEvent.click(button)

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(en.manualEntry.errorNonDigits)
  })

  it('submit button has type=submit', () => {
    const onSubmit = vi.fn()
    render(<ManualEntry onSubmit={onSubmit} />)

    const button = screen.getByRole('button', { name: en.manualEntry.submitButton })
    expect(button).toHaveAttribute('type', 'submit')
  })
})
