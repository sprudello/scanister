/**
 * Pending scans store (E2-S5): offline queue of scanned-but-unresolved EAN
 * codes, kept in IndexedDB with a memory-only fallback when IndexedDB is
 * unavailable.
 *
 * - Records are keyed by EAN (`ean` keyPath). Saving the same EAN twice
 *   dedupes: the first `scannedAt` and `createdAt` survive, drafts merge, and
 *   `updatedAt` moves to now.
 * - Drafts are sanitized on write: only non-empty trimmed strings are kept,
 *   each bounded by a per-field length cap (names 120, place text/country 200,
 *   clientFoundAt 64); an empty draft is omitted entirely.
 * - `resolvePendingScan` mirrors the ADR-006 resolution order (sync first, then
 *   local catalogue, then OFF via cache/rate limiter/direct call) but never
 *   deletes or mutates the pending record itself.
 * - `createPendingScanDraftMutations` turns a pending scan's draft into the
 *   four outbox mutations (CREATE_BRAND -> CREATE_FLAVOUR -> CREATE_EDITION ->
 *   ATTACH_EAN) that create the product offline and attach the code to it.
 * - All operations on one store instance run through a per-store promise queue,
 *   so a `clear()` issued before a later `list()` sees the cleared state and
 *   concurrent saves cannot interleave their read-modify-write steps.
 * - A data epoch (persisted in localStorage for IDB stores) guards writes: a
 *   `clear()` bumps it first, and any save/update that captured an earlier
 *   epoch skips its write instead of resurrecting cleared records. When
 *   localStorage is available the epoch is shared across tabs, so a `clear()`
 *   in one tab invalidates queued writes in the others too.
 */

import type { EanLookup } from '../api/catalog'
import { ApiError } from '../api/client'
import { isNetworkError } from '../lib/errors'
import { isValidEanCode } from '../scanner/eanCode'
import { resolveEan } from '../scanner/EanLookup'
import type { EanLookupOutcome } from '../scanner/EanLookup'
import type { OffProduct } from './eanCache'
import type { CatalogueStore } from './CatalogueStore'
import { getCatalogueStore } from './CatalogueStore'
import type { OutboxBatchOptions, OutboxInput } from './Outbox'
import type { OutboxRecord } from './schema'
import {
  createClientMutationId,
  dispatchOutboxChanged,
  enqueueOutboxMutations,
  removeOutboxItem,
} from './Outbox'

// ---------------------------------------------------------------------------
// Public constants and types
// ---------------------------------------------------------------------------

/** Name of the IndexedDB pending-scans database. */
export const PENDING_SCANS_DB_NAME = 'scanister-pending-scans'

/** Schema version; bump only together with an onupgradeneeded migration. */
export const PENDING_SCANS_DB_VERSION = 1

/** The single object store of the pending-scans database (keyPath `ean`). */
export const PENDING_SCANS_STORE_NAME = 'pendingScans'

/** localStorage key prefix for the persisted data epoch of an IDB-backed store. */
export const PENDING_SCANS_EPOCH_PREFIX = 'scanister.pendingScansEpoch'

/** Maximum length kept for draft name fields (brand/flavour/edition). */
export const MAX_DRAFT_NAME_LENGTH = 120

/** Maximum length kept for find draft place text/country. */
export const MAX_FIND_FIELD_LENGTH = 200

/** Maximum length kept for the client-found-at timestamp string. */
export const MAX_CLIENT_FOUND_AT_LENGTH = 64

/** Event dispatched on `window` whenever a pending scan is saved, updated or removed. */
export const PENDING_SCANS_CHANGED_EVENT = 'scanister:pending-scans-changed'

/** Optional place/find details captured while scanning offline. */
export type PendingScanFindDraft = {
  placeText?: string
  placeCountry?: string
  clientFoundAt?: string
}

/** Manual product details entered for a pending scan. */
export type PendingScanDraft = {
  brandName?: string
  flavourName?: string
  editionName?: string
  find?: PendingScanFindDraft
}

/** One stored pending scan record. */
export type PendingScan = {
  ean: string
  scannedAt: string
  draft?: PendingScanDraft
  createdAt: string
  updatedAt: string
}

/** Input for {@link PendingScansStore.save}. */
export type PendingScanInput = {
  ean: string
  scannedAt?: string
  draft?: PendingScanDraft
}

