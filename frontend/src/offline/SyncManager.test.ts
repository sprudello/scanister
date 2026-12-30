import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Mock } from 'vitest'
import 'fake-indexeddb/auto'
import type { CatalogueMeta, SyncCatalogResponse } from './schema'
import type { CatalogueStore } from './CatalogueStore'
import { createSyncManager, CATALOGUE_UPDATED_EVENT } from './SyncManager'
import { OUTBOX_CHANGED_EVENT } from './Outbox'
import type { FlushOptions, FlushSummary } from './Outbox'
import { NetworkError } from '../lib/errors'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a minimal mock CatalogueStore for testing. */
function createMockStore(options?: { memoryOnly?: boolean }): CatalogueStore {
  const meta: CatalogueMeta = {
    key: 'sync',
    cursor: null,
    serverTime: null,
    lastSyncedAt: null,
    userId: null,
    schemaVersion: 1,
  }

  return {
    memoryOnly: options?.memoryOnly ?? false,
    getMeta: vi.fn(async () => ({ ...meta })),
    applySyncResponse: vi.fn(async (response: SyncCatalogResponse) => {
      // Update meta based on response
      meta.cursor = response.cursor
      meta.lastSyncedAt = response.serverTime
      meta.userId = 'test-user'
      return { ...meta }
    }),
    // Outbox surface used by the real default flushOutbox (empty outbox path).
    getDataEpoch: vi.fn(() => 0),
    listOutboxItems: vi.fn(async () => []),
  } as unknown as CatalogueStore
}

/** A resolved empty flush summary for injected flushOutbox stubs. */
function emptyFlushSummary(): FlushSummary {
  return { applied: 0, replayed: 0, pending: 0, failed: 0 }
}

/** Create a full valid SyncCatalogResponse for testing. */
function createMockResponse(cursor: number, hasMore: boolean): SyncCatalogResponse {
  return {
    cursor,
    serverTime: '2026-12-30T12:00:00Z',
    fullReset: false,
    hasMore,
    currentUser: { id: 'test-user', role: 'MEMBER' },
    users: [],
    brands: [],
    flavours: [],
    editions: [],
    eans: [],
    myFinds: [],
    wishlist: [],
  }
}

