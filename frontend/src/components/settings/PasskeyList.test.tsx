import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import PasskeyList from './PasskeyList'
import * as webauthn from '../../auth/webauthn'
import { en } from '../../i18n/en'

vi.mock('../../auth/webauthn')

describe('PasskeyList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(webauthn.listPasskeys).mockReturnValue(new Promise(() => {}))
    render(<PasskeyList />)
    expect(screen.getByText('Loading passkeys…')).toBeInTheDocument()
  })

  it('renders the passkeys title as a level 1 heading', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: en.passkeys.title })).toBeInTheDocument()
    })
  })

  it('renders empty state when no passkeys exist', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('No passkeys yet. Add one below.')).toBeInTheDocument()
    })
  })

  it('renders list of passkeys with DD.MM.YYYY dates', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
      {
        id: '2',
        label: 'MacBook',
        createdAt: '2026-12-28T12:00:00Z',
        lastUsedAt: '2026-12-15T12:00:00Z',
      },
    ])

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })
    expect(screen.getByText('MacBook')).toBeInTheDocument()
    expect(screen.getByText(/Created 29\.12\.2026/)).toBeInTheDocument()
    expect(screen.getByText(/Last used 15\.12\.2026/)).toBeInTheDocument()
  })

  it('shows error message when list fails to load', async () => {
    vi.mocked(webauthn.listPasskeys).mockRejectedValue(new Error('Failed to fetch'))

    render(<PasskeyList />)

    await waitFor(() => {
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
      expect(alert).not.toHaveTextContent('Failed to fetch')
    })
  })

  it('adds a passkey with label', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])
    vi.mocked(webauthn.addPasskey).mockResolvedValue(undefined)

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByLabelText('Label (optional)')).toBeInTheDocument()
    })

    const labelInput = screen.getByLabelText('Label (optional)')
    fireEvent.change(labelInput, { target: { value: 'New Passkey' } })

    const addButton = screen.getByRole('button', { name: 'Add passkey' })
    fireEvent.click(addButton)

    await waitFor(() => {
      expect(webauthn.addPasskey).toHaveBeenCalledWith('New Passkey')
    })

    // Should reload the list
    await waitFor(() => {
      expect(webauthn.listPasskeys).toHaveBeenCalledTimes(2)
    })
  })

  it('adds a passkey without label', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])
    vi.mocked(webauthn.addPasskey).mockResolvedValue(undefined)

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add passkey' })).toBeInTheDocument()
    })

    const addButton = screen.getByRole('button', { name: 'Add passkey' })
    fireEvent.click(addButton)

    await waitFor(() => {
      expect(webauthn.addPasskey).toHaveBeenCalledWith(undefined)
    })
  })

  it('renames a passkey', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'Old Name', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
    ])
    vi.mocked(webauthn.renamePasskey).mockResolvedValue(undefined)

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('Old Name')).toBeInTheDocument()
    })

    const renameButton = screen.getByRole('button', { name: 'Rename' })
    fireEvent.click(renameButton)

    await waitFor(() => {
      expect(screen.getByDisplayValue('Old Name')).toBeInTheDocument()
    })

    const input = screen.getByDisplayValue('Old Name')
    fireEvent.change(input, { target: { value: 'New Name' } })

    const saveButton = screen.getByRole('button', { name: 'Save' })
    fireEvent.click(saveButton)

    await waitFor(() => {
      expect(webauthn.renamePasskey).toHaveBeenCalledWith('1', 'New Name')
    })

    // Should reload the list
    await waitFor(() => {
      expect(webauthn.listPasskeys).toHaveBeenCalledTimes(2)
    })
  })

  it('sole passkey: shows delete hint and disables Delete without calling deletePasskey', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
    ])

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    expect(
      screen.getByText(
        'You need at least one passkey. Add another passkey before deleting this one.',
      ),
    ).toBeInTheDocument()

    const deleteButton = screen.getByRole('button', { name: 'Delete' })
    expect(deleteButton).toBeDisabled()

    fireEvent.click(deleteButton)

    // No confirmation flow and no API call for the only passkey.
    expect(screen.queryByRole('button', { name: 'Confirm delete' })).not.toBeInTheDocument()
    expect(webauthn.deletePasskey).not.toHaveBeenCalled()
  })

  it('deletes a passkey after confirmation when multiple passkeys exist', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
      { id: '2', label: 'MacBook', createdAt: '2026-12-28T12:00:00Z', lastUsedAt: null },
    ])
    vi.mocked(webauthn.deletePasskey).mockResolvedValue(undefined)

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    // No hint when more than one passkey exists.
    expect(
      screen.queryByText(
        'You need at least one passkey. Add another passkey before deleting this one.',
      ),
    ).not.toBeInTheDocument()

    const firstCard = screen.getByText('iPhone').closest('li')!
    const deleteButton = within(firstCard).getByRole('button', { name: 'Delete' })
    expect(deleteButton).toBeEnabled()
    fireEvent.click(deleteButton)

    // First click only arms the confirmation; no API call yet.
    expect(webauthn.deletePasskey).not.toHaveBeenCalled()

    const confirmButton = within(firstCard).getByRole('button', { name: 'Confirm delete' })
    expect(confirmButton.className).toContain('bg-red-600')
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(webauthn.deletePasskey).toHaveBeenCalledWith('1')
    })

    // Should reload the list
    await waitFor(() => {
      expect(webauthn.listPasskeys).toHaveBeenCalledTimes(2)
    })
  })

  it('cancel clears the pending delete and never calls deletePasskey', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
      { id: '2', label: 'MacBook', createdAt: '2026-12-28T12:00:00Z', lastUsedAt: null },
    ])

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    const firstCard = screen.getByText('iPhone').closest('li')!
    fireEvent.click(within(firstCard).getByRole('button', { name: 'Delete' }))

    const cancelButton = within(firstCard).getByRole('button', { name: 'Cancel' })
    fireEvent.click(cancelButton)

    // Confirmation UI is gone and the plain Delete button is back.
    expect(
      within(firstCard).queryByRole('button', { name: 'Confirm delete' }),
    ).not.toBeInTheDocument()
    expect(within(firstCard).getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(webauthn.deletePasskey).not.toHaveBeenCalled()
  })

  it('shows a clear message when the server rejects deleting the only passkey', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
      { id: '2', label: 'MacBook', createdAt: '2026-12-28T12:00:00Z', lastUsedAt: null },
    ])
    vi.mocked(webauthn.deletePasskey).mockRejectedValue(
      new Error('Cannot delete your only passkey'),
    )

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    const firstCard = screen.getByText('iPhone').closest('li')!
    fireEvent.click(within(firstCard).getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(firstCard).getByRole('button', { name: 'Confirm delete' }))

    await waitFor(() => {
      expect(webauthn.deletePasskey).toHaveBeenCalledWith('1')
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You cannot delete your only passkey. Add another passkey first.',
      )
    })
  })

  it('shows error when add fails', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])
    vi.mocked(webauthn.addPasskey).mockRejectedValue(new Error('Add failed'))

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add passkey' })).toBeInTheDocument()
    })

    const addButton = screen.getByRole('button', { name: 'Add passkey' })
    fireEvent.click(addButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Add failed')
    })
  })

  it('shows error when rename fails', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
    ])
    vi.mocked(webauthn.renamePasskey).mockRejectedValue(new Error('Rename failed'))

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    const renameButton = screen.getByRole('button', { name: 'Rename' })
    fireEvent.click(renameButton)

    await waitFor(() => {
      expect(screen.getByDisplayValue('iPhone')).toBeInTheDocument()
    })

    const saveButton = screen.getByRole('button', { name: 'Save' })
    fireEvent.click(saveButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Rename failed')
    })
  })

  it('shows error when delete fails', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2026-12-29T12:00:00Z', lastUsedAt: null },
      { id: '2', label: 'MacBook', createdAt: '2026-12-28T12:00:00Z', lastUsedAt: null },
    ])
    vi.mocked(webauthn.deletePasskey).mockRejectedValue(new Error('Delete failed'))

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    const firstCard = screen.getByText('iPhone').closest('li')!
    fireEvent.click(within(firstCard).getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(firstCard).getByRole('button', { name: 'Confirm delete' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Delete failed')
    })
  })
})