/** Options for {@link openPendingScansStore}. */
export type PendingScansStoreOptions = {
  /** Database name; defaults to {@link PENDING_SCANS_DB_NAME}. */
  name?: string
  /** Schema version; defaults to {@link PENDING_SCANS_DB_VERSION}. */
  version?: number
  /**
   * IDBFactory to use. Pass `null` to force the memory-only fallback, or a
   * factory whose `open` fails to exercise the fallback path.
   */
  indexedDBFactory?: IDBFactory | null
}

/** The pending-scans store interface (IDB-backed or memory-only). */
export type PendingScansStore = {
  /** True when running on the in-memory fallback instead of IndexedDB. */
  readonly memoryOnly: boolean
  /** Current data epoch; bumped by `clear()` so stale writes are skipped. */
  getDataEpoch(): number
  list(): Promise<PendingScan[]>
  get(ean: string): Promise<PendingScan | null>
  save(input: PendingScanInput): Promise<PendingScan>
  updateDraft(ean: string, draft: PendingScanDraft): Promise<PendingScan | null>
  delete(ean: string): Promise<void>
  clear(): Promise<void>
  close(): void
}

/** Outcome of {@link resolvePendingScan}. */
export type PendingResolution =
  | { status: 'local'; ean: EanLookup }
  | { status: 'off'; product: OffProduct; cached: boolean }
  | { status: 'not-found' }
  | { status: 'rate-limited'; retryAfterMs: number }
  | { status: 'offline' }
  | { status: 'error' }

/** Injectable dependencies for {@link resolvePendingScan}. */
export type ResolvePendingOptions = {
  /** Sync step run before any lookup; failures are ignored (offline-first). */
  sync?: () => Promise<void>
  /** Local catalogue lookup; defaults to the local CatalogueStore. */
  localLookup?: (ean: string) => Promise<EanLookup | null>
  /** OFF resolution; defaults to `resolveEan` with a throwing local lookup. */
  resolveOff?: (ean: string) => Promise<EanLookupOutcome>
}

/** Local ids and client mutation ids created by draft mutations. */
export type PendingDraftMutationIds = {
  brandId: string
  flavourId: string
  editionId: string
  clientMutationIds: string[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Current time as an ISO string; one call per operation keeps stamps equal. */
function nowIso(): string {
  return new Date().toISOString()
}

/** Promisify an IDBRequest. */
function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

/** Resolve when a transaction completes successfully; reject on abort/error. */
function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
  })
}

/** Trim a string value; non-strings become undefined. */
function trimmedString(value: unknown, maxLength?: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  // Bound stored records: slice after trim so oversized input never reaches IDB.
  const bounded = maxLength !== undefined ? trimmed.slice(0, maxLength) : trimmed
  return bounded.length > 0 ? bounded : undefined
}

/** Sanitize one find draft object; returns undefined when nothing is kept. */
function sanitizeFindDraft(find: unknown): PendingScanFindDraft | undefined {
  if (!isPlainObject(find)) return undefined

  const placeText = trimmedString(find.placeText, MAX_FIND_FIELD_LENGTH)
  const placeCountry = trimmedString(find.placeCountry, MAX_FIND_FIELD_LENGTH)
  const clientFoundAt = trimmedString(find.clientFoundAt, MAX_CLIENT_FOUND_AT_LENGTH)

  if (placeText === undefined && placeCountry === undefined && clientFoundAt === undefined) {
    return undefined
  }

  const result: PendingScanFindDraft = {}
  if (placeText !== undefined) result.placeText = placeText
  if (placeCountry !== undefined) result.placeCountry = placeCountry
  if (clientFoundAt !== undefined) result.clientFoundAt = clientFoundAt
  return result
}

/**
 * Sanitize a draft: keep only non-empty trimmed strings for the name fields,
 * each truncated to {@link MAX_DRAFT_NAME_LENGTH}; the find object survives only
 * when at least one of its fields is kept (place text/country bounded by
 * {@link MAX_FIND_FIELD_LENGTH}, clientFoundAt by {@link MAX_CLIENT_FOUND_AT_LENGTH}).
 * Returns undefined when nothing remains, so callers can omit the draft.
 */
function sanitizeDraft(draft: unknown): PendingScanDraft | undefined {
  if (!isPlainObject(draft)) return undefined

  const brandName = trimmedString(draft.brandName, MAX_DRAFT_NAME_LENGTH)
  const flavourName = trimmedString(draft.flavourName, MAX_DRAFT_NAME_LENGTH)
  const editionName = trimmedString(draft.editionName, MAX_DRAFT_NAME_LENGTH)
  const find = sanitizeFindDraft(draft.find)

  if (brandName === undefined && flavourName === undefined && editionName === undefined && !find) {
    return undefined
  }

  const result: PendingScanDraft = {}
  if (brandName !== undefined) result.brandName = brandName
  if (flavourName !== undefined) result.flavourName = flavourName
  if (editionName !== undefined) result.editionName = editionName
  if (find) result.find = find
  return result
}