/** Minimal event-target mock that records listeners so tests can dispatch. */
function createListenerTarget() {
  const handlers = new Map<string, Set<(event: unknown) => void>>()
  return {
    target: {
      addEventListener(type: string, listener: (event: never) => void): void {
        if (!handlers.has(type)) handlers.set(type, new Set())
        handlers.get(type)!.add(listener as (event: unknown) => void)
      },
      removeEventListener(type: string, listener: (event: never) => void): void {
        handlers.get(type)?.delete(listener as (event: unknown) => void)
      },
    },
    dispatch(type: string): void {
      for (const handler of handlers.get(type) ?? []) {
        handler({} as never)
      }
    },
  }
}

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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SyncManager', () => {
  let mockStore: CatalogueStore
  let mockFetchCatalog: Mock<(cursor?: string) => Promise<SyncCatalogResponse>>
  let windowTarget: Pick<Window, 'addEventListener' | 'removeEventListener'>
  let documentTarget: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>
  let windowEvents: ReturnType<typeof createListenerTarget>
  let documentEvents: ReturnType<typeof createListenerTarget>

  beforeEach(() => {
    mockStore = createMockStore()
    mockFetchCatalog = vi.fn(async () => createMockResponse(100, false))

    // Create minimal window/document targets for testing
    windowEvents = createListenerTarget()
    windowTarget = windowEvents.target as unknown as Pick<
      Window,
      'addEventListener' | 'removeEventListener'
    >

    documentEvents = createListenerTarget()
    const docTarget = {
      ...documentEvents.target,
      visibilityState: 'visible' as DocumentVisibilityState,
    }
    documentTarget = docTarget as unknown as Pick<
      Document,
      'addEventListener' | 'removeEventListener' | 'visibilityState'
    >
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('start triggers full snapshot (fetch called with undefined cursor), applies response, persists cursor/user/meta', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    // Wait for initial sync to complete
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Fetch should have been called with undefined cursor (full snapshot) and a signal
    expect(mockFetchCatalog).toHaveBeenCalledWith(undefined, expect.any(AbortSignal))

    // Store should have applied the response
    expect(mockStore.applySyncResponse).toHaveBeenCalled()

    // State should reflect synced status
    const state = manager.getState()
    expect(state.phase).toBe('synced')
    expect(state.lastSyncedAt).toBe('2026-12-30T12:00:00Z')
    expect(state.memoryOnly).toBe(false)
  })

  it('flushOutbox runs before fetchCatalog on start', async () => {
    const callOrder: string[] = []

    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () => {
      callOrder.push('flush')
      return emptyFlushSummary()
    })

    const mockFetchWithTracking = vi.fn<
      (cursor?: string, signal?: AbortSignal) => Promise<SyncCatalogResponse>
    >(async () => {
      callOrder.push('fetch')
      return createMockResponse(100, false)
    })

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchWithTracking,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Flush should have been called before fetch
    expect(callOrder[0]).toBe('flush')
    expect(callOrder[1]).toBe('fetch')
    expect(mockFlushOutbox).toHaveBeenCalledTimes(1)
  })

  it('user-switch flush guard: foreign outbox not flushed, snapshot still fetched and applied', async () => {
    // Simulate a user switch: meta already has userId 'user-a' (the previous
    // user), but the active session is 'user-b'. The outbox belongs to user-a
    // and must NOT be flushed under user-b's session. However, the snapshot
    // fetch should still run so applySyncResponse can clear the old data.
    const meta: CatalogueMeta = {
      key: 'sync',
      cursor: 50,
      serverTime: '2026-12-30T11:00:00Z',
      lastSyncedAt: '2026-12-30T11:00:00Z',
      userId: 'user-a', // Foreign user from previous session
      schemaVersion: 1,
    }

    const mockStoreWithMeta = {
      memoryOnly: false,
      getMeta: vi.fn(async () => ({ ...meta })),
      applySyncResponse: vi.fn(async (response: SyncCatalogResponse) => {
        meta.cursor = response.cursor
        meta.lastSyncedAt = response.serverTime
        meta.userId = 'user-b' // Switch to new user
        return { ...meta }
      }),
      getDataEpoch: vi.fn(() => 0),
      listOutboxItems: vi.fn(async () => []),
    } as unknown as CatalogueStore

    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () =>
      emptyFlushSummary(),
    )

    // Fetch returns a response for user-b (the active session).
    const mockFetchCatalog = vi.fn(async () => ({
      ...createMockResponse(100, false),
      currentUser: { id: 'user-b', role: 'MEMBER' },
    }))

    const manager = createSyncManager({
      store: mockStoreWithMeta,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    // Start with user-b (the new session).
    manager.start('user-b')

    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // The foreign outbox should NOT have been flushed.
    expect(mockFlushOutbox).not.toHaveBeenCalled()

    // But the snapshot fetch should still have run (no cursor reuse since
    // meta.userId !== userId), and applySyncResponse should clear the old data.
    expect(mockFetchCatalog).toHaveBeenCalledWith(undefined, expect.any(AbortSignal))
    expect(mockStoreWithMeta.applySyncResponse).toHaveBeenCalled()
  })

  it('online event triggers flush and sync', async () => {
    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () =>
      emptyFlushSummary(),
    )

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    const flushCountBefore = mockFlushOutbox.mock.calls.length

    // Simulate online event via the recorded listener map
    mockFetchCatalog.mockResolvedValue(createMockResponse(150, false))
    windowEvents.dispatch('online')

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // Flush should have been called again for the second sync
    expect(mockFlushOutbox.mock.calls.length).toBe(flushCountBefore + 1)
  })

  it('visibilitychange visible triggers flush and sync', async () => {
    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () =>
      emptyFlushSummary(),
    )

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    const flushCountBefore = mockFlushOutbox.mock.calls.length

    // Dispatch visibilitychange through the recorded listener map (visible -> sync)
    mockFetchCatalog.mockResolvedValue(createMockResponse(300, false))
    documentEvents.dispatch('visibilitychange')

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // Flush should have been called again for the second sync
    expect(mockFlushOutbox.mock.calls.length).toBe(flushCountBefore + 1)
  })

  it('notifyMutation triggers flush and sync', async () => {
    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () =>
      emptyFlushSummary(),
    )

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    const flushCountBefore = mockFlushOutbox.mock.calls.length

    mockFetchCatalog.mockResolvedValue(createMockResponse(200, false))
    manager.notifyMutation()

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // Flush should have been called again for the second sync
    expect(mockFlushOutbox.mock.calls.length).toBe(flushCountBefore + 1)
  })

  it('manual syncNow triggers flush and sync', async () => {
    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () =>
      emptyFlushSummary(),
    )

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    const flushCountBefore = mockFlushOutbox.mock.calls.length

    mockFetchCatalog.mockResolvedValue(createMockResponse(250, false))
    await manager.syncNow()

    // Flush should have been called again for the second sync
    expect(mockFlushOutbox.mock.calls.length).toBe(flushCountBefore + 1)
    expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('OUTBOX_CHANGED_EVENT triggers flush and sync', async () => {
    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () =>
      emptyFlushSummary(),
    )

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    const flushCountBefore = mockFlushOutbox.mock.calls.length

    // Dispatch the outbox-changed event through the recorded listener map
    mockFetchCatalog.mockResolvedValue(createMockResponse(400, false))
    windowEvents.dispatch(OUTBOX_CHANGED_EVENT)

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // Flush should have been called again for the second sync
    expect(mockFlushOutbox.mock.calls.length).toBe(flushCountBefore + 1)
  })

  it('stop removes all listeners including outbox-changed', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Stop should remove all listeners
    manager.stop()

    const fetchCountAfterStop = mockFetchCatalog.mock.calls.length

    // Dispatch events after stop; they should not trigger sync
    windowEvents.dispatch('online')
    windowEvents.dispatch(OUTBOX_CHANGED_EVENT)
    documentEvents.dispatch('visibilitychange')

    // Let all pending microtasks settle
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
    }

    // No additional fetch should have been called
    expect(mockFetchCatalog.mock.calls.length).toBe(fetchCountAfterStop)
  })

  it('abort during in-flight flush: phase reset by stop and stale response not applied', async () => {
    let capturedSignal: AbortSignal | undefined
    const deferred = createDeferred<FlushSummary>()

    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(
      async (options) => {
        capturedSignal = options?.signal
        return deferred.promise
      },
    )

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    // Wait for flush to start
    await vi.waitFor(() => {
      expect(mockFlushOutbox).toHaveBeenCalledTimes(1)
    })

    // Stop the manager (should abort the controller)
    manager.stop()

    // The signal should have been aborted
    expect(capturedSignal?.aborted).toBe(true)

    // Resolve the in-flight flush after stop
    deferred.resolve(emptyFlushSummary())

    // Let all pending microtasks settle; no timers are involved.
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
    }

    // Store should NOT have applied the response (generation check failed)
    expect(mockStore.applySyncResponse).not.toHaveBeenCalled()
    // Phase should be idle after stop
    expect(manager.getState().phase).toBe('idle')
  })

  it('flush rejected store error maps to error phase', async () => {
    const mockFlushOutbox = vi.fn<(options?: FlushOptions) => Promise<FlushSummary>>(async () => {
      throw new Error('Store write failed')
    })

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      flushOutbox: mockFlushOutbox,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('error')
    })

    // Fetch should NOT have been called (flush failed before pagination)
    expect(mockFetchCatalog).not.toHaveBeenCalled()
  })

  it('subsequent sync uses stored cursor', async () => {
    // First sync: full snapshot
    mockFetchCatalog = vi.fn(async () => createMockResponse(50, false))
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Second sync: should use cursor from meta
    mockFetchCatalog.mockResolvedValue(createMockResponse(75, false))
    await manager.syncNow()

    // Fetch should have been called with cursor '50' (string) and a signal
    expect(mockFetchCatalog).toHaveBeenLastCalledWith('50', expect.any(AbortSignal))
  })

  it('online event triggers sync', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Simulate online event via the recorded listener map
    mockFetchCatalog.mockResolvedValue(createMockResponse(150, false))
    windowEvents.dispatch('online')

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })
  })

  it('notifyMutation triggers sync', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    mockFetchCatalog.mockResolvedValue(createMockResponse(200, false))
    manager.notifyMutation()

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })
  })

  it('manual syncNow triggers sync', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    mockFetchCatalog.mockResolvedValue(createMockResponse(250, false))
    await manager.syncNow()

    expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('no polling timers: spy on setInterval and setTimeout', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')

    try {
      const manager = createSyncManager({
        store: mockStore,
        fetchCatalog: mockFetchCatalog,
        windowTarget,
        documentTarget,
      })

      // Start the manager so activeUserId is set and syncs actually run.
      manager.start('test-user')

      // Wait for the initial full snapshot to complete.
      await vi.waitFor(() => {
        expect(manager.getState().phase).toBe('synced')
      })

      // Trigger a second sync directly and wait for it to finish.
      mockFetchCatalog.mockResolvedValue(createMockResponse(200, false))
      await manager.syncNow()

      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)

      // Neither setInterval nor setTimeout should have been called by the manager.
      expect(setIntervalSpy).not.toHaveBeenCalled()
      expect(setTimeoutSpy).not.toHaveBeenCalled()
    } finally {
      setIntervalSpy.mockRestore()
      setTimeoutSpy.mockRestore()
    }
  })

  it('hasMore pages: first response hasMore true, second returns hasMore false', async () => {
    mockFetchCatalog = vi.fn(async (cursor?: string) => {
      if (!cursor) {
        return createMockResponse(100, true) // First page, more to come
      }
      return createMockResponse(200, false) // Second page, done
    })

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Should have fetched twice (two pages)
    expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    expect(mockFetchCatalog).toHaveBeenNthCalledWith(1, undefined, expect.any(AbortSignal))
    expect(mockFetchCatalog).toHaveBeenNthCalledWith(2, '100', expect.any(AbortSignal))

    // Store should have applied both responses
    expect(mockStore.applySyncResponse).toHaveBeenCalledTimes(2)
  })

  it('fullReset response replaces store data and cursor', async () => {
    // This test validates that applySyncResponse is called with the response
    // The actual reset logic is in CatalogueStore (parallel coder's responsibility)
    mockFetchCatalog.mockResolvedValue({
      ...createMockResponse(999, false),
      fullReset: true,
    })

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // applySyncResponse should have been called with the fullReset response
    expect(mockStore.applySyncResponse).toHaveBeenCalledWith(
      expect.objectContaining({ fullReset: true }),
    )
  })

  it('error handling: NetworkError -> phase offline, keeps lastSyncedAt', async () => {
    // First successful sync
    mockFetchCatalog.mockResolvedValueOnce(createMockResponse(100, false))
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    const lastSyncedBefore = manager.getState().lastSyncedAt

    // Next sync fails with NetworkError
    mockFetchCatalog.mockRejectedValueOnce(new NetworkError())
    await manager.syncNow()

    const state = manager.getState()
    expect(state.phase).toBe('offline')
    expect(state.lastSyncedAt).toBe(lastSyncedBefore) // Preserved
  })

  it('error handling: generic Error -> phase error, next manual sync can recover', async () => {
    mockFetchCatalog.mockResolvedValueOnce(createMockResponse(100, false))
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Next sync fails with generic Error
    mockFetchCatalog.mockRejectedValueOnce(new Error('Server error'))
    await manager.syncNow()

    expect(manager.getState().phase).toBe('error')

    // Recovery: next sync succeeds
    mockFetchCatalog.mockResolvedValueOnce(createMockResponse(150, false))
    await manager.syncNow()

    expect(manager.getState().phase).toBe('synced')
  })

  it('in-flight dedupe/rerun: notifyMutation while first in flight triggers second run', async () => {
    const deferred = createDeferred<SyncCatalogResponse>()
    mockFetchCatalog.mockReturnValueOnce(deferred.promise)

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    // Wait for first fetch to start
    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(1)
    })

    // Trigger another sync while first is in flight
    manager.notifyMutation()

    // Resolve the first request
    deferred.resolve(createMockResponse(100, false))

    // Wait for both runs to complete
    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })
  })

  it('stop removes listeners and ignores in-flight response (generation)', async () => {
    const deferred = createDeferred<SyncCatalogResponse>()
    mockFetchCatalog.mockReturnValueOnce(deferred.promise)

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    // Wait for fetch to start
    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(1)
    })

    // Stop the manager (increments generation)
    manager.stop()

    // Resolve the in-flight request after stop
    deferred.resolve(createMockResponse(100, false))

    // Let all pending microtasks settle; no timers are involved.
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
    }

    // Store should NOT have applied the response (generation check failed)
    expect(mockStore.applySyncResponse).not.toHaveBeenCalled()
  })

  it('memoryOnly store -> state.memoryOnly true after start/sync', async () => {
    const memoryOnlyStore = createMockStore({ memoryOnly: true })

    const manager = createSyncManager({
      store: memoryOnlyStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    expect(manager.getState().memoryOnly).toBe(true)
  })

  it('subscribe registers listener and returns unsubscribe', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    const listener = vi.fn()
    const unsubscribe = manager.subscribe(listener)

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Listener should have been called at least once (for synced state)
    expect(listener).toHaveBeenCalled()

    // Unsubscribe and verify no more calls
    listener.mockClear()
    unsubscribe()
    manager.notifyMutation()

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // Listener should not have been called after unsubscribe
    expect(listener).not.toHaveBeenCalled()
  })

  it('getState returns current copy', () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    const state1 = manager.getState()
    expect(state1).toEqual({
      phase: 'idle',
      lastSyncedAt: null,
      memoryOnly: false,
    })

    // Mutating the returned object should not affect internal state
    state1.phase = 'syncing'
    const state2 = manager.getState()
    expect(state2.phase).toBe('idle')
  })

  it('start with same user does not duplicate listeners', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    const fetchCountBefore = mockFetchCatalog.mock.calls.length

    // Start again with same user should be a no-op
    manager.start('test-user')

    // Should not trigger another sync; drain microtasks without timers.
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
    }
    expect(mockFetchCatalog.mock.calls.length).toBe(fetchCountBefore)
  })

  it('visibilitychange visible triggers sync, hidden does not', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // Dispatch visibilitychange through the recorded listener map (visible -> sync)
    mockFetchCatalog.mockResolvedValue(createMockResponse(300, false))
    documentEvents.dispatch('visibilitychange')

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // Now switch to hidden; a visibilitychange must not trigger another sync.
    Object.defineProperty(documentTarget, 'visibilityState', { value: 'hidden' })
    documentEvents.dispatch('visibilitychange')

    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
    }
    expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('stop during fetch aborts the controller and discards stale response', async () => {
    // Create a deferred that tracks whether the signal was aborted.
    let capturedSignal: AbortSignal | undefined
    const deferred = createDeferred<SyncCatalogResponse>()

    mockFetchCatalog.mockImplementation(async (_cursor?: string, signal?: AbortSignal) => {
      capturedSignal = signal
      return deferred.promise
    })

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    // Wait for fetch to start.
    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(1)
    })

    // Stop the manager (should abort the controller).
    manager.stop()

    // The signal should have been aborted.
    expect(capturedSignal?.aborted).toBe(true)

    // Resolve the in-flight request after stop.
    deferred.resolve(createMockResponse(100, false))

    // Let all pending microtasks settle; no timers are involved.
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
    }

    // Store should NOT have applied the response (generation check failed).
    expect(mockStore.applySyncResponse).not.toHaveBeenCalled()
  })

  it('start new user after stop triggers fresh sync promptly', async () => {
    const deferred1 = createDeferred<SyncCatalogResponse>()
    const deferred2 = createDeferred<SyncCatalogResponse>()

    mockFetchCatalog.mockReturnValueOnce(deferred1.promise).mockReturnValueOnce(deferred2.promise)

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    // Start user A.
    manager.start('user-a')

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(1)
    })

    // Stop user A (aborts the fetch).
    manager.stop()

    // Start user B immediately after stop.
    manager.start('user-b')

    // The new sync should start promptly (not blocked by the old in-flight promise).
    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // Resolve the second fetch with a response for user-b so the
    // user-mismatch guard does not reject it (deferred1 stays unresolved:
    // it is a stale in-flight promise discarded by generation checks/stop).
    deferred2.resolve({
      ...createMockResponse(200, false),
      currentUser: { id: 'user-b', role: 'MEMBER' },
    })

    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // The first (stale) response should never have been applied.
    // Only the second response is applied.
    expect(mockStore.applySyncResponse).toHaveBeenCalledTimes(1)
  })

  it('response.currentUser mismatch -> phase error, no apply', async () => {
    mockFetchCatalog.mockResolvedValue({
      ...createMockResponse(100, false),
      currentUser: { id: 'different-user', role: 'MEMBER' },
    })

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('error')
    })

    // Store should NOT have applied the mismatched response.
    expect(mockStore.applySyncResponse).not.toHaveBeenCalled()
  })

  it('stop resets phase to idle and lastSyncedAt to null', async () => {
    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')
    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    // State should have a lastSyncedAt value.
    expect(manager.getState().lastSyncedAt).not.toBeNull()

    // Stop should reset to idle.
    manager.stop()

    const state = manager.getState()
    expect(state.phase).toBe('idle')
    expect(state.lastSyncedAt).toBeNull()
    expect(state.memoryOnly).toBe(false)
  })

  it('syncNow during in-flight waits for rerun to complete', async () => {
    const deferred1 = createDeferred<SyncCatalogResponse>()
    mockFetchCatalog.mockReturnValueOnce(deferred1.promise)

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    // Start the first sync (deferred).
    manager.start('test-user')

    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(1)
    })

    // Call syncNow while the first is in flight; this sets rerunRequested.
    const syncNowPromise = manager.syncNow()

    // Resolve the first fetch.
    deferred1.resolve(createMockResponse(100, false))

    // Wait for the second fetch to be called (the rerun).
    await vi.waitFor(() => {
      expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
    })

    // The syncNow promise should resolve only after the rerun completes.
    // Since mockFetchCatalog returns a resolved promise by default for the second call,
    // it should complete quickly.
    await syncNowPromise

    // Both fetches should have been called.
    expect(mockFetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('stop during apply discards state update', async () => {
    // Create a deferred for the apply operation.
    const applyDeferred = createDeferred<void>()
    let applyStarted = false

    ;(mockStore.applySyncResponse as Mock).mockImplementation(async () => {
      applyStarted = true
      await applyDeferred.promise
      return { ...createMockResponse(100, false) }
    })

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget,
      documentTarget,
    })

    manager.start('test-user')

    // Wait for apply to start.
    await vi.waitFor(() => {
      expect(applyStarted).toBe(true)
    })

    // Stop while apply is in progress.
    manager.stop()

    // Resolve the apply.
    applyDeferred.resolve()

    // Let all pending microtasks settle.
    for (let i = 0; i < 20; i++) {
      await Promise.resolve()
    }

    // State should still be idle (not synced) because stop reset it and
    // the generation check prevented the post-apply state update.
    expect(manager.getState().phase).toBe('idle')
  })

  it('dispatches catalogue-updated event after successful sync', async () => {
    const dispatchEvent = vi.fn((event: Event) => event.type.length > 0)
    const withDispatch = {
      ...windowEvents.target,
      dispatchEvent,
    } as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'> & {
      dispatchEvent: (event: Event) => boolean
    }

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget: withDispatch,
      documentTarget,
    })

    manager.start('test-user')

    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('synced')
    })

    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    const event = dispatchEvent.mock.calls[0]![0]!
    expect(event).toBeInstanceOf(Event)
    expect(event.type).toBe(CATALOGUE_UPDATED_EVENT)
  })

  it('does not dispatch catalogue-updated event on sync error', async () => {
    const dispatchEvent = vi.fn((event: Event) => event.type.length > 0)
    const withDispatch = {
      ...windowEvents.target,
      dispatchEvent,
    } as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'> & {
      dispatchEvent: (event: Event) => boolean
    }

    mockFetchCatalog.mockRejectedValueOnce(new NetworkError())

    const manager = createSyncManager({
      store: mockStore,
      fetchCatalog: mockFetchCatalog,
      windowTarget: withDispatch,
      documentTarget,
    })

    manager.start('test-user')

    await vi.waitFor(() => {
      expect(manager.getState().phase).toBe('offline')
    })

    expect(dispatchEvent).not.toHaveBeenCalled()
  })
})
