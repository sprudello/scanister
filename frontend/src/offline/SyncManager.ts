/**
 * SyncManager — orchestrates catalogue synchronisation for an authenticated user.
 *
 * Triggers (never polling/timers):
 *   - App open (`start(userId)`)
 *   - Browser `online` event
 *   - Document `visibilitychange` → visible
 *   - Local mutation (`notifyMutation()`) or the `scanister:outbox-changed`
 *     window event emitted when a mutation is enqueued
 *   - Manual pull (`syncNow()`)
 *
 * Deduplication: if a sync is already in flight and another trigger fires, the
 * second request sets `rerunRequested=true`; after the current run settles a
 * fresh run starts immediately (no timer). A generation token ensures responses
 * from a previous user session are discarded after `stop()`. Each run owns an
 * `AbortController` that is aborted on `stop()` so stale fetches never apply.
 */

import type { CatalogueMeta, SyncCatalogResponse } from './schema'
import type { CatalogueStore } from './CatalogueStore'
import { fetchSyncCatalog } from '../api/sync'
import { getCatalogueStore } from './CatalogueStore'
import { OUTBOX_CHANGED_EVENT, flushOutbox } from './Outbox'
import type { FlushOptions, FlushSummary } from './Outbox'
import { NetworkError } from '../lib/errors'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Window event dispatched after a successful sync applies new catalogue data. */
export const CATALOGUE_UPDATED_EVENT = 'scanister:catalogue-updated'

/** Minimal window-like target: listeners plus optional event dispatch. */
type SyncWindowTarget = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  dispatchEvent?: (event: Event) => boolean
}

export type SyncPhase = 'idle' | 'syncing' | 'synced' | 'offline' | 'error'

export type SyncState = {
  phase: SyncPhase
  lastSyncedAt: string | null
  memoryOnly: boolean
}

export type SyncManagerDeps = {
  store?: CatalogueStore
  fetchCatalog?: (cursor?: string, signal?: AbortSignal) => Promise<SyncCatalogResponse>
  flushOutbox?: (options?: FlushOptions) => Promise<FlushSummary>
  now?: () => Date
  windowTarget?: SyncWindowTarget | null
  documentTarget?: Pick<
    Document,
    'addEventListener' | 'removeEventListener' | 'visibilityState'
  > | null
}

export type SyncManager = {
  start(userId: string): void
  stop(): void
  syncNow(): Promise<void>
  notifyMutation(): void
  getState(): SyncState
  subscribe(listener: (state: SyncState) => void): () => void
}