/** Deep-copy a record so callers never mutate stored data. */
function copyRecord(record: PendingScan): PendingScan {
  const copy: PendingScan = {
    ean: record.ean,
    scannedAt: record.scannedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
  if (record.draft !== undefined) {
    const draft: PendingScanDraft = { ...record.draft }
    if (record.draft.find !== undefined) draft.find = { ...record.draft.find }
    copy.draft = draft
  }
  return copy
}

/** Merge `incoming` non-empty fields over `existing` (shallow; find merged). */
function mergeDrafts(
  existing: PendingScanDraft | undefined,
  incoming: PendingScanDraft | undefined,
): PendingScanDraft | undefined {
  if (!incoming) return existing ? { ...existing } : undefined

  const base: PendingScanDraft = existing ? { ...existing } : {}
  if (incoming.brandName !== undefined) base.brandName = incoming.brandName
  if (incoming.flavourName !== undefined) base.flavourName = incoming.flavourName
  if (incoming.editionName !== undefined) base.editionName = incoming.editionName
  if (incoming.find !== undefined) {
    const existingFind = base.find ?? {}
    const mergedFind: PendingScanFindDraft = { ...existingFind }
    if (incoming.find.placeText !== undefined) mergedFind.placeText = incoming.find.placeText
    if (incoming.find.placeCountry !== undefined)
      mergedFind.placeCountry = incoming.find.placeCountry
    if (incoming.find.clientFoundAt !== undefined)
      mergedFind.clientFoundAt = incoming.find.clientFoundAt
    base.find = mergedFind
  }

  return sanitizeDraft(base)
}

/** Sort comparator: newest `scannedAt` first, then EAN ascending. */
function byScannedAtDescThenEanAsc(a: PendingScan, b: PendingScan): number {
  if (a.scannedAt !== b.scannedAt) return a.scannedAt < b.scannedAt ? 1 : -1
  return a.ean.localeCompare(b.ean)
}

/** Dispatch the pending-scans-changed event when a window is available. */
function dispatchPendingScansChanged(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try {
    window.dispatchEvent(new Event(PENDING_SCANS_CHANGED_EVENT))
  } catch {
    // A failing listener must not break the operation.
  }
}

// ---------------------------------------------------------------------------
// Per-store serialization
// ---------------------------------------------------------------------------

/**
 * Serialize operations per store instance so concurrent calls on the same
 * store run sequentially in call order (a `clear()` queued before a later
 * `list()` sees the cleared state; concurrent saves do not interleave their
 * read-modify-write steps). A rejection reaches its caller but never breaks
 * the chain for later calls. Different stores run independently.
 */
const storeChains = new WeakMap<PendingScansStore, Promise<void>>()

function serializeOnStore<T>(store: PendingScansStore, operation: () => Promise<T>): Promise<T> {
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

// ---------------------------------------------------------------------------
// Data epoch persistence (IDB stores share it across tabs via localStorage)
// ---------------------------------------------------------------------------

/**
 * Read the persisted data epoch for a database name from localStorage. Returns
 * null when unavailable (no localStorage, privacy mode, corrupt value) so the
 * in-memory fallback keeps working.
 */
function readPersistedEpoch(storageKey: string): number | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(storageKey)
    if (raw === null) return null
    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed < 0) return null
    return parsed
  } catch {
    return null
  }
}

/** Persist the data epoch for a database name; failures are ignored. */
function writePersistedEpoch(storageKey: string, value: number): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(storageKey, String(value))
  } catch {
    // localStorage unavailable or full: the in-memory epoch still guards writes.
  }
}

// ---------------------------------------------------------------------------
// Shared record logic (used by both the IDB and memory implementations)
// ---------------------------------------------------------------------------

/** Validate an EAN key; throws `Error('Invalid EAN')` for save callers. */
function requireValidEan(ean: string): void {
  if (typeof ean !== 'string' || !isValidEanCode(ean)) throw new Error('Invalid EAN')
}

/** True when the EAN is valid; invalid keys make reads/deletes no-ops. */
function isValidEanKey(ean: unknown): ean is string {
  return typeof ean === 'string' && isValidEanCode(ean)
}

