import { fireEvent, render, screen } from '@testing-library/react'
import ManualEntry from '../scanner/ManualEntry'
import NameEditor from '../catalog/NameEditor'
import DeleteAccount from '../account/DeleteAccount'
import CapturePhoto from '../photos/CapturePhoto'
import { en } from '../i18n/en'

vi.mock('../api/account')

describe('E9-S2 input polish', () => {
  it('ManualEntry input is 16px and keeps the global focus-visible outline', () => {
    render(<ManualEntry onSubmit={vi.fn()} />)
    const input = screen.getByLabelText(en.manualEntry.label)
    expect(input).toHaveClass('text-base', 'min-h-11')
    expect(input).not.toHaveClass('outline-none')
  })

  it('NameEditor input is a 44px, 16px field', async () => {
    render(
      <NameEditor
        currentName="Summer Edition"
        onSave={vi.fn().mockResolvedValue(undefined)}
        onSaved={vi.fn()}
        inputId="name-editor-test"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: en.corrections.editName }))
    const input = await screen.findByLabelText(en.corrections.newNameLabel)
    expect(input).toHaveClass('text-base', 'min-h-11')
  })

  it('CapturePhoto choose label is 44px with an accent-text focus ring', () => {
    render(<CapturePhoto onConfirm={vi.fn()} />)
    const label = screen.getByText(en.photoCapture.chooseButton).closest('label')
    expect(label).toHaveClass(
      'min-h-11',
      'focus-within:ring-accent-text',
      'focus-within:ring-offset-2',
    )
    expect(label).not.toHaveClass('focus-within:ring-accent')
  })

  it('DeleteAccount confirmation input is 16px and 44px tall', () => {
    render(<DeleteAccount displayName="Alice" onBack={vi.fn()} onDeleted={vi.fn()} />)
    const input = screen.getByLabelText(en.deleteAccount.confirmLabel)
    expect(input).toHaveClass('text-base', 'min-h-11')
  })
})
