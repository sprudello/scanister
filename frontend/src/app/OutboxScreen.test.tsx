import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import OutboxScreen from './OutboxScreen'
import * as Outbox from '../offline/Outbox'

vi.mock('../offline/Outbox')

describe('OutboxScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', async () => {
    vi.mocked(Outbox.listOutboxItems).mockImplementation(() => new Promise(() => {}))
    render(<OutboxScreen />)
    expect(screen.getByText('Loading waiting items…')).toBeInTheDocument()
  })

  it('shows back button in loading state when onBack provided', async () => {
    vi.mocked(Outbox.listOutboxItems).mockImplementation(() => new Promise(() => {}))
    const onBackMock = vi.fn()

    render(<OutboxScreen onBack={onBackMock} />)

    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
  })

  it('shows empty state when no items', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    render(<OutboxScreen />)
    await waitFor(() => {
      expect(screen.getByText('Nothing is waiting to sync.')).toBeInTheDocument()
    })
  })

  it('renders outbox items with name, type and scan time', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'CREATE_FIND',
        status: 'pending',
        name: 'Test find',
        scanTime: '2026-12-30T12:00:00Z',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Test find')).toBeInTheDocument()
    })
    expect(screen.getByText('Find')).toBeInTheDocument()
    expect(screen.getByText(/Scanned/)).toBeInTheDocument()
  })

  it('shows friendly error message for failed items', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'CREATE_BRAND',
        status: 'failed',
        error: 'DUPLICATE_BRAND',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('This brand already exists.')).toBeInTheDocument()
    })
    // Should not show raw error code.
    expect(screen.queryByText('DUPLICATE_BRAND')).not.toBeInTheDocument()
  })

  it('shows status labels', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
      { clientMutationId: 'm2', type: 'CREATE_FLAVOUR', status: 'sending', sequence: 2 },
      { clientMutationId: 'm3', type: 'CREATE_EDITION', status: 'failed', sequence: 3 },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Waiting')).toBeInTheDocument()
    })
    expect(screen.getByText('Sending…')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
  })

  it('calls retryOutboxItem and flushOutbox on retry button click', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'failed', sequence: 1 },
    ])

    const retryMock = vi.fn(async () => {})
    const flushMock = vi.fn(async () => ({ applied: 1, replayed: 0, pending: 0, failed: 0 }))
    const onSyncedMock = vi.fn()

    vi.mocked(Outbox.retryOutboxItem).mockImplementation(retryMock)
    vi.mocked(Outbox.flushOutbox).mockImplementation(flushMock)

    render(<OutboxScreen onSynced={onSyncedMock} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(retryMock).toHaveBeenCalledWith('m1')
      expect(flushMock).toHaveBeenCalledWith({ force: true })
      expect(onSyncedMock).toHaveBeenCalled()
    })
  })

  it('calls flushOutbox on sync all button click', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])

    const flushMock = vi.fn(async () => ({ applied: 1, replayed: 0, pending: 0, failed: 0 }))
    const onSyncedMock = vi.fn()

    vi.mocked(Outbox.flushOutbox).mockImplementation(flushMock)

    render(<OutboxScreen onSynced={onSyncedMock} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sync waiting items' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Sync waiting items' }))

    await waitFor(() => {
      expect(flushMock).toHaveBeenCalledWith({ force: true })
      expect(onSyncedMock).toHaveBeenCalled()
    })
  })

  it('shows error state when load fails', async () => {
    vi.mocked(Outbox.listOutboxItems).mockRejectedValue(new Error('Load failed'))

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Could not load waiting items.')).toBeInTheDocument()
  })

  it('shows back button in error state when onBack provided', async () => {
    vi.mocked(Outbox.listOutboxItems).mockRejectedValue(new Error('Load failed'))
    const onBackMock = vi.fn()

    render(<OutboxScreen onBack={onBackMock} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
  })

  it('retries loading when error state retry button is clicked', async () => {
    vi.mocked(Outbox.listOutboxItems).mockRejectedValueOnce(new Error('Load failed'))

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    // After error, change mock to succeed.
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])

    const retryButton = screen.getByRole('button', { name: /retry/i })
    fireEvent.click(retryButton)

    await waitFor(() => {
      expect(screen.getByText('Nothing is waiting to sync.')).toBeInTheDocument()
    })
  })

  it('disables buttons while busy', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])

    vi.mocked(Outbox.flushOutbox).mockImplementation(() => new Promise(() => {}))

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sync waiting items' })).toBeInTheDocument()
    })

    const syncButton = screen.getByRole('button', { name: 'Sync waiting items' })
    fireEvent.click(syncButton)

    await waitFor(() => {
      expect(syncButton).toBeDisabled()
    })
  })

  it('calls onBack when back button is clicked', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    const onBackMock = vi.fn()

    render(<OutboxScreen onBack={onBackMock} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onBackMock).toHaveBeenCalled()
  })

  it('shows delete button for each item and confirms deletion', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
      { clientMutationId: 'm2', type: 'CREATE_FLAVOUR', status: 'failed', sequence: 2 },
    ])

    vi.mocked(Outbox.removeOutboxItem).mockResolvedValue(undefined)

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Delete / })).toHaveLength(2)
    })

    // Click delete on first item
    const deleteButtons = screen.getAllByRole('button', { name: /^Delete / })
    fireEvent.click(deleteButtons[0])

    await waitFor(() => {
      expect(screen.getByText(/Delete this item/)).toBeInTheDocument()
    })

    // Confirm deletion
    const confirmButton = screen.getByRole('button', { name: 'Confirm Delete' })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(Outbox.removeOutboxItem).toHaveBeenCalledWith('m1')
    })
  })

  it('cancels delete confirmation without calling removeOutboxItem', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Delete / })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /^Delete / }))

    await waitFor(() => {
      expect(screen.getByText(/Delete this item/)).toBeInTheDocument()
    })

    const cancelButton = screen.getByRole('button', { name: 'Cancel' })
    fireEvent.click(cancelButton)

    await waitFor(() => {
      expect(screen.queryByText(/Delete this item/)).not.toBeInTheDocument()
    })

    expect(Outbox.removeOutboxItem).not.toHaveBeenCalled()
  })

  it('shows error state when delete fails', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])

    vi.mocked(Outbox.removeOutboxItem).mockRejectedValue(new Error('Delete failed'))

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Delete / })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /^Delete / }))

    await waitFor(() => {
      expect(screen.getByText(/Delete this item/)).toBeInTheDocument()
    })

    const confirmButton = screen.getByRole('button', { name: 'Confirm Delete' })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(screen.getByText('Could not delete this item.')).toBeInTheDocument()
  })

  it('shows retry button only for first failed item', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'failed', sequence: 1 },
      { clientMutationId: 'm2', type: 'CREATE_FLAVOUR', status: 'failed', sequence: 2 },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    })

    // Only one retry button should exist (for first failed item)
    const retryButtons = screen.getAllByRole('button', { name: 'Retry' })
    expect(retryButtons).toHaveLength(1)

    // Second failed item should show hint text
    expect(screen.getByText(/Retry or delete the earlier failed item first/)).toBeInTheDocument()
  })

  it('shows retry button for second failed item after deleting first', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'failed', sequence: 1 },
      { clientMutationId: 'm2', type: 'CREATE_FLAVOUR', status: 'failed', sequence: 2 },
    ])

    vi.mocked(Outbox.removeOutboxItem).mockResolvedValue(undefined)

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Delete / })).toHaveLength(2)
    })

    // Delete first failed item
    const deleteButtons = screen.getAllByRole('button', { name: /^Delete / })
    fireEvent.click(deleteButtons[0])

    await waitFor(() => {
      expect(screen.getByText(/Delete this item/)).toBeInTheDocument()
    })

    const confirmButton = screen.getByRole('button', { name: 'Confirm Delete' })
    fireEvent.click(confirmButton)

    // After deletion, list reloads with only second item
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm2', type: 'CREATE_FLAVOUR', status: 'failed', sequence: 2 },
    ])

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    })

    // Now second item should have retry button (it's now first failed)
    const retryButtons = screen.getAllByRole('button', { name: 'Retry' })
    expect(retryButtons).toHaveLength(1)
  })

  it('shows friendly error for pending items with network error', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'CREATE_BRAND',
        status: 'pending',
        error: 'NETWORK_ERROR',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Offline — will retry when online.')).toBeInTheDocument()
    })

    // Should not show raw error code
    expect(screen.queryByText('NETWORK_ERROR')).not.toBeInTheDocument()
  })

  it('formats scan time using shared formatDate helper', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'CREATE_FIND',
        status: 'pending',
        name: 'Test find',
        scanTime: '2026-12-30T12:00:00Z',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Test find')).toBeInTheDocument()
    })

    // Should show formatted date (DD.MM.YYYY), not raw ISO string
    const scanTimeElement = screen.getByText(/Scanned/)
    expect(scanTimeElement).toBeInTheDocument()
    expect(scanTimeElement.textContent).toMatch(/\d{2}\.\d{2}\.\d{4}/)
  })

  it('renders CREATE_EDITION_FIND with label and scan time', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'CREATE_EDITION_FIND',
        status: 'pending',
        name: 'Test edition find',
        scanTime: '2026-12-30T12:00:00Z',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Test edition find')).toBeInTheDocument()
    })

    // Type label from i18n
    expect(screen.getByText('New edition and find')).toBeInTheDocument()

    // Scan time displayed (not Created)
    const scanTimeElement = screen.getByText(/Scanned/)
    expect(scanTimeElement).toBeInTheDocument()
    expect(scanTimeElement.textContent).toMatch(/\d{2}\.\d{2}\.\d{4}/)

    // Delete button accessible name includes the type label
    expect(screen.getByRole('button', { name: /Delete Test edition find/ })).toBeInTheDocument()
  })

  it('formats createdAt when scanTime is not present', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'CREATE_BRAND',
        status: 'pending',
        name: 'Test brand',
        createdAt: '2026-12-30T12:00:00Z',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Test brand')).toBeInTheDocument()
    })

    // Non-find mutation shows "Created" label, not "Scanned".
    const createdElement = screen.getByText(/Created/)
    expect(createdElement).toBeInTheDocument()
    expect(createdElement.textContent).toMatch(/\d{2}\.\d{2}\.\d{4}/)
    expect(screen.queryByText(/Scanned/)).not.toBeInTheDocument()
  })

  it('shows neither Scanned nor Created when no dates are present', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'CREATE_BRAND',
        status: 'pending',
        name: 'Test brand',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Test brand')).toBeInTheDocument()
    })

    expect(screen.queryByText(/Scanned/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Created/)).not.toBeInTheDocument()
  })

  it('renders REASSIGN_EAN with label and created time', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'REASSIGN_EAN',
        status: 'pending',
        createdAt: '2026-12-30T12:00:00Z',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    // The item name and the type label are both 'Correct barcode' (the item
    // has no name, so the heading falls back to the type label); assert that
    // BOTH lines render.
    await waitFor(() => {
      expect(screen.getAllByText('Correct barcode')).toHaveLength(2)
    })

    // Non-find mutation shows "Created" label, not "Scanned".
    const createdElement = screen.getByText(/Created/)
    expect(createdElement).toBeInTheDocument()
    expect(createdElement.textContent).toMatch(/\d{2}\.\d{2}\.\d{4}/)
    expect(screen.queryByText(/Scanned/)).not.toBeInTheDocument()
  })

  it('renders ADD_EDITION_PHOTO with label and created time', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      {
        clientMutationId: 'm1',
        type: 'ADD_EDITION_PHOTO',
        status: 'pending',
        name: 'Add photo to edition',
        createdAt: '2026-12-30T12:00:00Z',
        sequence: 1,
      },
    ])

    render(<OutboxScreen />)

    await waitFor(() => {
      expect(screen.getByText('Add photo to edition')).toBeInTheDocument()
    })

    // Type label from i18n
    expect(screen.getByText('Add photo')).toBeInTheDocument()

    // Non-find mutation shows "Created" label, not "Scanned".
    const createdElement = screen.getByText(/Created/)
    expect(createdElement).toBeInTheDocument()
    expect(createdElement.textContent).toMatch(/\d{2}\.\d{2}\.\d{4}/)
    expect(screen.queryByText(/Scanned/)).not.toBeInTheDocument()

    // Delete button accessible name includes the item name.
    expect(screen.getByRole('button', { name: /Delete Add photo to edition/ })).toBeInTheDocument()
  })
})