/** Build the record for a new (non-deduped) save. */
function buildNewRecord(input: PendingScanInput, now: string): PendingScan {
  const scannedAt = trimmedString(input.scannedAt) ?? now
  const draft = sanitizeDraft(input.draft)
  const record: PendingScan = { ean: input.ean, scannedAt, createdAt: now, updatedAt: now }
  if (draft !== undefined) record.draft = draft
  return record
}

/** Merge an incoming save into the existing record (dedupe by EAN). */
function buildMergedRecord(
  existing: PendingScan,
  input: PendingScanInput,
  now: string,
): PendingScan {
  // Keep the first scan time unless the stored one is blank.
  const scannedAt = trimmedString(existing.scannedAt) ?? trimmedString(input.scannedAt) ?? now
  const merged = mergeDrafts(existing.draft, sanitizeDraft(input.draft))

  const record: PendingScan = {
    ean: existing.ean,
    scannedAt,
    createdAt: existing.createdAt,
    updatedAt: now,
  }
  if (merged !== undefined) record.draft = merged
  return record
}

// ---------------------------------------------------------------------------
// Memory-only implementation
// ---------------------------------------------------------------------------

/** In-memory fallback with identical semantics to the IDB store. */
class MemoryPendingScansStore implements PendingScansStore {
  readonly memoryOnly = true

  private records = new Map<string, PendingScan>()
  private closed = false

  /** Monotonic epoch guarding writes; bumped by `clear()`. */
  private dataEpoch = 0

  getDataEpoch(): number {
    return this.dataEpoch
  }

  private bumpEpoch(): void {
    this.dataEpoch += 1
  }

  async list(): Promise<PendingScan[]> {
    return serializeOnStore(this, async () => {
      this.requireOpen()
      return [...this.records.values()].map(copyRecord).sort(byScannedAtDescThenEanAsc)
    })
  }

  async get(ean: string): Promise<PendingScan | null> {
    return serializeOnStore(this, async () => {
      this.requireOpen()
      if (!isValidEanKey(ean)) return null
      const record = this.records.get(ean)
      return record ? copyRecord(record) : null
    })
  }

  async save(input: PendingScanInput): Promise<PendingScan> {
    requireValidEan(input.ean)
    return serializeOnStore(this, async () => {
      this.requireOpen()
      const epoch = this.getDataEpoch()
      const now = nowIso()
      const existing = this.records.get(input.ean)
      const record = existing ? buildMergedRecord(existing, input, now) : buildNewRecord(input, now)
      // A clear that ran while this op was queued invalidated the write.
      if (this.getDataEpoch() !== epoch) throw new Error('Pending scans were cleared')
      this.records.set(record.ean, copyRecord(record))
      return copyRecord(record)
    })
  }

  async updateDraft(ean: string, draft: PendingScanDraft): Promise<PendingScan | null> {
    return serializeOnStore(this, async () => {
      this.requireOpen()
      if (!isValidEanKey(ean)) return null
      const epoch = this.getDataEpoch()
      const existing = this.records.get(ean)
      if (!existing) return null

      const sanitized = sanitizeDraft(draft)
      const record: PendingScan = { ...copyRecord(existing), updatedAt: nowIso() }
      if (sanitized !== undefined) {
        record.draft = sanitized
      } else {
        delete record.draft
      }
      // A clear that ran while this op was queued invalidated the write.
      if (this.getDataEpoch() !== epoch) return null
      this.records.set(ean, copyRecord(record))
      return copyRecord(record)
    })
  }

  async delete(ean: string): Promise<void> {
    return serializeOnStore(this, async () => {
      this.requireOpen()
      if (!isValidEanKey(ean)) return
      this.records.delete(ean)
    })
  }

  async clear(): Promise<void> {
    return serializeOnStore(this, async () => {
      this.requireOpen()
      // Bump the epoch FIRST so any stale queued write is skipped.
      this.bumpEpoch()
      this.records.clear()
    })
  }

  close(): void {
    this.closed = true
  }

  private requireOpen(): void {
    if (this.closed) throw new Error('PendingScansStore is closed')
  }
}

// ---------------------------------------------------------------------------
// IDB-backed implementation
// ---------------------------------------------------------------------------

/** IndexedDB-backed pending-scans store. */
class IdbPendingScansStore implements PendingScansStore {
  readonly memoryOnly = false

  private db: IDBDatabase | null = null
  private closed = false

  /** Monotonic epoch guarding writes; bumped by `clear()`. */
  private dataEpoch = 0

