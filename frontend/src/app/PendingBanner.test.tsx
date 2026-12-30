import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import PendingBanner from './PendingBanner'
import * as Outbox from '../offline/Outbox'
import * as PendingScans from '../offline/PendingScans'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'

vi.mock('../offline/Outbox')
vi.mock('../offline/PendingScans')
vi.mock('./router', () => ({
  navigate: vi.fn(),
}))

/** Create a deferred promise for testing async flows. */
function createDeferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('PendingBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders nothing when both counts are zero', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    const { container } = render(<PendingBanner />)

    await waitFor(() => {
      expect(container.firstChild).toBeNull()
    })
  })

  it('renders nothing when active is false even with pending items', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    const { container } = render(<PendingBanner active={false} />)

    // Give the refresh a chance to settle; nothing should render.
    await waitFor(() => {
      expect(Outbox.listOutboxItems).toHaveBeenCalled()
    })
    expect(container.firstChild).toBeNull()
  })

  it('renders banner when outbox has items', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    render(<PendingBanner />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })
    expect(screen.getByText(/1 waiting for network/)).toBeInTheDocument()
    expect(screen.getByText(/1 changes/)).toBeInTheDocument()
    expect(screen.getByText(/0 scans/)).toBeInTheDocument()
  })

  it('renders banner when pending scans exist', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      {
        ean: '4006381333931',
        scannedAt: '2026-12-30T12:00:00Z',
        createdAt: '2026-12-30T12:00:00Z',
        updatedAt: '2026-12-30T12:00:00Z',
      },
    ])

    render(<PendingBanner />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })
    expect(screen.getByText(/1 waiting for network/)).toBeInTheDocument()
    expect(screen.getByText(/0 changes/)).toBeInTheDocument()
    expect(screen.getByText(/1 scans/)).toBeInTheDocument()
  })

  it('renders banner with combined counts', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
      { clientMutationId: 'm2', type: 'CREATE_FLAVOUR', status: 'sending', sequence: 2 },
    ])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      {
        ean: '4006381333931',
        scannedAt: '2026-12-30T12:00:00Z',
        createdAt: '2026-12-30T12:00:00Z',
        updatedAt: '2026-12-30T12:00:00Z',
      },
    ])

    render(<PendingBanner />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })
    expect(screen.getByText(/3 waiting for network/)).toBeInTheDocument()
    expect(screen.getByText(/2 changes/)).toBeInTheDocument()
    expect(screen.getByText(/1 scans/)).toBeInTheDocument()
  })

  it('catches errors from listOutboxItems and treats as empty', async () => {
    vi.mocked(Outbox.listOutboxItems).mockRejectedValue(new Error('Store unavailable'))
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    const { container } = render(<PendingBanner />)

    await waitFor(() => {
      expect(container.firstChild).toBeNull()
    })
  })

  it('catches errors from listPendingScans and treats as empty', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockRejectedValue(new Error('Store unavailable'))

    const { container } = render(<PendingBanner />)

    await waitFor(() => {
      expect(container.firstChild).toBeNull()
    })
  })

  it('refreshes counts when OUTBOX_CHANGED_EVENT is dispatched', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    const { container } = render(<PendingBanner />)

    await waitFor(() => {
      expect(container.firstChild).toBeNull()
    })

    // Simulate new outbox item.
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])

    act(() => {
      window.dispatchEvent(new Event(Outbox.OUTBOX_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })
    expect(screen.getByText(/1 waiting for network/)).toBeInTheDocument()
  })

  it('refreshes counts when CATALOGUE_UPDATED_EVENT is dispatched', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      {
        ean: '4006381333931',
        scannedAt: '2026-12-30T12:00:00Z',
        createdAt: '2026-12-30T12:00:00Z',
        updatedAt: '2026-12-30T12:00:00Z',
      },
    ])

    const { container } = render(<PendingBanner />)

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })
    expect(screen.getByText(/1 waiting for network/)).toBeInTheDocument()

    // Simulate catalogue update clearing the pending scans.
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    act(() => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(container.firstChild).toBeNull()
    })
  })

  it('refreshes counts when PENDING_SCANS_CHANGED_EVENT is dispatched', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    const { container } = render(<PendingBanner />)

    await waitFor(() => {
      expect(container.firstChild).toBeNull()
    })

    // Simulate new pending scan.
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      {
        ean: '4006381333931',
        scannedAt: '2026-12-30T12:00:00Z',
        createdAt: '2026-12-30T12:00:00Z',
        updatedAt: '2026-12-30T12:00:00Z',
      },
    ])

    act(() => {
      window.dispatchEvent(new Event(PendingScans.PENDING_SCANS_CHANGED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })
    expect(screen.getByText(/1 waiting for network/)).toBeInTheDocument()
  })

  it('navigates to /outbox when outbox has items', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([
      { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
    ])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    render(<PendingBanner />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /View waiting items/ })).toBeInTheDocument()
    })

    const button = screen.getByRole('button', { name: /View waiting items/ })
    button.click()

    const { navigate } = await import('./router')
    expect(navigate).toHaveBeenCalledWith('/outbox')
  })

  it('navigates to /pending-scans when only pending scans exist', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      {
        ean: '4006381333931',
        scannedAt: '2026-12-30T12:00:00Z',
        createdAt: '2026-12-30T12:00:00Z',
        updatedAt: '2026-12-30T12:00:00Z',
      },
    ])

    render(<PendingBanner />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /View waiting items/ })).toBeInTheDocument()
    })

    const button = screen.getByRole('button', { name: /View waiting items/ })
    button.click()

    const { navigate } = await import('./router')
    expect(navigate).toHaveBeenCalledWith('/pending-scans')
  })

  it('only the latest refresh applies its counts when refreshes overlap', async () => {
    // Two refreshes race: the first resolves with a stale count AFTER the second
    // (fresh) one. The monotonic request id must discard the stale result so the
    // banner shows the latest counts, not an older snapshot.
    const first = createDeferred<unknown[]>()
    const second = createDeferred<unknown[]>()

    vi.mocked(Outbox.listOutboxItems)
      .mockReturnValueOnce(first.promise as Promise<never>)
      .mockReturnValueOnce(second.promise as Promise<never>)
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    render(<PendingBanner />)

    // Initial refresh is in flight (first deferred). Trigger a second refresh.
    act(() => {
      window.dispatchEvent(new Event(Outbox.OUTBOX_CHANGED_EVENT))
    })

    // Resolve the SECOND (latest) refresh first, with one item.
    await act(async () => {
      second.resolve([
        { clientMutationId: 'm1', type: 'CREATE_BRAND', status: 'pending', sequence: 1 },
      ])
    })

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })
    expect(screen.getByText(/1 waiting for network/)).toBeInTheDocument()

    // Now resolve the STALE first refresh with zero items; it must not apply.
    await act(async () => {
      first.resolve([])
    })

    // The banner still shows the latest counts (not reset by the stale result).
    expect(screen.getByText(/1 waiting for network/)).toBeInTheDocument()
  })

  it('cleans up event listeners on unmount', async () => {
    vi.mocked(Outbox.listOutboxItems).mockResolvedValue([])
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])

    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener')
    const removeDocumentListenerSpy = vi.spyOn(document, 'removeEventListener')

    const { unmount } = render(<PendingBanner />)

    await waitFor(() => {
      expect(Outbox.listOutboxItems).toHaveBeenCalled()
    })

    unmount()

    // All listeners must be removed: outbox-changed, pending-scans-changed,
    // catalogue-updated, online, offline and visibilitychange.
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      Outbox.OUTBOX_CHANGED_EVENT,
      expect.any(Function),
    )
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      PendingScans.PENDING_SCANS_CHANGED_EVENT,
      expect.any(Function),
    )
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      CATALOGUE_UPDATED_EVENT,
      expect.any(Function),
    )
    expect(removeEventListenerSpy).toHaveBeenCalledWith('online', expect.any(Function))
    expect(removeEventListenerSpy).toHaveBeenCalledWith('offline', expect.any(Function))
    expect(removeDocumentListenerSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function))

    removeEventListenerSpy.mockRestore()
    removeDocumentListenerSpy.mockRestore()
  })
})
