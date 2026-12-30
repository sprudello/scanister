/**
 * Client outbox (E2-S3): queue mutations offline, flush them idempotently when
 * online. Each mutation carries a `clientMutationId` so the server can replay
 * without duplicates. Failed items retry with exponential backoff; validation
 * errors mark items failed until manual retry.
 */

import type { CatalogueStore } from './CatalogueStore'
import { getCatalogueStore } from './CatalogueStore'
import type { MutationRequest, MutationResponse } from '../api/sync'
import { submitSyncMutation } from '../api/sync'
import { ApiError } from '../api/client'
import { isNetworkError } from '../lib/errors'
import type { OutboxRecord, PendingMutationType } from './schema'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type OutboxInput = {
  type: PendingMutationType
  payload?: Record<string, unknown>
  fullBlob?: Blob
  previewBlob?: Blob
  name?: string
  scanTime?: string
  createdAt?: string
  /**
   * Caller-supplied client mutation ID. Only accepted when it is a non-empty
   * trimmed string; otherwise a fresh ID is generated. Lets an online composite
   * request that hit a network error be retried with the SAME id so the server
   * idempotency key stays stable.
   */
  clientMutationId?: string
}

export type FlushSummary = {
  applied: number
  replayed: number
  pending: number
  failed: number
}

export type FlushOptions = {
  store?: CatalogueStore
  submit?: (body: MutationRequest, signal?: AbortSignal) => Promise<MutationResponse>
  now?: () => number
  random?: () => number
  force?: boolean
  signal?: AbortSignal
  /**
   * When false, the outbox-changed event is not dispatched after items were
   * applied/replayed (the summary is still returned). Defaults to dispatching.
   * SyncManager passes false for its in-flight flush so the dispatch does not
   * re-trigger itself and cause a redundant second sync run.
   */
  dispatchEvent?: boolean
}

/** Options for {@link enqueueOutboxMutations}. */
export type OutboxBatchOptions = {
  /**
   * When false, the outbox-changed event is not dispatched after a successful
   * batch write (the records are still returned). Defaults to dispatching.
   */
  dispatchEvent?: boolean
}

/** Event dispatched on `window` whenever an outbox item is written or removed. */
export const OUTBOX_CHANGED_EVENT = 'scanister:outbox-changed'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Resolve the catalogue store lazily; injected store wins. */
async function resolveStore(store?: CatalogueStore): Promise<CatalogueStore> {
  return store ?? (await getCatalogueStore())
}

/** Create a unique client mutation ID (UUID when available, else random hex). */
export function createClientMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // Fallback: random hex string (no insecure secret use; just uniqueness).
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** True when the caller supplied a non-empty trimmed client mutation ID. */
function hasSuppliedClientMutationId(input: OutboxInput): boolean {
  const supplied = input.clientMutationId
  return typeof supplied === 'string' && supplied.trim().length > 0
}

/**
 * Resolve the client mutation ID for an enqueue input: use the caller-supplied
 * id when it is a non-empty trimmed string (so a retried composite request keeps
 * the same server idempotency key), otherwise generate a fresh one. Callers must
 * check {@link hasSuppliedClientMutationId} against the existing outbox first so
 * a supplied id never silently overwrites an existing record.
 */
function resolveClientMutationId(input: OutboxInput): string {
  const supplied = input.clientMutationId
  if (typeof supplied === 'string' && supplied.trim().length > 0) return supplied
  return createClientMutationId()
}

/** Payload fields that may reference a local temp ID and get alias-rewritten. */
const ALIAS_FIELDS = ['brandId', 'flavourId', 'editionId'] as const

/**
 * Rewrite `brandId`/`flavourId`/`editionId` payload fields that still hold a
 * local temp ID (`local-...`) to the server ID remembered in this store's alias
 * map. Runs inside the per-store serialization lock, so an in-flight flush that
 * finished just before this enqueue has already recorded its aliases and they
 * are applied here atomically with the write. `localId` itself is never
 * rewritten and no other field or blob is touched; the payload object is only
 * copied when at least one field changes. Returns the input payload unchanged
 * when nothing was rewritten.
 */