  /** localStorage key persisting the epoch so other tabs/instances see bumps. */
  private readonly epochStorageKey: string

  constructor(db: IDBDatabase, name: string) {
    this.db = db
    this.epochStorageKey = `${PENDING_SCANS_EPOCH_PREFIX}:${name}`
  }

  /**
   * Current data epoch, read fresh on every call so bumps made through another
   * store instance on the same database (e.g. another tab's `clear()`) are seen
   * immediately. Falls back to the in-memory value when localStorage is
   * unavailable or corrupt.
   */
  getDataEpoch(): number {
    const persisted = readPersistedEpoch(this.epochStorageKey)
    if (persisted !== null && persisted > this.dataEpoch) {
      // Adopt another instance's bump so later bumps build on it.
      this.dataEpoch = persisted
    }
    return this.dataEpoch
  }

  /** Bump the epoch by one and persist it. Returns the new value. */
  private bumpEpoch(): number {
    const next = this.getDataEpoch() + 1
    this.dataEpoch = next
    writePersistedEpoch(this.epochStorageKey, next)
    return next
  }

  async list(): Promise<PendingScan[]> {
    return serializeOnStore(this, async () => {
      const db = this.requireDb()
      const tx = db.transaction(PENDING_SCANS_STORE_NAME, 'readonly')
      const store = tx.objectStore(PENDING_SCANS_STORE_NAME)
      const records = await requestResult<PendingScan[]>(
        store.getAll() as IDBRequest<PendingScan[]>,
      )
      await txDone(tx)
      return records.map(copyRecord).sort(byScannedAtDescThenEanAsc)
    })
  }

  async get(ean: string): Promise<PendingScan | null> {
    if (!isValidEanKey(ean)) return null
    return serializeOnStore(this, async () => {
      const db = this.requireDb()
      const tx = db.transaction(PENDING_SCANS_STORE_NAME, 'readonly')
      const store = tx.objectStore(PENDING_SCANS_STORE_NAME)
      const record = await requestResult<PendingScan | undefined>(
        store.get(ean) as IDBRequest<PendingScan | undefined>,
      )
      await txDone(tx)
      return record ? copyRecord(record) : null
    })
  }

  async save(input: PendingScanInput): Promise<PendingScan> {
    requireValidEan(input.ean)
    return serializeOnStore(this, async () => {
      const db = this.requireDb()
      // Capture the epoch BEFORE reading so a clear that runs while this op is
      // between the read and the write cannot be undone by re-adding the record.
      const epoch = this.getDataEpoch()
      const now = nowIso()

      // One readwrite transaction: read inside get's onsuccess, compute the
      // merged/new record, put it, then await txDone. Two concurrent saves
      // therefore merge without losing the first scannedAt/createdAt or draft
      // fields (the second save sees the first one's write).
      const tx = db.transaction(PENDING_SCANS_STORE_NAME, 'readwrite')
      const store = tx.objectStore(PENDING_SCANS_STORE_NAME)
      let result: PendingScan | null = null
      const getRequest = store.get(input.ean) as IDBRequest<PendingScan | undefined>
      getRequest.onsuccess = () => {
        // A clear that landed before this transaction's read invalidated us.
        if (this.getDataEpoch() !== epoch) return
        const existing = getRequest.result
        const record = existing
          ? buildMergedRecord(existing, input, now)
          : buildNewRecord(input, now)
        store.put(copyRecord(record))
        result = copyRecord(record)
      }
      await txDone(tx)
      if (result === null) throw new Error('Pending scans were cleared')
      return result
    })
  }

  async updateDraft(ean: string, draft: PendingScanDraft): Promise<PendingScan | null> {
    if (!isValidEanKey(ean)) return null
    return serializeOnStore(this, async () => {
      const db = this.requireDb()
      // Capture the epoch BEFORE reading so a concurrent clear invalidates us.
      const epoch = this.getDataEpoch()

      // One readwrite transaction: read inside get's onsuccess, compute the
      // updated record, put it, then await txDone.
      const tx = db.transaction(PENDING_SCANS_STORE_NAME, 'readwrite')
      const store = tx.objectStore(PENDING_SCANS_STORE_NAME)
      let result: PendingScan | null = null
      const getRequest = store.get(ean) as IDBRequest<PendingScan | undefined>
      getRequest.onsuccess = () => {
        // A clear that landed before this transaction's read invalidated us.
        if (this.getDataEpoch() !== epoch) return
        const existing = getRequest.result
        if (!existing) return

        const sanitized = sanitizeDraft(draft)
        const record: PendingScan = { ...copyRecord(existing), updatedAt: nowIso() }
        if (sanitized !== undefined) {
          record.draft = sanitized
        } else {
          delete record.draft
        }
        store.put(copyRecord(record))
        result = copyRecord(record)
      }
      await txDone(tx)
      return result
    })
  }

