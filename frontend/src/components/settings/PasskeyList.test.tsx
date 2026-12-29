import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import PasskeyList from './PasskeyList'
import * as webauthn from '../../auth/webauthn'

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

  it('renders empty state when no passkeys exist', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('No passkeys yet. Add one below.')).toBeInTheDocument()
    })
  })

  it('renders list of passkeys', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2024-01-01T00:00:00Z', lastUsedAt: null },
      {
        id: '2',
        label: 'MacBook',
        createdAt: '2024-01-02T00:00:00Z',
        lastUsedAt: '2024-01-15T00:00:00Z',
      },
    ])

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })
    expect(screen.getByText('MacBook')).toBeInTheDocument()
    expect(screen.getByText(/Created 1\/1\/2024/)).toBeInTheDocument()
    expect(screen.getByText(/Last used 1\/15\/2024/)).toBeInTheDocument()
  })

  it('shows error message when list fails to load', async () => {
    vi.mocked(webauthn.listPasskeys).mockRejectedValue(new Error('Failed to fetch'))

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to fetch')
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
      { id: '1', label: 'Old Name', createdAt: '2024-01-01T00:00:00Z', lastUsedAt: null },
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

  it('deletes a passkey', async () => {
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([
      { id: '1', label: 'iPhone', createdAt: '2024-01-01T00:00:00Z', lastUsedAt: null },
    ])
    vi.mocked(webauthn.deletePasskey).mockResolvedValue(undefined)

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    const deleteButton = screen.getByRole('button', { name: 'Delete' })
    fireEvent.click(deleteButton)

    await waitFor(() => {
      expect(webauthn.deletePasskey).toHaveBeenCalledWith('1')
    })

    // Should reload the list
    await waitFor(() => {
      expect(webauthn.listPasskeys).toHaveBeenCalledTimes(2)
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
      { id: '1', label: 'iPhone', createdAt: '2024-01-01T00:00:00Z', lastUsedAt: null },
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
      { id: '1', label: 'iPhone', createdAt: '2024-01-01T00:00:00Z', lastUsedAt: null },
    ])
    vi.mocked(webauthn.deletePasskey).mockRejectedValue(new Error('Delete failed'))

    render(<PasskeyList />)

    await waitFor(() => {
      expect(screen.getByText('iPhone')).toBeInTheDocument()
    })

    const deleteButton = screen.getByRole('button', { name: 'Delete' })
    fireEvent.click(deleteButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Delete failed')
    })
  })
})