/** Dispatch an outbox-changed event to trigger a sync run. */
export function notifyCatalogueMutation(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try {
    window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
  } catch {
    // A failing listener must not break the mutation.
  }
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Guard against infinite pagination loops. */
const MAX_PAGES = 1000

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createSyncManager(deps?: SyncManagerDeps): SyncManager {
  // --- dependency resolution --------------------------------------------------

  const resolveStore: (() => Promise<CatalogueStore>) | null = deps?.store
    ? async () => deps.store!
    : getCatalogueStore

  const fetchCatalog =
    deps?.fetchCatalog ??
    ((cursor?: string, signal?: AbortSignal) => fetchSyncCatalog(cursor, signal))

  const flushOutboxDep: (options?: FlushOptions) => Promise<FlushSummary> =
    deps?.flushOutbox ?? ((options?: FlushOptions) => flushOutbox(options))

  const windowTarget: SyncWindowTarget | null =
    deps?.windowTarget !== undefined
      ? deps.windowTarget
      : typeof window !== 'undefined'
        ? window
        : null

  const documentTarget: Pick<
    Document,
    'addEventListener' | 'removeEventListener' | 'visibilityState'
  > | null =
    deps?.documentTarget !== undefined
      ? deps.documentTarget
      : typeof document !== 'undefined'
        ? document
        : null

  // --- internal state ---------------------------------------------------------

  let activeUserId: string | null = null
  let generation = 0

  let state: SyncState = { phase: 'idle', lastSyncedAt: null, memoryOnly: false }
  const listeners = new Set<(state: SyncState) => void>()

  // In-flight sync deduplication. The promise is cleared only when it still
  // matches the current one, so a stale `.finally` never clears a newer run.
  let inFlightPromise: Promise<void> | null = null
  let rerunRequested = false

  /** The AbortController for the currently active fetch (aborted on stop). */
  let currentController: AbortController | null = null

  // --- helpers ----------------------------------------------------------------

  function emit(): void {
    const copy: SyncState = { ...state }
    for (const listener of listeners) {
      listener(copy)
    }
  }

  function setState(partial: Partial<SyncState>): void {
    state = { ...state, ...partial }
    emit()
  }

  /** True when the given error is an abort from a stale generation. */
  function isAbortError(err: unknown): boolean {
    // Accept DOMException and Error-like objects that carry name === 'AbortError'
    // (e.g. fetch rejects with a plain Error in some environments).
    return typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError'
  }

  // --- event handlers ---------------------------------------------------------

  function handleOnline(): void {
    requestSync()
  }

  function handleVisibilityChange(): void {
    if (documentTarget && documentTarget.visibilityState === 'visible') {
      requestSync()
    }
  }

  /** A local mutation was enqueued: flush the outbox and pull resulting changes. */
  function handleOutboxChanged(): void {
    // Skip while offline: no network call will succeed anyway. The online event
    // or visibility change will trigger a sync when connectivity returns.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    requestSync()
  }

  // --- sync logic -------------------------------------------------------------

  async function runSync(gen: number, allowWhenOffline = false): Promise<void> {
    const userId = activeUserId
    if (userId === null) return

    // Browser reports offline: skip the whole run without touching the outbox.
    // Flushing while offline would fail with NETWORK_ERROR and increment each
    // item's attempt counter / push nextRetryAt into the future; a sync
    // triggered moments after connectivity returns would then skip those items
    // (nextRetryAt in the future, no timer). Leaving the outbox untouched means
    // the `online` event triggers a run that flushes them normally.
    // Exception: manual syncNow() passes allowWhenOffline=true so an explicit
    // user action can attempt recovery even if navigator.onLine falsely reports
    // offline (e.g. browser bug or stale state).
    if (!allowWhenOffline && typeof navigator !== 'undefined' && navigator.onLine === false) {
      setState({ phase: 'offline' })
      return
    }

    setState({ phase: 'syncing' })

    // Create a fresh AbortController for this run.
    const controller = new AbortController()
    currentController = controller

    try {
      const store = await resolveStore!()

      // Check generation before proceeding.
      if (gen !== generation) return

      // Read current meta to determine cursor.
      const meta: CatalogueMeta = await store.getMeta()

      if (gen !== generation) return

      // The outbox belongs to the user recorded in meta. When it belongs to a
      // DIFFERENT user (a user switch happened), do not flush it in this run:
      // submitting another user's mutations under this session would leak their
      // data. `applySyncResponse` below detects the user switch and clears the
      // outbox, so nothing needs flushing after that either. When meta has no
      // user yet (null) or matches this user, flush as usual.
      const foreignOutbox = meta.userId !== null && meta.userId !== userId

      if (!foreignOutbox) {
        // Flush queued mutations first so the server records them; the delta sync
        // below then pulls any changes those mutations caused. `flushOutbox`
        // handles per-item submit errors internally and returns a summary; store
        // errors propagate here and map to the error phase like sync errors.
        // `force: true`: lifecycle/user triggers are explicit retry opportunities,
        // so retryable items whose nextRetryAt is still in the future are retried
        // now instead of waiting for a later trigger (no timers). Items already
        // marked `failed` are never auto-retried by force — they stay manual.
        // `dispatchEvent: false`: this flush runs inside an in-flight sync; the
        // outbox-changed event it would dispatch on applied/replayed items is
        // handled by this very run, so suppressing it avoids a redundant rerun.
        await flushOutboxDep({
          store,
          signal: controller.signal,
          force: true,
          dispatchEvent: false,
        })

        if (gen !== generation) return
      }

      let cursor: string | undefined
      if (meta.userId === userId && meta.cursor !== null) {
        cursor = String(meta.cursor)
      }

      // Pagination loop.
      let pages = 0
      while (pages < MAX_PAGES) {
        const response = await fetchCatalog(cursor, controller.signal)

        if (gen !== generation) return

        // Guard against user mismatch: the server returned data for a different
        // user than the one we are syncing for. Throw so the error phase is set
        // and the stale response is never applied.
        if (response.currentUser.id !== userId) {
          throw new Error('Sync user mismatch')
        }

        await store.applySyncResponse(response)

        if (gen !== generation) return

        cursor = String(response.cursor)
        pages++

        if (!response.hasMore) break

        // If the server still has more data after MAX_PAGES, treat it as an error
        // rather than silently truncating.
        if (pages >= MAX_PAGES && response.hasMore) {
          throw new Error('Sync pagination limit exceeded')
        }
      }

      // Final state update from the latest meta.
      const finalMeta = await store.getMeta()
      if (gen !== generation) return

      setState({
        phase: 'synced',
        lastSyncedAt: finalMeta.lastSyncedAt,
        memoryOnly: store.memoryOnly,
      })

      // Notify listeners that the catalogue changed (e.g. SearchScreen reloads).
      if (typeof windowTarget?.dispatchEvent === 'function') {
        windowTarget.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
      }
    } catch (err: unknown) {
      // Silently discard abort errors and stale-generation runs.
      if (isAbortError(err)) return
      if (gen !== generation) return

      const isNetwork = err instanceof NetworkError
      setState({
        phase: isNetwork ? 'offline' : 'error',
        // Preserve previous lastSyncedAt on error.
      })
    } finally {
      // Clear the controller reference only if it still belongs to this generation.
      if (currentController === controller) {
        currentController = null
      }
    }
  }

  function requestSync(): void {
    if (activeUserId === null) return

    if (inFlightPromise !== null) {
      rerunRequested = true
      return
    }

    const gen = generation

    const p: Promise<void> = (async () => {
      do {
        rerunRequested = false
        await runSync(gen)
      } while (rerunRequested && activeUserId !== null && gen === generation)
    })().finally(() => {
      // Only clear if this promise is still the current one.
      if (inFlightPromise === p) {
        inFlightPromise = null
      }
    })

    inFlightPromise = p
  }

  // --- public API -------------------------------------------------------------

  function start(userId: string): void {
    if (activeUserId === userId) return

    // Stop any existing session first.
    stop()

    activeUserId = userId

    // Attach listeners.
    if (windowTarget) {
      windowTarget.addEventListener('online', handleOnline)
      windowTarget.addEventListener(OUTBOX_CHANGED_EVENT, handleOutboxChanged)
    }
    if (documentTarget) {
      documentTarget.addEventListener('visibilitychange', handleVisibilityChange)
    }

    const myGeneration = generation

    // Load meta first, then trigger initial sync. This avoids a stale meta read
    // overwriting the state of a completed sync that finishes before getMeta resolves.
    void resolveStore!()
      .then(async (store) => {
        if (myGeneration !== generation) return
        const meta = await store.getMeta()
        if (myGeneration !== generation) return
        setState({
          lastSyncedAt: meta.lastSyncedAt,
          memoryOnly: store.memoryOnly,
        })
      })
      .catch(() => {
        // Non-critical: state stays at defaults; still trigger sync below.
      })
      .then(() => {
        if (myGeneration !== generation) return
        requestSync()
      })
  }

  function stop(): void {
    // Remove listeners.
    if (windowTarget) {
      windowTarget.removeEventListener('online', handleOnline)
      windowTarget.removeEventListener(OUTBOX_CHANGED_EVENT, handleOutboxChanged)
    }
    if (documentTarget) {
      documentTarget.removeEventListener('visibilitychange', handleVisibilityChange)
    }

    activeUserId = null
    rerunRequested = false
    generation++

    // Abort any in-flight fetch so stale responses are never applied.
    if (currentController !== null) {
      currentController.abort()
      currentController = null
    }

    // Drop the old in-flight promise so a new user session is not blocked by an
    // unresolved fetch from the previous one. The old promise's `.finally` only
    // clears `inFlightPromise` when it still matches its own promise, so this
    // never clobbers a newer run.
    inFlightPromise = null

    // Reset state to idle.
    setState({ phase: 'idle', lastSyncedAt: null, memoryOnly: false })
  }

  function syncNow(): Promise<void> {
    if (activeUserId === null) return Promise.resolve()

    if (inFlightPromise !== null) {
      rerunRequested = true
      return inFlightPromise
    }

    const gen = generation

    const p: Promise<void> = (async () => {
      do {
        rerunRequested = false
        // Manual sync always attempts the network even when navigator.onLine is
        // false, so a browser falsely reporting offline cannot permanently block
        // recovery via the "Sync now"/"Retry sync" buttons.
        await runSync(gen, true)
      } while (rerunRequested && activeUserId !== null && gen === generation)
    })().finally(() => {
      if (inFlightPromise === p) {
        inFlightPromise = null
      }
    })

    inFlightPromise = p
    return p
  }

  function notifyMutation(): void {
    requestSync()
  }

  function getState(): SyncState {
    return { ...state }
  }

  function subscribe(listener: (state: SyncState) => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  return {
    start,
    stop,
    syncNow,
    notifyMutation,
    getState,
    subscribe,
  }
}