  async delete(ean: string): Promise<void> {
    if (!isValidEanKey(ean)) return
    return serializeOnStore(this, async () => {
      const db = this.requireDb()
      const tx = db.transaction(PENDING_SCANS_STORE_NAME, 'readwrite')
      tx.objectStore(PENDING_SCANS_STORE_NAME).delete(ean)
      await txDone(tx)
    })
  }

  async clear(): Promise<void> {
    return serializeOnStore(this, async () => {
      const db = this.requireDb()
      // Bump the epoch FIRST so any stale queued write is skipped.
      this.bumpEpoch()
      const tx = db.transaction(PENDING_SCANS_STORE_NAME, 'readwrite')
      tx.objectStore(PENDING_SCANS_STORE_NAME).clear()
      await txDone(tx)
    })
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    if (this.db) {
      this.db.close()
      this.db = null
    }
  }

  private requireDb(): IDBDatabase {
    if (!this.db || this.closed) throw new Error('PendingScansStore is closed')
    return this.db
  }
}

// ---------------------------------------------------------------------------
// Factory functions
// ---------------------------------------------------------------------------

/**
 * Open (or create) the pending-scans database and return a ready-to-use store.
 * When IndexedDB is unavailable or `open` fails, falls back to a memory-only
 * store with identical semantics and logs one warning.
 */
export async function openPendingScansStore(
  options?: PendingScansStoreOptions,
): Promise<PendingScansStore> {
  const name = options?.name ?? PENDING_SCANS_DB_NAME
  const version = options?.version ?? PENDING_SCANS_DB_VERSION
  const factory = options?.indexedDBFactory

  // Explicit memory-only mode.
  if (factory === null) {
    console.warn('Pending scans storage unavailable; using memory-only mode')
    return new MemoryPendingScansStore()
  }

  // No factory provided: use the global indexedDB (may be undefined).
  const idbFactory = factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : null)

  if (!idbFactory) {
    console.warn('Pending scans storage unavailable; using memory-only mode')
    return new MemoryPendingScansStore()
  }

  let db: IDBDatabase
  try {
    const openRequest = idbFactory.open(name, version)
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      openRequest.onupgradeneeded = () => {
        const db = openRequest.result
        if (!db.objectStoreNames.contains(PENDING_SCANS_STORE_NAME)) {
          db.createObjectStore(PENDING_SCANS_STORE_NAME, { keyPath: 'ean' })
        }
      }
      openRequest.onsuccess = () => resolve(openRequest.result)
      openRequest.onerror = () => reject(openRequest.error ?? new Error('IndexedDB open failed'))
      openRequest.onblocked = () => reject(new Error('IndexedDB open blocked'))
    })
    // Release the connection when another tab/context requests a version
    // change, so the upgrade is not blocked by this stale connection.
    db.onversionchange = () => {
      try {
        db.close()
      } catch {
        // Connection already closed; nothing to do.
      }
    }
  } catch {
    console.warn('Pending scans storage unavailable; using memory-only mode')
    return new MemoryPendingScansStore()
  }

  return new IdbPendingScansStore(db, name)
}

/** Cached promise for the default pending-scans database. */
let defaultStorePromise: Promise<PendingScansStore> | null = null

/**
 * Return the singleton pending-scans store for the default database name. The
 * resolved promise is cached for the page session so every wrapper call shares
 * one store instance. Note: an IDB open failure inside `openPendingScansStore`
 * falls back to a memory-only store, and that fallback IS cached for the rest
 * of the page session (same instance until reload). Only an unexpected promise
 * rejection from `openPendingScansStore` itself resets the cached promise so
 * the next call retries.
 */
export function getPendingScansStore(): Promise<PendingScansStore> {
  if (!defaultStorePromise) {
    defaultStorePromise = openPendingScansStore().catch((err: unknown) => {
      // Never cache a failed open; the next call retries.
      defaultStorePromise = null
      throw err
    })
  }
  return defaultStorePromise
}

/** Resolve the store lazily; an injected store always wins. */
async function resolvePendingStore(store?: PendingScansStore): Promise<PendingScansStore> {
  return store ?? (await getPendingScansStore())
}

