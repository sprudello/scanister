import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import DeleteAccount from './DeleteAccount'
import * as accountApi from '../api/account'
import { ApiError } from '../api/client'
import { en } from '../i18n/en'

vi.mock('../api/account')

describe('DeleteAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('disables confirm until the display name matches exactly', () => {
    render(<DeleteAccount displayName="Alice" onBack={vi.fn()} onDeleted={vi.fn()} />)

    const button = screen.getByRole('button', { name: en.deleteAccount.confirmButton })
    expect(button).toBeDisabled()

    fireEvent.change(screen.getByLabelText(en.deleteAccount.confirmLabel), {
      target: { value: 'alice' },
    })
    expect(button).toBeDisabled()

    fireEvent.change(screen.getByLabelText(en.deleteAccount.confirmLabel), {
      target: { value: 'Alice' },
    })
    expect(button).toBeEnabled()
  })

  it('calls onDeleted on success', async () => {
    vi.mocked(accountApi.deleteAccount).mockResolvedValue(undefined)
    const onDeleted = vi.fn()
    render(<DeleteAccount displayName="Alice" onBack={vi.fn()} onDeleted={onDeleted} />)

    fireEvent.change(screen.getByLabelText(en.deleteAccount.confirmLabel), {
      target: { value: 'Alice' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.deleteAccount.confirmButton }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(accountApi.deleteAccount).toHaveBeenCalledWith('Alice')
  })

  it('shows an error and stays on the page on failure', async () => {
    vi.mocked(accountApi.deleteAccount).mockRejectedValue(
      new ApiError(409, 'LAST_ADMIN', 'Cannot demote or disable the last active admin'),
    )
    const onDeleted = vi.fn()
    render(<DeleteAccount displayName="Admin" onBack={vi.fn()} onDeleted={onDeleted} />)

    fireEvent.change(screen.getByLabelText(en.deleteAccount.confirmLabel), {
      target: { value: 'Admin' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.deleteAccount.confirmButton }))

    expect(await screen.findByRole('alert')).toHaveTextContent(en.deleteAccount.lastAdminError)
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('disables the confirm button and shows deleting state while submitting', async () => {
    let resolveDelete: () => void = () => {}
    vi.mocked(accountApi.deleteAccount).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve
        }),
    )
    const onDeleted = vi.fn()
    render(<DeleteAccount displayName="Alice" onBack={vi.fn()} onDeleted={onDeleted} />)

    fireEvent.change(screen.getByLabelText(en.deleteAccount.confirmLabel), {
      target: { value: 'Alice' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.deleteAccount.confirmButton }))

    const deletingButton = await screen.findByRole('button', { name: en.deleteAccount.deleting })
    expect(deletingButton).toBeDisabled()
    expect(deletingButton).toHaveAttribute('aria-busy', 'true')

    // On success the component hands off to onDeleted (navigation) without resetting
    // `deleting`, so the button stays in its deleting state.
    resolveDelete()
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: en.deleteAccount.deleting })).toBeDisabled()
  })

  it('shows the server confirmation mismatch message', async () => {
    vi.mocked(accountApi.deleteAccount).mockRejectedValue(
      new ApiError(400, 'CONFIRMATION_MISMATCH', 'Display name does not match'),
    )
    render(<DeleteAccount displayName="Alice" onBack={vi.fn()} onDeleted={vi.fn()} />)

    fireEvent.change(screen.getByLabelText(en.deleteAccount.confirmLabel), {
      target: { value: 'Alice' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.deleteAccount.confirmButton }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Display name does not match')
  })

  it('shows the network error fallback on a network failure', async () => {
    vi.mocked(accountApi.deleteAccount).mockRejectedValue(new TypeError('Failed to fetch'))
    render(<DeleteAccount displayName="Alice" onBack={vi.fn()} onDeleted={vi.fn()} />)

    fireEvent.change(screen.getByLabelText(en.deleteAccount.confirmLabel), {
      target: { value: 'Alice' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.deleteAccount.confirmButton }))

    expect(await screen.findByRole('alert')).toHaveTextContent(en.common.networkError)
  })

  it('calls onBack from the back button', () => {
    const onBack = vi.fn()
    render(<DeleteAccount displayName="Alice" onBack={onBack} onDeleted={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: en.deleteAccount.back }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