function rewritePayloadAliases(
  store: CatalogueStore,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const map = aliasMaps.get(store)
  if (!map || map.size === 0) return payload

  let changed = false
  const updated = { ...payload }
  for (const field of ALIAS_FIELDS) {
    const value = updated[field]
    if (typeof value === 'string' && value.startsWith('local-')) {
      const alias = map.get(value)
      if (alias !== undefined) {
        updated[field] = alias
        changed = true
      }
    }
  }
  return changed ? updated : payload
}

/** Convert a Blob to base64 using chunked String.fromCharCode + btoa. */
export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer !== 'function') {
    throw new Error('Unsupported blob encoding')
  }
  const buffer = await blob.arrayBuffer()
  const bytes = new Uint8Array(buffer)

  // Chunk to avoid stack overflow on large arrays.
  const CHUNK_SIZE = 0x8000 // 32 KiB
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE)
    binary += String.fromCharCode(...chunk)
  }

  if (typeof btoa !== 'function') {
    throw new Error('Unsupported blob encoding')
  }
  return btoa(binary)
}

/** Exponential backoff delay with jitter (capped at 60s). */
export function backoffDelayMs(attempt: number, random?: () => number): number {
  const rand = random ?? Math.random
  if (attempt < 1) attempt = 1
  const base = 1000 * Math.pow(2, attempt - 1)
  const capped = Math.min(base, 60000)
  const jitter = Math.floor(capped * 0.5 * rand())
  return capped + jitter
}

/** Sort comparator for deterministic outbox order. */
function bySequenceThenCreatedAt(a: OutboxRecord, b: OutboxRecord): number {
  const seqA = a.sequence ?? Number.MAX_SAFE_INTEGER
  const seqB = b.sequence ?? Number.MAX_SAFE_INTEGER
  if (seqA !== seqB) return seqA - seqB

  const createdA = a.createdAt ?? ''
  const createdB = b.createdAt ?? ''
  if (createdA !== createdB) return createdA.localeCompare(createdB)

  return a.clientMutationId.localeCompare(b.clientMutationId)
}

/** True when an error is retryable (network, 408/429/5xx). */
function isRetryableError(err: unknown): boolean {
  if (isNetworkError(err)) return true
  if (err instanceof ApiError) {
    return err.status === 408 || err.status === 429 || err.status >= 500
  }
  return false
}

/** True when an error is an abort. */
function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError'
}

/** True when the session was invalidated (401/UNAUTHENTICATED). */
function isUnauthorizedError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.code === 'UNAUTHENTICATED')
}

// ---------------------------------------------------------------------------
// Per-store serialization
// ---------------------------------------------------------------------------

/**
 * Serialize outbox operations per store object so concurrent calls on the same
 * store run sequentially in call order (distinct monotonic sequences, no
 * overlapping flushes double-submitting an item). A rejection reaches its
 * caller but never breaks the chain for later calls. Different stores run
 * independently.
 */
const storeChains = new WeakMap<CatalogueStore, Promise<void>>()

function serializeOnStore<T>(store: CatalogueStore, operation: () => Promise<T>): Promise<T> {
  const previous = storeChains.get(store) ?? Promise.resolve()
  const run = previous.then(operation, operation)
  // Swallow rejections on the chain tail so later operations still run; the
  // caller still sees the rejection through `run`.
  storeChains.set(
    store,
    run.then(
      () => undefined,
      () => undefined,
    ),
  )
  return run
}

/** Dispatch the outbox-changed event when a window is available. */
export function dispatchOutboxChanged(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try {
    window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
  } catch {
    // A failing listener must not break the enqueue.
  }
}

/**
 * In-memory alias map per store instance: local temp ID -> server ID assigned
 * by the server for a CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION or atomic
 * CREATE_EDITION_FIND mutation. Kept in a WeakMap so it is garbage-collected
 * with the store and does not survive a page reload (flow state intentionally
 * resets).
 */
const aliasMaps = new WeakMap<CatalogueStore, Map<string, string>>()

/** Remember that `localId` resolved to `serverId` for this store instance. */
function rememberAlias(store: CatalogueStore, localId: string, serverId: string): void {
  let map = aliasMaps.get(store)
  if (!map) {
    map = new Map()
    aliasMaps.set(store, map)
  }
  map.set(localId, serverId)
}

/**
 * Resolve a local temp ID (`local-...`) to the server ID remembered for it in
 * this store's alias map. Returns the input unchanged when it is not a temp ID
 * or no alias is known. Never throws on normal use.
 */
