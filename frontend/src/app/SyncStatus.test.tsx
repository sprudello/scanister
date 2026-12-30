import { describe, it, expect, vi } from 'vitest'
import { act, render, screen, fireEvent } from '@testing-library/react'
import SyncStatus from './SyncStatus'
import type { SyncManager, SyncState } from '../offline/SyncManager'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a fake SyncManager for testing. */
function createFakeManager(initialState: SyncState): {
  manager: SyncManager
  setState: (state: SyncState) => void
  getListenerCount: () => number
} {
  let state = initialState
  const listeners = new Set<(state: SyncState) => void>()

  const manager: SyncManager = {
    start: vi.fn(),
    stop: vi.fn(),
    syncNow: vi.fn(async () => {}),
    notifyMutation: vi.fn(),
    getState: () => ({ ...state }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }

  function setState(newState: SyncState): void {
    state = newState
    for (const listener of listeners) {
      listener({ ...state })
    }
  }

  function getListenerCount(): number {
    return listeners.size
  }

  return { manager, setState, getListenerCount }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SyncStatus', () => {
  it('renders idle state with sync now button', () => {
    const { manager } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    expect(screen.getByText('Catalogue not synced yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeInTheDocument()
  })

  it('renders syncing state with disabled button', () => {
    const { manager } = createFakeManager({
      phase: 'syncing',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    expect(screen.getByText('Syncing catalogue…')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Sync now' })
    expect(button).toBeDisabled()
  })

  it('renders synced state with formatted last synced date', () => {
    const { manager } = createFakeManager({
      phase: 'synced',
      lastSyncedAt: '2026-12-30T12:00:00Z',
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    expect(screen.getByText('Catalogue up to date')).toBeInTheDocument()
    // Date should be formatted as DD.MM.YYYY (local timezone)
    expect(screen.getByText(/Last synced: \d{2}\.\d{2}\.\d{4}/)).toBeInTheDocument()
  })

  it('renders offline state', () => {
    const { manager } = createFakeManager({
      phase: 'offline',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    expect(screen.getByText('Offline — showing saved catalogue')).toBeInTheDocument()
  })

  it('renders error state with retry button', () => {
    const { manager } = createFakeManager({
      phase: 'error',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    expect(screen.getByText('Could not sync the catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry sync' })).toBeInTheDocument()
  })

  it('renders memoryOnly warning when storage is unavailable', () => {
    const { manager } = createFakeManager({
      phase: 'synced',
      lastSyncedAt: '2026-12-30T12:00:00Z',
      memoryOnly: true,
    })

    render(<SyncStatus manager={manager} />)

    expect(
      screen.getByText(
        'Storage is unavailable; catalogue data will not persist after closing the app.',
      ),
    ).toBeInTheDocument()
  })

  it('button click calls syncNow', () => {
    const { manager } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    const button = screen.getByRole('button', { name: 'Sync now' })
    fireEvent.click(button)

    expect(manager.syncNow).toHaveBeenCalled()
  })

  it('updates when manager state changes via subscribe', () => {
    const { manager, setState } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    expect(screen.getByText('Catalogue not synced yet')).toBeInTheDocument()

    // Simulate state change (wrapped in act so React processes the listener update)
    act(() => {
      setState({
        phase: 'synced',
        lastSyncedAt: '2026-12-30T12:00:00Z',
        memoryOnly: false,
      })
    })

    expect(screen.getByText('Catalogue up to date')).toBeInTheDocument()
  })

  it('subscribes on mount and unsubscribes on unmount', () => {
    const { manager, getListenerCount } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    const { unmount } = render(<SyncStatus manager={manager} />)

    // Should have one listener after mount
    expect(getListenerCount()).toBe(1)

    unmount()

    // Should have zero listeners after unmount
    expect(getListenerCount()).toBe(0)
  })

  it('has role="status" and aria-live="polite"', () => {
    const { manager } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    const statusElement = screen.getByRole('status')
    expect(statusElement).toHaveAttribute('aria-live', 'polite')
  })

  it('does not show last synced date when lastSyncedAt is null', () => {
    const { manager } = createFakeManager({
      phase: 'synced',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncStatus manager={manager} />)

    expect(screen.queryByText(/Last synced:/)).not.toBeInTheDocument()
  })
})