// ---------------------------------------------------------------------------
// Convenience wrappers over the default store
// ---------------------------------------------------------------------------

/** Save a pending scan in the default store. */
export async function savePendingScan(
  input: PendingScanInput,
  store?: PendingScansStore,
): Promise<PendingScan> {
  const resolved = await resolvePendingStore(store)
  const record = await resolved.save(input)
  dispatchPendingScansChanged()
  return record
}

/** List pending scans (newest first) from the default store. */
export async function listPendingScans(store?: PendingScansStore): Promise<PendingScan[]> {
  const resolved = await resolvePendingStore(store)
  return resolved.list()
}

/** Get one pending scan; null when missing or the EAN is invalid. */
export async function getPendingScan(
  ean: string,
  store?: PendingScansStore,
): Promise<PendingScan | null> {
  const resolved = await resolvePendingStore(store)
  return resolved.get(ean)
}

/** Replace a pending scan's draft; null when the record is missing. */
export async function updatePendingScanDraft(
  ean: string,
  draft: PendingScanDraft,
  store?: PendingScansStore,
): Promise<PendingScan | null> {
  const resolved = await resolvePendingStore(store)
  const record = await resolved.updateDraft(ean, draft)
  if (record !== null) {
    dispatchPendingScansChanged()
  }
  return record
}

/** Delete one pending scan; a missing or invalid EAN is a no-op. */
export async function deletePendingScan(ean: string, store?: PendingScansStore): Promise<void> {
  const resolved = await resolvePendingStore(store)
  await resolved.delete(ean)
  dispatchPendingScansChanged()
}

/** Clear every pending scan in the default store. */
export async function clearPendingScans(store?: PendingScansStore): Promise<void> {
  const resolved = await resolvePendingStore(store)
  await resolved.clear()
  dispatchPendingScansChanged()
}

// ---------------------------------------------------------------------------
// Resolution (E2-S5): sync -> local catalogue -> OFF, without touching the record
// ---------------------------------------------------------------------------

/**
 * Resolve a pending scan's EAN: optional sync first, then the local catalogue,
 * then Open Food Facts through the shared cache/rate limiter/direct flow. Sync
 * is best-effort: a failure (offline or otherwise) never skips the local/OFF
 * lookups, because offline-first resolution must still try the local catalogue
 * and the OFF cache/direct call. The pending record itself is never deleted or
 * changed here; the caller decides when to drop it. Invalid EANs resolve to
 * `not-found` without any call.
 */
export async function resolvePendingScan(
  ean: string,
  options?: ResolvePendingOptions,
): Promise<PendingResolution> {
  // Invalid codes are never sent anywhere.
  if (typeof ean !== 'string' || !isValidEanCode(ean)) return { status: 'not-found' }

  // a) Optional sync step first so fresh catalogue data is available. Best-
  // effort only: continue with local/OFF lookups even when it fails.
  if (options?.sync) {
    try {
      await options.sync()
    } catch {
      // Continue: offline-first lookup still tries local catalogue and OFF.
    }
  }

  // b) Local catalogue lookup.
  const localLookup =
    options?.localLookup ??
    (async (code: string): Promise<EanLookup | null> => {
      const store = await getCatalogueStore()
      return store.lookupEan(code)
    })

  try {
    const local = await localLookup(ean)
    if (local) return { status: 'local', ean: local }
  } catch (err: unknown) {
    // A local store should not fail with a network error, but map it anyway.
    return isNetworkError(err) ? { status: 'offline' } : { status: 'error' }
  }

  // c) OFF resolution through the shared flow (cache -> rate limiter -> OFF).
  // The local lookup always throws EAN_NOT_FOUND so `resolveEan` skips its own
  // server call; only cache/rate limiter/OFF remain.
  const resolveOff =
    options?.resolveOff ??
    ((code: string): Promise<EanLookupOutcome> =>
      resolveEan(code, {
        lookupEan: async () => {
          throw new ApiError(404, 'EAN_NOT_FOUND', 'Not found locally')
        },
      }))

  try {
    const outcome = await resolveOff(ean)
    switch (outcome.status) {
      case 'local':
        return { status: 'local', ean: outcome.ean }
      case 'off':
        return { status: 'off', product: outcome.product, cached: outcome.cached }
      case 'not-found':
        return { status: 'not-found' }
      case 'rate-limited':
        return { status: 'rate-limited', retryAfterMs: outcome.retryAfterMs }
      case 'offline':
        return { status: 'offline' }
      case 'error':
        return { status: 'error' }
    }
  } catch (err: unknown) {
    return isNetworkError(err) ? { status: 'offline' } : { status: 'error' }
  }
}