export async function resolveLocalId(localId: string, store?: CatalogueStore): Promise<string> {
  if (!localId.startsWith('local-')) return localId

  try {
    const resolved = await resolveStore(store)
    const map = aliasMaps.get(resolved)
    return map?.get(localId) ?? localId
  } catch {
    // Never throw on normal use; fall back to the input.
    return localId
  }
}

/**
 * Rewrite temp IDs (`brandId`/`flavourId`/`editionId`) that still reference a
 * local temp ID, persist the updated records, and update the caller's snapshot
 * entries so later iterations submit the reconciled payloads. The item with
 * `currentId` is skipped (it was just acked and is about to be deleted). All
 * writes pass `epoch` as `expectedEpoch` so a logout/clearAll mid-flush skips
 * them instead of resurrecting cleared items.
 */
async function reconcileTempIds(
  store: CatalogueStore,
  items: OutboxRecord[],
  currentId: string,
  localId: string,
  serverId: string,
  epoch: number,
): Promise<void> {
  for (const item of items) {
    if (item.clientMutationId === currentId) continue

    const payload = item.payload ?? {}
    let changed = false
    const updatedPayload = { ...payload }

    // Rewrite brandId/flavourId/editionId when they match the temp local ID.
    for (const field of ['brandId', 'flavourId', 'editionId'] as const) {
      if (updatedPayload[field] === localId) {
        updatedPayload[field] = serverId
        changed = true
      }
    }

    if (changed) {
      await store.putOutboxItem({ ...item, payload: updatedPayload }, epoch)
      // Keep the flush snapshot in sync so later iterations submit the
      // reconciled payload instead of the stale one.
      item.payload = updatedPayload
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Enqueue a new mutation in the outbox. */
export async function enqueueOutboxMutation(
  input: OutboxInput,
  store?: CatalogueStore,
): Promise<OutboxRecord> {
  const resolved = await resolveStore(store)
  // Capture the epoch BEFORE queueing so an op that runs behind an in-flight
  // flush can detect a clearAll (logout/401) that already happened and skip
  // instead of capturing the post-clear epoch and resurrecting records.
  const startEpoch = resolved.getDataEpoch()
  return serializeOnStore(resolved, async () => {
    // A clearAll that ran while this op was queued invalidated it: do not read,
    // write or dispatch anything.
    if (resolved.getDataEpoch() !== startEpoch) throw new Error('Outbox was cleared')

    const epoch = startEpoch
    const existing = await resolved.listOutboxItems()

    // A caller-supplied id must never silently overwrite an existing record:
    // reject instead of clobbering the stored item and its blobs.
    if (hasSuppliedClientMutationId(input)) {
      const suppliedId = input.clientMutationId as string
      if (existing.some((item) => item.clientMutationId === suppliedId)) {
        throw new Error('Outbox item already exists')
      }
    }

    // Compute next sequence number.
    let maxSeq = 0
    for (const item of existing) {
      if (item.sequence !== undefined && item.sequence > maxSeq) {
        maxSeq = item.sequence
      }
    }
    const sequence = maxSeq + 1

    const createdAt = input.createdAt ?? new Date().toISOString()
    const clientMutationId = resolveClientMutationId(input)

    const record: OutboxRecord = {
      clientMutationId,
      type: input.type,
      payload: rewritePayloadAliases(resolved, input.payload ?? {}),
      status: 'pending',
      error: null,
      name: input.name,
      scanTime: input.scanTime,
      createdAt,
      sequence,
      attempts: 0,
      nextRetryAt: null,
      ...(input.fullBlob !== undefined ? { fullBlob: input.fullBlob } : {}),
      ...(input.previewBlob !== undefined ? { previewBlob: input.previewBlob } : {}),
    }

    await resolved.putOutboxItem(record, epoch)
    dispatchOutboxChanged()
    return record
  })
}

/** List all outbox items sorted deterministically. */
export async function listOutboxItems(store?: CatalogueStore): Promise<OutboxRecord[]> {
  const resolved = await resolveStore(store)
  const items = await resolved.listOutboxItems()
  return items.sort(bySequenceThenCreatedAt)
}

/**
 * Enqueue a batch of mutations in the outbox. All records share one data epoch
 * and receive distinct consecutive sequence numbers; the whole batch is written
 * under a single per-store serialization lock so concurrent callers cannot
 * interleave sequences. On any write failure (e.g. quota) already-written
 * records are rolled back best-effort before rethrowing. Dispatches the
 * outbox-changed event exactly once on full success unless `options.dispatchEvent`
 * is false. Returns an empty array for an empty input batch without touching
 * the store or dispatching. The epoch is captured BEFORE queueing so a batch
 * that runs behind an in-flight flush detects a clearAll (logout/401) and throws
 * instead of capturing the post-clear epoch and resurrecting records.
 */
export async function enqueueOutboxMutations(
  inputs: OutboxInput[],
  store?: CatalogueStore,
  options?: OutboxBatchOptions,
): Promise<OutboxRecord[]> {
  if (inputs.length === 0) return []

  const resolved = await resolveStore(store)
  // Capture the epoch BEFORE queueing so an op that runs behind an in-flight
  // flush can detect a clearAll (logout/401) that already happened and skip
  // instead of capturing the post-clear epoch and resurrecting records.
  const startEpoch = resolved.getDataEpoch()
  return serializeOnStore(resolved, async () => {
    // A clearAll that ran while this op was queued invalidated it: do not read,
    // write or dispatch anything.
    if (resolved.getDataEpoch() !== startEpoch) throw new Error('Outbox was cleared')

    const epoch = startEpoch
    const existing = await resolved.listOutboxItems()

    // A caller-supplied id must never silently overwrite an existing record:
    // reject before writing anything so the batch is atomic (no partial writes).
    // Track every id claimed by this batch too, so two inputs sharing one
    // explicit id cannot overwrite each other's record/blobs.
    const seenIds = new Set<string>(existing.map((item) => item.clientMutationId))

    // First pass: validate caller-supplied ids against pre-existing outbox ids
    // and previously supplied ids in this batch. Generated ids are resolved in
    // the second pass (they must not collide with anything either).
    for (const input of inputs) {
      if (!hasSuppliedClientMutationId(input)) continue
      const suppliedId = input.clientMutationId as string
      if (seenIds.has(suppliedId)) {
        throw new Error('Outbox item already exists')
      }
      seenIds.add(suppliedId)
    }

    // Compute next sequence number; each input gets maxSeq + 1 + index so the
    // batch occupies a deterministic consecutive range in input order.
    let maxSeq = 0
    for (const item of existing) {
      if (item.sequence !== undefined && item.sequence > maxSeq) {
        maxSeq = item.sequence
      }
    }

    const records: OutboxRecord[] = []
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i]
      const createdAt = input.createdAt ?? new Date().toISOString()
      const clientMutationId = resolveClientMutationId(input)

      // Caller-supplied ids were validated in the first pass and are already
      // in seenIds, so skip the collision check for them. Generated ids must
      // not collide with pre-existing or earlier batch ids.
      if (!hasSuppliedClientMutationId(input)) {
        if (seenIds.has(clientMutationId)) {
          throw new Error('Outbox item already exists')
        }
        seenIds.add(clientMutationId)
      }

      const record: OutboxRecord = {
        clientMutationId,
        type: input.type,
        payload: rewritePayloadAliases(resolved, input.payload ?? {}),
        status: 'pending',
        error: null,
        name: input.name,
        scanTime: input.scanTime,
        createdAt,
        sequence: maxSeq + 1 + i,
        attempts: 0,
        nextRetryAt: null,
        ...(input.fullBlob !== undefined ? { fullBlob: input.fullBlob } : {}),
        ...(input.previewBlob !== undefined ? { previewBlob: input.previewBlob } : {}),
      }

      records.push(record)
    }

    // Write all records under the same epoch. If the epoch changes mid-batch
    // (logout/clearAll/user-switch), stop immediately; clearAll already cleared
    // the outbox so there is nothing to roll back.
    const written: OutboxRecord[] = []
    for (const record of records) {
      if (resolved.getDataEpoch() !== epoch) {
        throw new Error('Outbox was cleared')
      }

      try {
        await resolved.putOutboxItem(record, epoch)
        // The store guard may have silently skipped this write because the
        // epoch changed mid-batch (logout/clearAll/user-switch). Detect that
        // here: clearAll already cleared the outbox, so there is nothing to
        // roll back — throw instead of counting the record as written.
        if (resolved.getDataEpoch() !== epoch) {
          throw new Error('Outbox was cleared')
        }
        written.push(record)
      } catch (err: unknown) {
        // Epoch changed mid-batch: clearAll already cleared the outbox, so
        // there is nothing to roll back. Rethrow without rollback.
        if (err instanceof Error && err.message === 'Outbox was cleared') {
          throw err
        }

        // Roll back already-written records best-effort. If the epoch changed
        // during rollback, stale writes are already skipped by the store guard.
        if (resolved.getDataEpoch() === epoch) {
          for (const w of written) {
            try {
              await resolved.deleteOutboxItem(w.clientMutationId, epoch)
            } catch {
              // Best-effort; swallow rollback failures so the original error propagates.
            }
          }
        }
        throw err
      }
    }

    // Final epoch check before dispatching: a clearAll that landed during the
    // last put would otherwise trigger a flush of a cleared outbox.
    if (resolved.getDataEpoch() !== epoch) {
      throw new Error('Outbox was cleared')
    }

    if (options?.dispatchEvent !== false) {
      dispatchOutboxChanged()
    }
    return records
  })
}

/** Remove an outbox item and its blobs. */
export async function removeOutboxItem(
  clientMutationId: string,
  store?: CatalogueStore,
  options?: { dispatchEvent?: boolean },
): Promise<void> {
  const resolved = await resolveStore(store)
  return serializeOnStore(resolved, async () => {
    const epoch = resolved.getDataEpoch()
    await resolved.deleteOutboxItem(clientMutationId, epoch)
    if (options?.dispatchEvent !== false) {
      dispatchOutboxChanged()
    }
  })
}

/** Reset a failed item to pending for manual retry. */
export async function retryOutboxItem(
  clientMutationId: string,
  store?: CatalogueStore,
): Promise<void> {
  const resolved = await resolveStore(store)
  // Capture the epoch BEFORE queueing so an op that runs behind an in-flight
  // flush can detect a clearAll (logout/401) and skip instead of capturing the
  // post-clear epoch and resurrecting records.
  const startEpoch = resolved.getDataEpoch()
  return serializeOnStore(resolved, async () => {
    // A clearAll that ran while this op was queued invalidated it: retrying a
    // cleared outbox is a no-op (do not read or write anything).
    if (resolved.getDataEpoch() !== startEpoch) return

    const epoch = startEpoch
    const items = await resolved.listOutboxItems()
    const record = items.find((item) => item.clientMutationId === clientMutationId)

    if (record) {
      await resolved.putOutboxItem(
        {
          ...record,
          status: 'pending',
          error: null,
          attempts: 0,
          nextRetryAt: null,
        },
        epoch,
      )
      dispatchOutboxChanged()
    }
  })
}

/** Flush pending mutations to the server. */
export async function flushOutbox(options?: FlushOptions): Promise<FlushSummary> {
  const store = await resolveStore(options?.store)
  return serializeOnStore(store, () => runFlush(store, options))
}

async function runFlush(store: CatalogueStore, options?: FlushOptions): Promise<FlushSummary> {
  const submit = options?.submit ?? submitSyncMutation
  const now = options?.now ?? (() => Date.now())
  const random = options?.random ?? Math.random
  const force = options?.force ?? false
  const signal = options?.signal

  let applied = 0
  let replayed = 0

  // Capture the epoch once; a logout/clearAll/user-switch during this flush
  // bumps it and every subsequent write is skipped by the store guard.
  const epoch = store.getDataEpoch()

  // Snapshot items sorted.
  const items = await listOutboxItems(store)

  for (let i = 0; i < items.length; i++) {
    if (signal?.aborted || store.getDataEpoch() !== epoch) break

    const item = items[i]

    // Failed items are not auto-retried; they stay failed until manual retry.
    if (item.status === 'failed') {
      break
    }

    // Only process pending or sending items.
    if (item.status !== 'pending' && item.status !== 'sending') {
      continue
    }

    // Skip items with a future nextRetryAt unless forced.
    if (!force && item.nextRetryAt) {
      const retryTime = Date.parse(item.nextRetryAt)
      if (retryTime > now()) {
        break
      }
    }

    // Mark as sending.
    await store.putOutboxItem({ ...item, status: 'sending', error: null }, epoch)

    try {
      // Build request payload.
      const payload = item.payload ?? {}
      const body: MutationRequest = {
        clientMutationId: item.clientMutationId,
        type: item.type,
        payload,
      }

      // CREATE_FIND, CREATE_EDITION_FIND and ADD_EDITION_PHOTO require both
      // blobs; mark failed if missing.
      if (
        item.type === 'CREATE_FIND' ||
        item.type === 'CREATE_EDITION_FIND' ||
        item.type === 'ADD_EDITION_PHOTO'
      ) {
        if (!item.fullBlob || !item.previewBlob) {
          await store.putOutboxItem(
            {
              ...item,
              status: 'failed',
              error: 'VALIDATION_ERROR',
              attempts: item.attempts ?? 0,
            },
            epoch,
          )
          break
        }

        // Convert blobs to base64.
        const fullBase64 = await blobToBase64(item.fullBlob)
        const previewBase64 = await blobToBase64(item.previewBlob)
        body.photo = { fullBase64, previewBase64 }
      }

      // Submit to server.
      const response = await submit(body, signal)

      // If the epoch changed while submit was in flight (logout/clearAll), do
      // not delete/reconcile/re-add anything; break so no extra submits run.
      if (store.getDataEpoch() !== epoch) {
        break
      }

      // Success: count and delete the item.
      if (response.status === 'replayed') {
        replayed++
      } else {
        applied++
      }

      // Reconcile temp IDs for created entities. CREATE_EDITION_FIND creates an
      // edition whose server id is returned as result.id; queued records such as
      // ATTACH_EAN may still reference the local edition id and must be rewritten.
      const resultId = response.result.id
      if (typeof resultId === 'string') {
        const localId =
          typeof payload.localId === 'string' ? payload.localId : item.clientMutationId

        if (resultId !== localId) {
          // Reconcile for CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION and the
          // atomic CREATE_EDITION_FIND (its result.id is the server edition id).
          if (
            item.type === 'CREATE_BRAND' ||
            item.type === 'CREATE_FLAVOUR' ||
            item.type === 'CREATE_EDITION' ||
            item.type === 'CREATE_EDITION_FIND'
          ) {
            await reconcileTempIds(store, items, item.clientMutationId, localId, resultId, epoch)
            // Remember the alias so later lookups (e.g. resolveLocalId) can
            // map the temp ID back to the server ID for this store instance.
            rememberAlias(store, localId, resultId)
          }
        }
      }

      // Delete the outbox item after successful ack.
      await store.deleteOutboxItem(item.clientMutationId, epoch)
    } catch (err: unknown) {
      // Abort or 401/UNAUTHENTICATED: leave item pending and break without
      // failing it; the session is gone or was aborted on purpose.
      if (signal?.aborted || isAbortError(err) || isUnauthorizedError(err)) {
        await store.putOutboxItem({ ...item, status: 'pending', error: item.error ?? null }, epoch)
        break
      }

      const attempts = (item.attempts ?? 0) + 1

      // Retryable error: exponential backoff.
      if (isRetryableError(err)) {
        const delay = backoffDelayMs(attempts, random)
        const nextRetryAt = new Date(now() + delay).toISOString()
        const error = err instanceof ApiError ? err.code || 'ERROR' : 'NETWORK_ERROR'

        await store.putOutboxItem(
          {
            ...item,
            status: 'pending',
            error,
            attempts,
            nextRetryAt,
          },
          epoch,
        )
        break
      }

      // Non-retryable error: mark failed.
      const error = err instanceof ApiError ? err.code || 'ERROR' : 'VALIDATION_ERROR'

      await store.putOutboxItem(
        {
          ...item,
          status: 'failed',
          error,
          attempts,
          nextRetryAt: null,
        },
        epoch,
      )
      break
    }
  }

  // Count remaining items by status.
  const remaining = await listOutboxItems(store)
  let pending = 0
  let failed = 0

  for (const item of remaining) {
    if (item.status === 'failed') {
      failed++
    } else if (item.status === 'pending' || item.status === 'sending') {
      pending++
    }
  }

  // Dispatch outbox-changed when items were applied/replayed or deleted,
  // unless the caller suppressed it (SyncManager's in-flight flush passes
  // `dispatchEvent: false` so its own event does not trigger a redundant rerun).
  if ((applied > 0 || replayed > 0) && options?.dispatchEvent !== false) {
    dispatchOutboxChanged()
  }

  return { applied, replayed, pending, failed }
}
