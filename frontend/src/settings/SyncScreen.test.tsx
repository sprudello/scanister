import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent } from '@testing-library/react'
import SyncScreen from './SyncScreen'
import type { SyncManager, SyncState } from '../offline/SyncManager'
import { navigate } from '../app/router'

vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return { ...actual, navigate: vi.fn() }
})

const mockedNavigate = vi.mocked(navigate)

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

describe('SyncScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders idle state with sync now button and no last-synced line', () => {
    const { manager } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    expect(screen.getByText('Catalogue not synced yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sync now' })).toHaveClass('self-start')
    expect(screen.queryByText(/Last synced:/)).not.toBeInTheDocument()
    expect(screen.getByTestId('sync-details')).toHaveAttribute('aria-live', 'polite')
  })

  it('renders syncing state with disabled button and aria-busy', () => {
    const { manager } = createFakeManager({
      phase: 'syncing',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    expect(screen.getByText('Syncing catalogue…')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Sync now' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
  })

  it('renders synced state with last-synced line including date and time', () => {
    const { manager } = createFakeManager({
      phase: 'synced',
      lastSyncedAt: '2026-12-30T12:00:00Z',
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    expect(screen.getByText('Catalogue up to date')).toBeInTheDocument()
    expect(screen.getByText(/Last synced: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/)).toBeInTheDocument()
  })

  it('renders offline state', () => {
    const { manager } = createFakeManager({
      phase: 'offline',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    expect(screen.getByText('Offline — showing saved catalogue')).toBeInTheDocument()
  })

  it('renders error state with retry button that calls syncNow on click', () => {
    const { manager } = createFakeManager({
      phase: 'error',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    expect(screen.getByText('Could not sync the catalogue.')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Retry sync' })
    fireEvent.click(button)

    expect(manager.syncNow).toHaveBeenCalledTimes(1)
  })

  it('sync now click calls syncNow', () => {
    const { manager } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }))

    expect(manager.syncNow).toHaveBeenCalledTimes(1)
  })

  it('shows memoryOnly warning when true', () => {
    const { manager } = createFakeManager({
      phase: 'synced',
      lastSyncedAt: '2026-12-30T12:00:00Z',
      memoryOnly: true,
    })

    render(<SyncScreen manager={manager} />)

    expect(
      screen.getByText(
        'Storage is unavailable; catalogue data will not persist after closing the app.',
      ),
    ).toBeInTheDocument()
  })

  it('does not show memoryOnly warning when false', () => {
    const { manager } = createFakeManager({
      phase: 'synced',
      lastSyncedAt: '2026-12-30T12:00:00Z',
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    expect(
      screen.queryByText(
        'Storage is unavailable; catalogue data will not persist after closing the app.',
      ),
    ).not.toBeInTheDocument()
  })

  it.each(['idle', 'offline', 'error'] as const)(
    'shows waiting rows in %s phase and navigates on click',
    (phase) => {
      const { manager } = createFakeManager({
        phase,
        lastSyncedAt: null,
        memoryOnly: false,
      })

      render(<SyncScreen manager={manager} />)

      fireEvent.click(screen.getByRole('button', { name: 'Waiting to sync' }))
      expect(mockedNavigate).toHaveBeenCalledWith('/outbox')

      fireEvent.click(screen.getByRole('button', { name: 'Pending scans' }))
      expect(mockedNavigate).toHaveBeenCalledWith('/pending-scans')
    },
  )

  it('updates when manager state changes via subscribe', () => {
    const { manager, setState } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    render(<SyncScreen manager={manager} />)

    expect(screen.getByText('Catalogue not synced yet')).toBeInTheDocument()

    act(() => {
      setState({
        phase: 'synced',
        lastSyncedAt: '2026-12-30T12:00:00Z',
        memoryOnly: false,
      })
    })

    expect(screen.getByText('Catalogue up to date')).toBeInTheDocument()
    expect(screen.getByText(/Last synced: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/)).toBeInTheDocument()
  })

  it('subscribes on mount and unsubscribes on unmount', () => {
    const { manager, getListenerCount } = createFakeManager({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    const { unmount } = render(<SyncScreen manager={manager} />)

    expect(getListenerCount()).toBe(1)

    unmount()

    expect(getListenerCount()).toBe(0)
  })
})
