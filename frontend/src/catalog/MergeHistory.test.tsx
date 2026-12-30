import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import MergeHistory from './MergeHistory'
import * as catalogApi from '../api/catalog'
import type { MergeRecord } from '../api/catalog'
import { ApiError } from '../api/client'
import { notifyCatalogueMutation } from '../offline/SyncManager'

vi.mock('../api/catalog')
vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))

function makeMerge(overrides: Partial<MergeRecord> & { id: string }): MergeRecord {
  return {
    sourceEditionId: 'e1',
    sourceEditionName: '330ml',
    targetEditionId: 'e2',
    targetEditionName: '500ml',
    canonicalEditionId: 'e2',
    mergedBy: 'u1',
    mergedByName: 'Alice',
    mergedAt: '2026-09-01T12:00:00.000Z',
    undoneAt: null,
    ...overrides,
  }
}

describe('MergeHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getMerges).mockReturnValue(new Promise(() => {}))
    render(<MergeHistory editionId="e1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading merge history…')
  })

  it('renders relevant merges and excludes unrelated ones', async () => {
    const merges = [
      makeMerge({ id: 'm1' }), // source e1 -> target e2 (relevant)
      makeMerge({
        id: 'm2',
        sourceEditionId: 'e3',
        sourceEditionName: '1L',
        targetEditionId: 'e4',
        targetEditionName: '0.5L',
        canonicalEditionId: 'e4',
      }), // unrelated
    ]
    vi.mocked(catalogApi.getMerges).mockResolvedValue(merges)

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('330ml')).toBeInTheDocument()
    })
    expect(screen.queryByText('1L')).not.toBeInTheDocument()
  })

  it('includes merges where the edition is the canonical target', async () => {
    const merges = [
      makeMerge({
        id: 'm1',
        sourceEditionId: 'e5',
        targetEditionId: 'e6',
        canonicalEditionId: 'e1',
      }),
    ]
    vi.mocked(catalogApi.getMerges).mockResolvedValue(merges)

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })
  })

  it('preserves server order (newest first)', async () => {
    const merges = [
      makeMerge({ id: 'm1', sourceEditionName: 'Newest' }),
      makeMerge({ id: 'm2', sourceEditionName: 'Older' }),
    ]
    vi.mocked(catalogApi.getMerges).mockResolvedValue(merges)

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Newest')).toBeInTheDocument()
    })

    const listItems = screen.getAllByRole('listitem')
    expect(listItems).toHaveLength(2)
    expect(listItems[0]).toHaveTextContent('Newest')
    expect(listItems[1]).toHaveTextContent('Older')
  })

  it('formats merged-by name and date', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({ id: 'm1', mergedByName: 'Bob', mergedAt: '2026-09-01T12:00:00.000Z' }),
    ])

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Merged by Bob on 01.09.2026')).toBeInTheDocument()
    })
  })

  it('shows Active label for active merges and undone date for undone ones', async () => {
    const merges = [
      makeMerge({ id: 'm1' }), // active, relevant to e1 (source)
      makeMerge({
        id: 'm2',
        sourceEditionId: 'e1',
        sourceEditionName: '330ml',
        targetEditionId: 'e8',
        targetEditionName: '0.5L',
        canonicalEditionId: 'e8',
        undoneAt: '2026-09-05T12:00:00.000Z',
      }), // undone, relevant to e1 (source)
    ]
    vi.mocked(catalogApi.getMerges).mockResolvedValue(merges)

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Active')).toBeInTheDocument()
      expect(screen.getByText('Undone on 05.09.2026')).toBeInTheDocument()
    })
  })

  it('shows the flavour name for a Standard source and target edition', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({
        id: 'm1',
        sourceEditionName: '330ml',
        sourceEditionType: 'STANDARD',
        targetEditionName: '500ml',
        targetEditionType: 'STANDARD',
      }),
    ])

    render(<MergeHistory editionId="e1" flavourName="Original" />)

    // The row renders source and target as separate spans, so query the row via
    // its accessible aria-label instead of a single combined text node.
    const row = await screen.findByLabelText('Original merged into Original')
    expect(row).toHaveTextContent('Original → Original')
    expect(screen.queryByText('330ml')).not.toBeInTheDocument()
    expect(screen.queryByText('500ml')).not.toBeInTheDocument()
  })

  it('shows its own name for a Special source and target edition', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({
        id: 'm1',
        sourceEditionName: '330ml',
        sourceEditionType: 'SPECIAL',
        targetEditionName: '500ml',
        targetEditionType: 'SPECIAL',
      }),
    ])

    render(<MergeHistory editionId="e1" flavourName="Original" />)

    // Special editions keep their own names; query the row via its aria-label.
    const row = await screen.findByLabelText('330ml merged into 500ml')
    expect(row).toHaveTextContent('330ml → 500ml')
  })

  it('uses display names in the undo aria label', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({
        id: 'm1',
        sourceEditionName: '330ml',
        sourceEditionType: 'STANDARD',
        targetEditionName: '500ml',
        targetEditionType: 'SPECIAL',
        undoable: true,
      }),
    ])

    render(<MergeHistory editionId="e1" flavourName="Original" />)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Undo merge: Original into 500ml' }),
      ).toBeInTheDocument()
    })
  })

  it('uses display names in the confirm-undo aria label', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({
        id: 'm1',
        sourceEditionName: '330ml',
        sourceEditionType: 'SPECIAL',
        targetEditionName: '500ml',
        targetEditionType: 'STANDARD',
        undoable: true,
      }),
    ])

    render(<MergeHistory editionId="e1" flavourName="Original" />)

    const undoButton = await screen.findByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButton)

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Confirm undo: 330ml into Original' }),
      ).toBeInTheDocument()
    })
  })

  it('falls back to raw names for a Standard edition without flavourName', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({
        id: 'm1',
        sourceEditionName: '330ml',
        sourceEditionType: 'STANDARD',
        targetEditionName: '500ml',
        targetEditionType: 'STANDARD',
      }),
    ])

    render(<MergeHistory editionId="e1" />)

    // Without a flavourName the raw names are shown (acceptable fallback);
    // query the row via its aria-label since the text is split across spans.
    const row = await screen.findByLabelText('330ml merged into 500ml')
    expect(row).toHaveTextContent('330ml → 500ml')
  })

  it('shows empty state when no merges exist', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([])

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('No merges recorded for this edition yet.')).toBeInTheDocument()
    })
  })

  it('shows empty state when all merges are unrelated', async () => {
    const merges = [
      makeMerge({
        id: 'm1',
        sourceEditionId: 'e3',
        sourceEditionName: '1L',
        targetEditionId: 'e4',
        targetEditionName: '0.5L',
        canonicalEditionId: 'e4',
      }),
    ]
    vi.mocked(catalogApi.getMerges).mockResolvedValue(merges)

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('No merges recorded for this edition yet.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getMerges).mockRejectedValue(new Error('Network down'))

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Could not load merge history.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('retry calls API again and shows loading then success', async () => {
    vi.mocked(catalogApi.getMerges).mockRejectedValueOnce(new Error('Network down'))

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    })

    vi.mocked(catalogApi.getMerges).mockResolvedValueOnce([makeMerge({ id: 'm1' })])

    const retryButton = screen.getByRole('button', { name: 'Retry' })
    retryButton.click()

    // Should show loading again
    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })

    // Then should show the list
    await waitFor(() => {
      expect(screen.getByText('330ml')).toBeInTheDocument()
    })
  })

  it('refetches when refreshKey changes', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([])

    const { rerender } = render(<MergeHistory editionId="e1" refreshKey={0} />)

    await waitFor(() => {
      expect(catalogApi.getMerges).toHaveBeenCalledTimes(1)
    })

    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1' })])

    rerender(<MergeHistory editionId="e1" refreshKey={1} />)

    await waitFor(() => {
      expect(catalogApi.getMerges).toHaveBeenCalledTimes(2)
    })
  })

  it('shows Undo button for undoable active merges', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Undo merge: / })).toBeInTheDocument()
    })
  })

  it('shows inline confirmation when Undo is clicked', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])

    render(<MergeHistory editionId="e1" />)

    const undoButton = await screen.findByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButton)

    await waitFor(() => {
      expect(screen.getByText(/Undo this merge\?/)).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('Cancel hides confirmation without calling undoMerge', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])

    render(<MergeHistory editionId="e1" />)

    const undoButton = await screen.findByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButton)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    })

    const cancelButton = screen.getByRole('button', { name: 'Cancel' })
    fireEvent.click(cancelButton)

    await waitFor(() => {
      expect(screen.queryByText(/Undo this merge\?/)).not.toBeInTheDocument()
    })
    expect(catalogApi.undoMerge).not.toHaveBeenCalled()
  })

  it('Confirm calls undoMerge, shows undoing state, calls onUndone and reloads list', async () => {
    const onUndone = vi.fn()
    let resolveUndo: (() => void) | undefined
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])
    vi.mocked(catalogApi.undoMerge).mockReturnValue(
      new Promise((resolve) => {
        resolveUndo = () => resolve(makeMerge({ id: 'm1', undoneAt: '2026-09-02T12:00:00.000Z' }))
      }),
    )

    render(<MergeHistory editionId="e1" onUndone={onUndone} />)

    const undoButton = await screen.findByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButton)

    const confirmButton = await screen.findByRole('button', { name: /^Confirm undo: / })
    fireEvent.click(confirmButton)

    // Should show undoing state
    await waitFor(() => {
      expect(screen.getByText('Undoing…')).toBeInTheDocument()
    })

    resolveUndo?.()

    // The list reloads on its own (getMerges called again).
    await waitFor(() => {
      expect(catalogApi.getMerges).toHaveBeenCalledTimes(2)
    })

    await waitFor(() => {
      expect(catalogApi.undoMerge).toHaveBeenCalledWith('m1')
      expect(onUndone).toHaveBeenCalled()
    })
    // Successful undo triggers a catalogue sync exactly once.
    expect(notifyCatalogueMutation).toHaveBeenCalledTimes(1)
  })

  it('shows hint for non-undoable active merges', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: false })])

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(
        screen.getByText('Only the latest active merge in a chain can be undone.'),
      ).toBeInTheDocument()
    })
    // No Undo button at all for non-undoable rows.
    expect(screen.queryByRole('button', { name: /^Undo merge: / })).not.toBeInTheDocument()
  })

  it('shows hint when undoable is missing from the record', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1' })])

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(
        screen.getByText('Only the latest active merge in a chain can be undone.'),
      ).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: /^Undo merge: / })).not.toBeInTheDocument()
  })

  it('shows server ApiError message when undo fails', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])
    vi.mocked(catalogApi.undoMerge).mockRejectedValue(
      new ApiError(409, 'MERGE_NOT_LATEST', 'This merge is not the latest'),
    )

    render(<MergeHistory editionId="e1" />)

    const undoButton = await screen.findByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButton)

    const confirmButton = await screen.findByRole('button', { name: /^Confirm undo: / })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('This merge is not the latest')).toBeInTheDocument()
    // Failed undo must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('shows generic error fallback when undo fails without a message', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])
    vi.mocked(catalogApi.undoMerge).mockRejectedValue(new Error(''))

    render(<MergeHistory editionId="e1" />)

    const undoButton = await screen.findByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButton)

    const confirmButton = await screen.findByRole('button', { name: /^Confirm undo: / })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(screen.getByText('Could not undo the merge. Please try again.')).toBeInTheDocument()
    })
    // Failed undo must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('shows generic error fallback when a non-ApiError is thrown', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])
    vi.mocked(catalogApi.undoMerge).mockRejectedValue(new Error('Server exploded'))

    render(<MergeHistory editionId="e1" />)

    const undoButton = await screen.findByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButton)

    const confirmButton = await screen.findByRole('button', { name: /^Confirm undo: / })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(screen.getByText('Could not undo the merge. Please try again.')).toBeInTheDocument()
    })
  })

  it('keeps the card and confirmation open after a failed undo so it can be retried', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])
    vi.mocked(catalogApi.undoMerge).mockRejectedValue(
      new ApiError(409, 'MERGE_NOT_LATEST', 'Server exploded'),
    )

    render(<MergeHistory editionId="e1" />)

    fireEvent.click(await screen.findByRole('button', { name: /^Undo merge: / }))
    fireEvent.click(await screen.findByRole('button', { name: /^Confirm undo: / }))

    await waitFor(() => {
      expect(screen.getByText('Server exploded')).toBeInTheDocument()
    })
    // Card stays with the confirmation open for a retry.
    expect(screen.getByTestId('merge-history')).toBeInTheDocument()
    expect(screen.getByText(/Undo this merge\?/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('disables Undo buttons while an undo is in progress', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({ id: 'm1', sourceEditionName: 'A', targetEditionName: 'B', undoable: true }),
      makeMerge({
        id: 'm2',
        sourceEditionId: 'e9',
        sourceEditionName: 'C',
        targetEditionId: 'e10',
        targetEditionName: 'D',
        canonicalEditionId: 'e1',
        undoable: true,
      }),
    ])
    let resolveUndo: (() => void) | undefined
    vi.mocked(catalogApi.undoMerge).mockReturnValue(
      new Promise((resolve) => {
        resolveUndo = () => resolve(makeMerge({ id: 'm1' }))
      }),
    )

    render(<MergeHistory editionId="e1" />)

    // Open the first row's confirmation and start the undo.
    const undoButtons = await screen.findAllByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButtons[0])

    // The second row's Undo button stays visible while its confirmation is open.
    const otherRowUndo = screen
      .getAllByRole('button', { name: /^Undo merge: / })
      .find((button) => button !== undoButtons[0])
    expect(otherRowUndo).toBeDefined()

    // Confirm the undo on the first row (distinct label avoids ambiguity).
    const confirmButton = await screen.findByRole('button', { name: /^Confirm undo: / })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(screen.getByText('Undoing…')).toBeInTheDocument()
    })
    // The other row's Undo button is disabled while an undo is in progress.
    const remainingUndo = screen.getAllByRole('button', { name: /^Undo merge: / })
    expect(remainingUndo.every((button) => button.hasAttribute('disabled'))).toBe(true)

    resolveUndo?.()
  })

  it('disables the Cancel button while an undo is in progress', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([makeMerge({ id: 'm1', undoable: true })])
    let resolveUndo: (() => void) | undefined
    vi.mocked(catalogApi.undoMerge).mockReturnValue(
      new Promise((resolve) => {
        resolveUndo = () => resolve(makeMerge({ id: 'm1' }))
      }),
    )

    render(<MergeHistory editionId="e1" />)

    fireEvent.click(await screen.findByRole('button', { name: /^Undo merge: / }))
    const confirmButton = await screen.findByRole('button', { name: /^Confirm undo: / })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(screen.getByText('Undoing…')).toBeInTheDocument()
    })
    // Cancel is disabled while the undo request is in flight.
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('disabled')

    resolveUndo?.()
  })

  it('only one confirmation can be open at a time', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({ id: 'm1', sourceEditionName: 'A', targetEditionName: 'B', undoable: true }),
      makeMerge({
        id: 'm2',
        sourceEditionId: 'e9',
        sourceEditionName: 'C',
        targetEditionId: 'e10',
        targetEditionName: 'D',
        canonicalEditionId: 'e1',
        undoable: true,
      }),
    ])

    render(<MergeHistory editionId="e1" />)

    const undoButtons = await screen.findAllByRole('button', { name: /^Undo merge: / })
    fireEvent.click(undoButtons[0])

    // First confirmation is open.
    await waitFor(() => {
      expect(screen.getByText(/Undo this merge\?/)).toBeInTheDocument()
    })

    // Click the second row's Undo; the first confirmation closes and the second opens.
    const secondUndo = screen
      .getAllByRole('button', { name: /^Undo merge: / })
      .find((button) => button !== undoButtons[0])
    if (!secondUndo) throw new Error('Second Undo button not found')
    fireEvent.click(secondUndo)

    await waitFor(() => {
      // Still exactly one confirmation visible (the second row's).
      expect(screen.getAllByText(/Undo this merge\?/)).toHaveLength(1)
    })
  })

  it('renders the heading "Merge history"', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([])

    render(<MergeHistory editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Merge history')).toBeInTheDocument()
    })
  })

  it('exposes accessible context labels for rows and repeated actions', async () => {
    vi.mocked(catalogApi.getMerges).mockResolvedValue([
      makeMerge({ id: 'm1', sourceEditionName: 'A', targetEditionName: 'B', undoable: true }),
      makeMerge({
        id: 'm2',
        sourceEditionId: 'e9',
        sourceEditionName: 'C',
        targetEditionId: 'e10',
        targetEditionName: 'D',
        canonicalEditionId: 'e1',
        undoable: true,
      }),
    ])

    render(<MergeHistory editionId="e1" />)

    // Undo buttons include edition names in their accessible label.
    const undoButtons = await screen.findAllByRole('button', { name: /^Undo merge: / })
    expect(undoButtons).toHaveLength(2)
    expect(undoButtons[0]).toHaveAccessibleName('Undo merge: A into B')

    // Open the first row's confirmation and verify its confirm button label.
    fireEvent.click(undoButtons[0])
    const confirmButton = await screen.findByRole('button', { name: /^Confirm undo: / })
    expect(confirmButton).toHaveAccessibleName('Confirm undo: A into B')

    // Visible text remains unchanged (no edition names in visible copy).
    expect(screen.getByText('Undo merge')).toBeInTheDocument()
    expect(screen.getByText('Confirm undo')).toBeInTheDocument()
  })
})
