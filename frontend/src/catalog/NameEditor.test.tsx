import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import NameEditor from './NameEditor'
import { ApiError } from '../api/client'
import { notifyCatalogueMutation } from '../offline/SyncManager'

vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))

describe('NameEditor', () => {
  it('renders Edit name button initially', () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    expect(screen.getByRole('button', { name: 'Edit name' })).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('opens form prefilled with currentName when Edit name is clicked', () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    expect(screen.getByLabelText('New name')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Red Bull')).toBeInTheDocument()
  })

  it('validates empty name without calling onSave and shows nameRequired error', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Please enter a name.')
    })
    expect(onSave).not.toHaveBeenCalled()
  })

  it('calls onSave with trimmed value, closes form, and calls onSaved on successful save', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    fireEvent.change(input, { target: { value: '  Updated Name  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('Updated Name')
    })
    expect(onSaved).toHaveBeenCalledTimes(1)
    // Successful save triggers a catalogue sync.
    expect(notifyCatalogueMutation).toHaveBeenCalledTimes(1)
    // Form should be closed (Edit name button visible again)
    expect(screen.getByRole('button', { name: 'Edit name' })).toBeInTheDocument()
  })

  it('shows ApiError message when save fails with ApiError', async () => {
    const onSave = vi.fn().mockRejectedValue(new ApiError(400, 'VALIDATION_ERROR', 'Name too long'))
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    fireEvent.change(input, { target: { value: 'Test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Name too long')
    })
    expect(onSaved).not.toHaveBeenCalled()
    // Failed save must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('shows generic saveFailed message when save fails with non-ApiError', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Network error'))
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    fireEvent.change(input, { target: { value: 'Test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Could not save the new name.')
    })
    expect(onSaved).not.toHaveBeenCalled()
    // Failed save must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('cancel closes form and resets input to currentName', () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    fireEvent.change(input, { target: { value: 'Changed' } })

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    // Form should be closed
    expect(screen.getByRole('button', { name: 'Edit name' })).toBeInTheDocument()

    // Reopen to verify input was reset
    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))
    expect(screen.getByDisplayValue('Red Bull')).toBeInTheDocument()
  })

  it('disables save and cancel buttons during save (loading state)', async () => {
    let resolveSave: (() => void) | undefined
    const onSave = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve
        }),
    )
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    fireEvent.change(input, { target: { value: 'Test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    // During save, buttons should be disabled and show "Saving…"
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    })
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    // Resolve the save
    resolveSave?.()
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1)
    })
  })

  it('rejects names longer than 120 code points with nameTooLong error', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    // 121 characters (all ASCII, so code points == UTF-16 length)
    const tooLong = 'a'.repeat(121)
    fireEvent.change(input, { target: { value: tooLong } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Name must be at most 120 characters.')
    })
    expect(onSave).not.toHaveBeenCalled()
  })

  it('allows astral characters (surrogate pairs) up to 120 code points', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const onSaved = vi.fn()

    render(<NameEditor currentName="Red Bull" onSave={onSave} onSaved={onSaved} inputId="name" />)

    fireEvent.click(screen.getByRole('button', { name: 'Edit name' }))

    const input = screen.getByLabelText('New name')
    // 120 emoji (each is 2 UTF-16 code units but 1 code point)
    const astralName = '🎉'.repeat(120)
    fireEvent.change(input, { target: { value: astralName } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(astralName)
    })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })
})