// ---------------------------------------------------------------------------
// Draft -> outbox mutations
// ---------------------------------------------------------------------------

/**
 * Turn a pending scan's draft into the four outbox mutations that create the
 * product offline and attach the EAN to it, enqueued as one batch in order:
 * CREATE_BRAND -> CREATE_FLAVOUR -> CREATE_EDITION -> ATTACH_EAN. The edition
 * name falls back to "brand flavour" when the draft has none. A find draft is
 * ignored here: a find needs a photo captured later and is never created
 * silently. Throws `Error('Invalid EAN')` or `Error('Draft requires brand and
 * flavour')` for unusable input (before anything is enqueued).
 */
export async function createPendingScanDraftMutations(
  scan: PendingScan,
  outboxStore?: CatalogueStore,
  options?: OutboxBatchOptions,
): Promise<PendingDraftMutationIds> {
  if (!scan || typeof scan.ean !== 'string' || !isValidEanCode(scan.ean)) {
    throw new Error('Invalid EAN')
  }

  const brandName = scan.draft?.brandName?.trim() ?? ''
  const flavourName = scan.draft?.flavourName?.trim() ?? ''
  if (brandName.length === 0 || flavourName.length === 0) {
    throw new Error('Draft requires brand and flavour')
  }
  const editionName = scan.draft?.editionName?.trim() || `${brandName} ${flavourName}`

  const brandId = `local-${createClientMutationId()}`
  const flavourId = `local-${createClientMutationId()}`
  const editionId = `local-${createClientMutationId()}`

  // One batch enqueue keeps the outbox sequences in dependency order.
  const inputs: OutboxInput[] = [
    {
      type: 'CREATE_BRAND',
      payload: { localId: brandId, name: brandName, source: 'OURS' },
      name: brandName,
    },
    {
      type: 'CREATE_FLAVOUR',
      payload: { localId: flavourId, brandId, name: flavourName, source: 'OURS' },
      name: flavourName,
    },
    {
      type: 'CREATE_EDITION',
      payload: { localId: editionId, flavourId, name: editionName, source: 'OURS' },
      name: editionName,
    },
    {
      type: 'ATTACH_EAN',
      payload: { code: scan.ean, editionId, source: 'OURS' },
      name: scan.ean,
      scanTime: scan.scannedAt,
    },
  ]

  const records: OutboxRecord[] = await enqueueOutboxMutations(inputs, outboxStore, options)

  return {
    brandId,
    flavourId,
    editionId,
    clientMutationIds: records.map((record) => record.clientMutationId),
  }
}

/**
 * Consume a pending scan's draft: first verify the pending record still exists
 * (a stale snapshot or double action must not enqueue a duplicate chain after
 * the record was deleted), then enqueue its four outbox mutations (without
 * dispatching the outbox-changed event yet), then delete the pending record.
 * The event is dispatched only after the delete succeeded, so a flush triggered
 * by it never sees an outbox whose pending record still exists. If the delete
 * fails, the queued mutations are rolled back (best-effort `removeOutboxItem`
 * per client mutation id) and the delete error is rethrown without dispatching,
 * so the caller can retry. Throws `Error('Pending scan not found')` when the
 * record is already gone. Returns the local ids and client mutation ids on
 * success.
 */
export async function consumePendingScanDraft(
  scan: PendingScan,
  outboxStore?: CatalogueStore,
  pendingStore?: PendingScansStore,
): Promise<PendingDraftMutationIds> {
  // Guard against a stale snapshot or double action: only enqueue when the
  // pending record still exists.
  const existing = await getPendingScan(scan.ean, pendingStore)
  if (!existing) throw new Error('Pending scan not found')

  const ids = await createPendingScanDraftMutations(scan, outboxStore, { dispatchEvent: false })

  try {
    await deletePendingScan(scan.ean, pendingStore)
  } catch (err: unknown) {
    // Roll back the queued mutations so a retried consume does not duplicate.
    // Best-effort: individual removeOutboxItem failures are ignored.
    for (const clientMutationId of ids.clientMutationIds) {
      try {
        await removeOutboxItem(clientMutationId, outboxStore, { dispatchEvent: false })
      } catch {
        // Best-effort rollback; ignore individual failures.
      }
    }
    throw err
  }

  // Only now that the pending record is gone: trigger a flush.
  dispatchOutboxChanged()

  return ids
}
