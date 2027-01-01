/**
 * Client catalogue store (E2-S2): the offline copy of the friend-group
 * catalogue kept in IndexedDB, with a memory-only fallback when IndexedDB is
 * unavailable.
 *
 * - `applySyncResponse` validates the response shape and applies a full reset
 *   or delta atomically in one readwrite transaction; any failure leaves the
 *   previous data and cursor untouched. Writes are serialized through an
 *   internal queue, so `applySyncResponse`, `clearAll` and outbox writes run
 *   one after another in call order.
 * - When the stored meta belongs to a different user than the response's
 *   `currentUser`, the apply behaves like a full reset INCLUDING the outbox:
 *   the previous user's catalogue, personal state and pending mutations never
 *   leak into the new session. A same-user full reset preserves the outbox.
 * - Personal state (`collection`, `wishlist`) is always replaced with the
 *   server's full personal state, because every sync response carries it.
 * - Editions are stored denormalized with `brandName`, `flavourName` and a
 *   `searchText` blob (brand + flavour + edition name + all places) so E5-S1
 *   search works fully offline.
 * - Pending outbox items (E2-S3) overlay local reads as synthetic records;
 *   they are computed per read and never written into the stored stores.
 *   `ATTACH_EAN` codes are overlaid onto editions' `eans` arrays, and pending
 *   `CREATE_EDITION`/`CREATE_EDITION_FIND` parent names resolve through pending
 *   `CREATE_BRAND`/`CREATE_FLAVOUR` overlays (chained offline creations).
 * - `lookupEan` resolves merged edition targets to their canonical edition.
 */

import type { EditionType, EanLookup, EanTarget } from '../api/catalog'
import { normalizeName } from '../lib/normalizeName'
import { CATALOGUE_DB_NAME, CATALOGUE_DB_VERSION, CATALOGUE_STORE_NAMES } from './schema'
import type {
  CatalogueMeta,
  OutboxRecord,
  Source,
  StoredBrand,
  StoredEan,
  StoredEanGroup,
  StoredEdition,
  StoredFind,
  StoredFlavour,
  StoredUser,
  StoredWishlistItem,
  SyncCatalogResponse,
  SyncEan,
} from './schema'

// ---------------------------------------------------------------------------
// Options and public types
// ---------------------------------------------------------------------------

export type CatalogueStoreOptions = {
  /** Database name; defaults to {@link CATALOGUE_DB_NAME}. */
  name?: string
  /** Schema version; defaults to {@link CATALOGUE_DB_VERSION}. */
  version?: number
  /**
   * IDBFactory to use. Pass `null` to force the memory-only fallback, or a
   * factory whose `open` fails to exercise the fallback path.
   */
  indexedDBFactory?: IDBFactory | null
}

/** Default meta record returned when no sync has run yet. */
function defaultMeta(): CatalogueMeta {
  return {
    key: 'sync',
    cursor: null,
    serverTime: null,
    lastSyncedAt: null,
    userId: null,
    schemaVersion: CATALOGUE_DB_VERSION,
  }
}

/** Maximum merge-chain hops followed by `resolveCanonicalEditionId`. */
const MAX_MERGE_HOPS = 50

/** localStorage key prefix for the persisted data epoch of an IDB-backed store. */
const EPOCH_STORAGE_PREFIX = 'scanister.dataEpoch:'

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
// Small helpers
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Sort comparator: name (locale-aware), then id for deterministic order. */
function byNameThenId<T extends { name: string; id?: string }>(a: T, b: T): number {
  const nameCompare = a.name.localeCompare(b.name)
  if (nameCompare !== 0) return nameCompare
  return (a.id ?? '').localeCompare(b.id ?? '')
}

/**
 * Deterministic outbox order (same rule as `Outbox.ts` and the wishlist
 * ordering in `localCatalog`): sequence ascending (missing -> MAX_SAFE_INTEGER),
 * then createdAt ascending ('' fallback), then clientMutationId ascending.
 * IndexedDB `getAll` on the outbox returns records in key
 * (`clientMutationId`) order, not sequence order, so pending overlays must be
 * sorted by this comparator before they are applied.
 */
function byOutboxOrder(a: OutboxRecord, b: OutboxRecord): number {
  const seqA = a.sequence ?? Number.MAX_SAFE_INTEGER
  const seqB = b.sequence ?? Number.MAX_SAFE_INTEGER
  if (seqA !== seqB) return seqA - seqB

  const createdA = a.createdAt ?? ''
  const createdB = b.createdAt ?? ''
  if (createdA !== createdB) return createdA.localeCompare(createdB)

  return a.clientMutationId.localeCompare(b.clientMutationId)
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

/** Meta-store key marking that the v1 -> v2 eans migration has completed. */
const EANS_MIGRATED_META_KEY = 'eansMigrated'

/**
 * Read the `eansMigrated` marker from the meta store. Returns false when the
 * meta store does not exist or no marker has been written yet.
 */
async function readEansMigratedMarker(db: IDBDatabase): Promise<boolean> {
  if (!db.objectStoreNames.contains('meta')) return false
  const tx = db.transaction('meta', 'readonly')
  try {
    const marker = await requestResult<unknown>(tx.objectStore('meta').get(EANS_MIGRATED_META_KEY))
    return isPlainObject(marker) && marker.migrated === true
  } finally {
    await txDone(tx)
  }
}

/**
 * True when the eans store still holds at least one legacy flat v1 record
 * (a plain object with a code but no `targets` array). Grouped records and an
 * empty store return false, so this is safe to check on every open.
 */
async function hasLegacyEanRecords(db: IDBDatabase): Promise<boolean> {
  if (!db.objectStoreNames.contains('eans')) return false
  const tx = db.transaction('eans', 'readonly')
  try {
    const records = await requestResult<unknown[]>(tx.objectStore('eans').getAll())
    return records.some(
      (record) =>
        isPlainObject(record) &&
        typeof record.code === 'string' &&
        record.code.length > 0 &&
        !Array.isArray(record.targets),
    )
  } finally {
    await txDone(tx)
  }
}

/**
 * Rewrite v1 flat `eans` records into the grouped `{code, targets}` shape and
 * reset the sync cursor so the next sync pulls a full snapshot (E11-S5). Runs
 * as a normal IDB transaction after the database opens; the outbox and all
 * other stores are left untouched. Legacy flat values are wrapped as
 * single-target groups preserving every field; records already in grouped shape
 * are kept as-is. The database handle is passed explicitly because
 * `tx.db` is not reliably available on upgrade transactions (e.g.
 * fake-indexeddb). The `eansMigrated` marker is written in the same
 * transaction as the rewrite and cursor reset, so a failed/aborted migration
 * leaves no marker behind and the next open retries it.
 */
async function migrateEansToGroupsDb(db: IDBDatabase): Promise<void> {
  const storeNames = db.objectStoreNames.contains('meta') ? ['eans', 'meta'] : ['eans']
  const tx = db.transaction(storeNames, 'readwrite')

  try {
    // Read all eans records.
    const eanStore = tx.objectStore('eans')
    const allRecords = await requestResult<unknown[]>(eanStore.getAll() as IDBRequest<unknown[]>)

    // Rewrite every record; a fresh DB has no records so this is a no-op.
    for (const record of allRecords) {
      if (!isPlainObject(record)) continue
      const code = typeof record.code === 'string' ? record.code : ''
      if (code.length === 0) continue

      // Already grouped: keep as-is.
      if (Array.isArray(record.targets)) {
        eanStore.put({
          code,
          targets: record.targets.filter((t): t is SyncEan => isPlainObject(t)),
        } satisfies StoredEanGroup)
        continue
      }

      // Legacy flat record: wrap the single target, preserving all values.
      const target: SyncEan = {
        code,
        flavourId: typeof record.flavourId === 'string' ? record.flavourId : null,
        editionId: typeof record.editionId === 'string' ? record.editionId : null,
        source: isSource(record.source) ? record.source : 'OURS',
        createdBy: typeof record.createdBy === 'string' ? record.createdBy : '',
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
      }
      eanStore.put({ code, targets: [target] } satisfies StoredEanGroup)
    }

    // Reset the sync cursor so the next sync does a full snapshot and recovers
    // any targets the flat shape had overwritten. userId/lastSyncedAt stay.
    if (db.objectStoreNames.contains('meta')) {
      const metaStore = tx.objectStore('meta')
      const existingRaw = await requestResult<unknown>(metaStore.get('sync') as IDBRequest<unknown>)
      const existing = isPlainObject(existingRaw) ? existingRaw : null
      metaStore.put({
        key: 'sync',
        cursor: null,
        serverTime:
          existing && typeof existing.serverTime === 'string' ? existing.serverTime : null,
        lastSyncedAt:
          existing && typeof existing.lastSyncedAt === 'string' ? existing.lastSyncedAt : null,
        userId: existing && typeof existing.userId === 'string' ? existing.userId : null,
        schemaVersion: CATALOGUE_DB_VERSION,
      })
      // Mark the migration complete in the same transaction: if this
      // transaction aborts, neither the rewrite nor the marker lands, so the
      // next open detects the legacy records again and retries.
      metaStore.put({ key: EANS_MIGRATED_META_KEY, migrated: true })
    }

    await txDone(tx)
  } catch (err) {
    try {
      tx.abort()
    } catch {
      // Transaction may already be done/aborted.
    }
    throw err
  }
}

/** Meta-store key marking that the v2 -> v3 outbox photo retry migration has completed. */
const OUTBOX_PHOTO_RETRY_META_KEY = 'outboxPhotoMetadataRetryMigrated'

/**
 * Read the outbox photo retry migration marker from the meta store. Returns
 * false when the meta store does not exist or no marker has been written yet.
 */
async function readOutboxPhotoRetryMarker(db: IDBDatabase): Promise<boolean> {
  if (!db.objectStoreNames.contains('meta')) return false
  const tx = db.transaction('meta', 'readonly')
  try {
    const marker = await requestResult<unknown>(
      tx.objectStore('meta').get(OUTBOX_PHOTO_RETRY_META_KEY),
    )
    return isPlainObject(marker) && marker.migrated === true
  } finally {
    await txDone(tx)
  }
}

/**
 * Reset outbox photo items that failed with the removed server error
 * `PHOTO_METADATA_REJECTED` back to pending so they retry automatically once
 * the server sanitises photo metadata (E12-S4). Runs once as a normal IDB
 * transaction after the database opens (schema v3). Raw stored records are
 * spread unchanged apart from the status fields, so the serialized blob fields
 * survive byte-for-byte without re-serialization; other failed items are left
 * alone. The marker is written in the same transaction, so a later failure
 * with the same error stays failed and there is no retry loop.
 */
async function migrateOutboxPhotoMetadataRetryDb(db: IDBDatabase): Promise<void> {
  if (!db.objectStoreNames.contains('outbox')) return
  const storeNames = db.objectStoreNames.contains('meta') ? ['outbox', 'meta'] : ['outbox']
  const tx = db.transaction(storeNames, 'readwrite')
  try {
    const outboxStore = tx.objectStore('outbox')
    const records = await requestResult<unknown[]>(outboxStore.getAll() as IDBRequest<unknown[]>)
    for (const record of records) {
      if (!isPlainObject(record)) continue
      if (record.status !== 'failed' || record.error !== 'PHOTO_METADATA_REJECTED') continue
      if (typeof record.clientMutationId !== 'string') continue
      outboxStore.put({
        ...record,
        status: 'pending',
        error: null,
        attempts: 0,
        nextRetryAt: null,
      })
    }
    if (db.objectStoreNames.contains('meta')) {
      tx.objectStore('meta').put({ key: OUTBOX_PHOTO_RETRY_META_KEY, migrated: true })
    }
    await txDone(tx)
  } catch (err) {
    try {
      tx.abort()
    } catch {
      // Transaction may already be done/aborted.
    }
    throw err
  }
}

/** Read every record of an object store. */
async function getAll<T>(tx: IDBTransaction, storeName: string): Promise<T[]> {
  const store = tx.objectStore(storeName)
  return requestResult<T[]>(store.getAll() as IDBRequest<T[]>)
}

/** Read one record by key; undefined when missing. */
async function getOne<T>(
  tx: IDBTransaction,
  storeName: string,
  key: IDBValidKey,
): Promise<T | undefined> {
  const store = tx.objectStore(storeName)
  return requestResult<T | undefined>(store.get(key) as IDBRequest<T | undefined>)
}

/**
 * Build the searchable text blob for an edition (used on write and overlay).
 * A STANDARD edition's search text uses brand + flavour + places only; the
 * generic literal 'Standard' name is never added. A SPECIAL edition includes
 * its own name as before. `editionType` is optional; a missing value is
 * treated as 'SPECIAL'.
 */
function buildSearchText(
  brandName: string,
  flavourName: string,
  editionName: string,
  places: Array<{ placeText: string | null; placeCountry: string | null }>,
  editionType?: EditionType,
): string {
  const parts = [brandName, flavourName]
  if (editionType !== 'STANDARD') parts.push(editionName)
  for (const place of places) {
    if (place.placeText) parts.push(place.placeText)
    if (place.placeCountry) parts.push(place.placeCountry)
  }
  return normalizeName(parts.join(' '))
}

// ---------------------------------------------------------------------------
// Response validation
// ---------------------------------------------------------------------------

/** Valid values for the `source` field of catalogue rows. */
const VALID_SOURCES: readonly string[] = ['OURS', 'OPEN_FOOD_FACTS']

function isSource(value: unknown): value is Source {
  return typeof value === 'string' && VALID_SOURCES.includes(value)
}

/** Validate a nullable-string field (`deletedAt`, `photoId`, place text, ...). */
function isStringOrNull(value: unknown): boolean {
  return value === null || typeof value === 'string'
}

/** Validate the optional synced points breakdown on an edition. */
function isValidEditionPoints(value: unknown): boolean {
  if (!isPlainObject(value)) return false
  return (
    typeof value.rarity === 'number' &&
    Number.isFinite(value.rarity) &&
    typeof value.ownerCount === 'number' &&
    Number.isFinite(value.ownerCount) &&
    typeof value.activeMembers === 'number' &&
    Number.isFinite(value.activeMembers) &&
    typeof value.discovererBonus === 'number' &&
    Number.isFinite(value.discovererBonus) &&
    typeof value.activeBonus === 'boolean'
  )
}

/**
 * Validate the optional `editionType` field on a synced edition (E11-S3). A
 * missing or null value is accepted (backward compatibility: rows cached before
 * this field existed); any other value must be exactly 'STANDARD' or 'SPECIAL'.
 */
function isValidEditionType(value: unknown): boolean {
  if (value === undefined || value === null) return true
  return value === 'STANDARD' || value === 'SPECIAL'
}

/**
 * Normalize a synced edition's `editionType` for storage (E11-S3). A missing or
 * null value defaults to 'SPECIAL' so stored rows always carry the field; the
 * input is already validated by {@link isValidEditionType}.
 */
function normalizeEditionType(value: unknown): EditionType {
  return value === 'STANDARD' ? 'STANDARD' : 'SPECIAL'
}

/**
 * Validate the shape of a sync response. Throws `Error('Invalid sync response')`
 * when any required field is missing or has the wrong type, so callers can roll
 * back before touching stored data. Every nested field that is written into a
 * store is checked here; nothing downstream casts unvalidated values.
 */
function validateSyncResponse(response: unknown): asserts response is SyncCatalogResponse {
  if (!isPlainObject(response)) {
    throw new Error('Invalid sync response')
  }

  // Top-level scalars.
  if (
    typeof response.cursor !== 'number' ||
    !Number.isFinite(response.cursor) ||
    response.cursor < 0
  ) {
    throw new Error('Invalid sync response')
  }
  if (typeof response.serverTime !== 'string') {
    throw new Error('Invalid sync response')
  }
  if (typeof response.fullReset !== 'boolean') {
    throw new Error('Invalid sync response')
  }
  if (typeof response.hasMore !== 'boolean') {
    throw new Error('Invalid sync response')
  }

  // currentUser.
  if (!isPlainObject(response.currentUser)) {
    throw new Error('Invalid sync response')
  }
  if (
    typeof response.currentUser.id !== 'string' ||
    typeof response.currentUser.role !== 'string'
  ) {
    throw new Error('Invalid sync response')
  }

  // Arrays.
  const arrayFields = [
    'users',
    'brands',
    'flavours',
    'editions',
    'eans',
    'myFinds',
    'wishlist',
  ] as const
  for (const field of arrayFields) {
    if (!Array.isArray(response[field])) {
      throw new Error('Invalid sync response')
    }
  }

  // users: id/displayName/role strings, active/formerMember booleans.
  for (const user of response.users as unknown[]) {
    if (
      !isPlainObject(user) ||
      typeof user.id !== 'string' ||
      typeof user.displayName !== 'string' ||
      typeof user.role !== 'string' ||
      typeof user.active !== 'boolean' ||
      typeof user.formerMember !== 'boolean'
    ) {
      throw new Error('Invalid sync response')
    }
  }

  // brands: id/name/normalizedName strings, source valid, deleted boolean,
  // deletedAt string|null.
  for (const brand of response.brands as unknown[]) {
    if (
      !isPlainObject(brand) ||
      typeof brand.id !== 'string' ||
      typeof brand.name !== 'string' ||
      typeof brand.normalizedName !== 'string' ||
      !isSource(brand.source) ||
      typeof brand.deleted !== 'boolean' ||
      !isStringOrNull(brand.deletedAt)
    ) {
      throw new Error('Invalid sync response')
    }
  }

  // flavours: like brands plus a string brandId.
  for (const flavour of response.flavours as unknown[]) {
    if (
      !isPlainObject(flavour) ||
      typeof flavour.id !== 'string' ||
      typeof flavour.brandId !== 'string' ||
      typeof flavour.name !== 'string' ||
      typeof flavour.normalizedName !== 'string' ||
      !isSource(flavour.source) ||
      typeof flavour.deleted !== 'boolean' ||
      !isStringOrNull(flavour.deletedAt)
    ) {
      throw new Error('Invalid sync response')
    }
  }

  // editions: id/flavourId/name/normalizedName strings, source valid, mergedIntoId
  // string|null, deleted boolean, deletedAt string|null, canonicalId string,
  // eans array of strings, ownerCount number, places array of objects, optional
  // points breakdown, optional editionType ('STANDARD'|'SPECIAL'; missing/null
  // accepted for backward compatibility).
  for (const edition of response.editions as unknown[]) {
    if (
      !isPlainObject(edition) ||
      typeof edition.id !== 'string' ||
      typeof edition.flavourId !== 'string' ||
      typeof edition.name !== 'string' ||
      typeof edition.normalizedName !== 'string' ||
      !isSource(edition.source) ||
      !isStringOrNull(edition.mergedIntoId) ||
      typeof edition.deleted !== 'boolean' ||
      !isStringOrNull(edition.deletedAt) ||
      typeof edition.canonicalId !== 'string' ||
      !Array.isArray(edition.eans) ||
      !(edition.eans as unknown[]).every((code) => typeof code === 'string') ||
      typeof edition.ownerCount !== 'number' ||
      !Array.isArray(edition.places) ||
      !(edition.places as unknown[]).every((place) => isPlainObject(place)) ||
      (edition.points !== undefined && !isValidEditionPoints(edition.points)) ||
      !isValidEditionType(edition.editionType)
    ) {
      throw new Error('Invalid sync response')
    }
  }

  // eans: code string, source valid, flavourId/editionId string|null.
  for (const ean of response.eans as unknown[]) {
    if (
      !isPlainObject(ean) ||
      typeof ean.code !== 'string' ||
      !isSource(ean.source) ||
      !isStringOrNull(ean.flavourId) ||
      !isStringOrNull(ean.editionId)
    ) {
      throw new Error('Invalid sync response')
    }
  }

  // myFinds: id/editionId/effectiveFoundAt/receivedAt/createdAt strings,
  // photoId/placeText/placeCountry string|null, discoveryBonus number,
  // isDiscoverer boolean.
  for (const find of response.myFinds as unknown[]) {
    if (
      !isPlainObject(find) ||
      typeof find.id !== 'string' ||
      typeof find.editionId !== 'string' ||
      !isStringOrNull(find.photoId) ||
      !isStringOrNull(find.clientFoundAt) ||
      typeof find.effectiveFoundAt !== 'string' ||
      typeof find.receivedAt !== 'string' ||
      !isStringOrNull(find.placeText) ||
      !isStringOrNull(find.placeCountry) ||
      typeof find.discoveryBonus !== 'number' ||
      typeof find.isDiscoverer !== 'boolean' ||
      typeof find.createdAt !== 'string'
    ) {
      throw new Error('Invalid sync response')
    }
  }

  // wishlist: every item must be an object with a string editionId (the store's
  // inline keyPath); invalid items are rejected rather than silently dropped.
  for (const item of response.wishlist as unknown[]) {
    if (!isPlainObject(item) || typeof item.editionId !== 'string') {
      throw new Error('Invalid sync response')
    }
  }
}

/**
 * Deterministic order for a code's visible EAN targets, matching the backend comparator:
 * created_at ASC (ISO strings compare correctly; a missing value sorts first as ''), then
 * flavour targets before edition targets, then the target id (flavourId or editionId) in plain
 * code-unit ascending order so the result is stable across reads and paths.
 */
function sortEanTargets(targets: SyncEan[]): SyncEan[] {
  return [...targets].sort((a, b) => {
    const aCreatedAt = a.createdAt ?? ''
    const bCreatedAt = b.createdAt ?? ''
    if (aCreatedAt !== bCreatedAt) return aCreatedAt < bCreatedAt ? -1 : 1
    const aIsFlavour = a.flavourId !== null ? 0 : 1
    const bIsFlavour = b.flavourId !== null ? 0 : 1
    if (aIsFlavour !== bIsFlavour) return aIsFlavour - bIsFlavour
    const aKey = a.flavourId ?? a.editionId ?? ''
    const bKey = b.flavourId ?? b.editionId ?? ''
    if (aKey !== bKey) return aKey < bKey ? -1 : 1
    return 0
  })
}

// ---------------------------------------------------------------------------
// Pending outbox overlay builders
// ---------------------------------------------------------------------------

/** Resolve a payload `source` field; invalid/missing values default to OURS. */
function payloadSource(payload: Record<string, unknown>): Source {
  return isSource(payload.source) ? payload.source : 'OURS'
}

function syntheticBrand(record: OutboxRecord): StoredBrand | null {
  const payload = record.payload ?? {}
  const name = typeof payload.name === 'string' ? payload.name : (record.name ?? '')
  const id = typeof payload.localId === 'string' ? payload.localId : record.clientMutationId
  return {
    id,
    name,
    normalizedName:
      typeof payload.normalizedName === 'string' ? payload.normalizedName : normalizeName(name),
    source: payloadSource(payload),
    createdBy: '',
    createdAt: record.createdAt ?? '',
    updatedAt: record.createdAt ?? '',
    deleted: false,
    deletedAt: null,
    pending: true,
  }
}

function syntheticFlavour(record: OutboxRecord): StoredFlavour | null {
  const payload = record.payload ?? {}
  const name = typeof payload.name === 'string' ? payload.name : (record.name ?? '')
  const id = typeof payload.localId === 'string' ? payload.localId : record.clientMutationId
  const brandId = typeof payload.brandId === 'string' ? payload.brandId : ''
  return {
    id,
    brandId,
    name,
    normalizedName:
      typeof payload.normalizedName === 'string' ? payload.normalizedName : normalizeName(name),
    source: payloadSource(payload),
    createdBy: '',
    createdAt: record.createdAt ?? '',
    updatedAt: record.createdAt ?? '',
    deleted: false,
    deletedAt: null,
    pending: true,
  }
}

function syntheticEdition(
  record: OutboxRecord,
  brandName: string,
  flavourName: string,
): StoredEdition | null {
  const payload = record.payload ?? {}
  const name = typeof payload.name === 'string' ? payload.name : (record.name ?? '')
  const id = typeof payload.localId === 'string' ? payload.localId : record.clientMutationId
  const flavourId = typeof payload.flavourId === 'string' ? payload.flavourId : ''
  // E11-S3: a pending STANDARD edition overlays as STANDARD; anything else
  // (missing, null, unknown string) defaults to SPECIAL.
  const editionType: EditionType = payload.editionType === 'STANDARD' ? 'STANDARD' : 'SPECIAL'
  return {
    id,
    flavourId,
    name,
    normalizedName:
      typeof payload.normalizedName === 'string' ? payload.normalizedName : normalizeName(name),
    source: payloadSource(payload),
    createdBy: '',
    createdAt: record.createdAt ?? '',
    updatedAt: record.createdAt ?? '',
    mergedIntoId: null,
    deleted: false,
    deletedAt: null,
    canonicalId: id,
    eans: [],
    ownerCount: 0,
    discovererId: null,
    discovererName: null,
    titlePhotoId: null,
    places: [],
    brandName,
    flavourName,
    editionType,
    searchText: buildSearchText(brandName, flavourName, name, [], editionType),
    pending: true,
  }
}

function syntheticEan(record: OutboxRecord): StoredEan | null {
  const payload = record.payload ?? {}
  const code = typeof payload.code === 'string' ? payload.code : ''
  if (code.length === 0) return null
  return {
    code,
    flavourId: typeof payload.flavourId === 'string' ? payload.flavourId : null,
    editionId: typeof payload.editionId === 'string' ? payload.editionId : null,
    source: payloadSource(payload),
    createdBy: '',
    createdAt: record.createdAt ?? '',
    pending: true,
  }
}

function syntheticFind(record: OutboxRecord): StoredFind | null {
  const payload = record.payload ?? {}
  // CREATE_EDITION_FIND carries the edition under `localId` (the atomic
  // mutation creates both); CREATE_FIND carries it under `editionId`. Fall
  // back to `editionId` so a legacy/edge payload still resolves.
  let editionId: string
  let id: string
  if (record.type === 'CREATE_EDITION_FIND') {
    const localId = typeof payload.localId === 'string' ? payload.localId : ''
    editionId =
      localId.length > 0 ? localId : typeof payload.editionId === 'string' ? payload.editionId : ''
    // The find id must be distinct from the edition id; derive it from the
    // localId (or the mutation id) so both never collide.
    const findSeed = localId.length > 0 ? localId : record.clientMutationId
    id = `find-${findSeed}`
  } else {
    editionId = typeof payload.editionId === 'string' ? payload.editionId : ''
    id = typeof payload.localId === 'string' ? payload.localId : record.clientMutationId
  }
  if (editionId.length === 0) return null
  const fallbackTime = record.scanTime ?? record.createdAt ?? ''
  const clientFoundAt =
    typeof payload.clientFoundAt === 'string' ? payload.clientFoundAt : fallbackTime
  return {
    id,
    editionId,
    // CREATE_EDITION_FIND uploads the photo only on flush; never fabricate a
    // photo id for the pending overlay.
    photoId:
      record.type === 'CREATE_EDITION_FIND' || typeof payload.photoId !== 'string'
        ? null
        : payload.photoId,
    clientFoundAt,
    effectiveFoundAt: clientFoundAt,
    receivedAt: fallbackTime,
    placeText: typeof payload.placeText === 'string' ? payload.placeText : null,
    placeCountry: typeof payload.placeCountry === 'string' ? payload.placeCountry : null,
    discoveryBonus: 0,
    isDiscoverer: false,
    createdAt: record.createdAt ?? '',
    pending: true,
  }
}

/** True when an outbox record should still overlay local reads. */
function isPendingRecord(record: OutboxRecord): boolean {
  return record.status === 'pending' || record.status === 'sending' || record.status === 'failed'
}

/**
 * True when a pending outbox record represents a (possibly synthetic) edition
 * creation: plain `CREATE_EDITION` or the atomic `CREATE_EDITION_FIND`.
 */
function isEditionCreateRecord(record: OutboxRecord): boolean {
  return record.type === 'CREATE_EDITION' || record.type === 'CREATE_EDITION_FIND'
}

/**
 * Derive the local edition id from a pending edition create record. Matches
 * the logic in `syntheticEdition`: use `payload.localId` when present, else
 * fall back to `record.clientMutationId`. Returns null when neither is available.
 */
function deriveLocalEditionId(record: OutboxRecord): string | null {
  const payload = record.payload ?? {}
  if (typeof payload.localId === 'string' && payload.localId.length > 0) {
    return payload.localId
  }
  return record.clientMutationId
}

/**
 * True when a pending outbox record represents a find creation whose photo
 * blobs travel with the record: plain `CREATE_FIND` or the atomic
 * `CREATE_EDITION_FIND`.
 */
function isFindCreateRecord(record: OutboxRecord): boolean {
  return record.type === 'CREATE_FIND' || record.type === 'CREATE_EDITION_FIND'
}

/** Find the pending `CREATE_FLAVOUR` overlay for `id`, or null. */
function pendingFlavourById(records: OutboxRecord[], id: string): StoredFlavour | null {
  for (const record of records) {
    if (record.type !== 'CREATE_FLAVOUR') continue
    const synthetic = syntheticFlavour(record)
    if (synthetic && synthetic.id === id) return synthetic
  }
  return null
}

/** Find the pending `CREATE_BRAND` overlay for `id`, or null. */
function pendingBrandById(records: OutboxRecord[], id: string): StoredBrand | null {
  for (const record of records) {
    if (record.type !== 'CREATE_BRAND') continue
    const synthetic = syntheticBrand(record)
    if (synthetic && synthetic.id === id) return synthetic
  }
  return null
}

/** Find the pending edition-create record for `id`, or null. */
function pendingEditionRecordById(records: OutboxRecord[], id: string): OutboxRecord | null {
  for (const record of records) {
    if (!isEditionCreateRecord(record)) continue
    if (deriveLocalEditionId(record) === id) return record
  }
  return null
}

/** The `flavourId` carried by a pending edition-create record, or null. */
function pendingEditionFlavourId(record: OutboxRecord): string | null {
  const payload = record.payload ?? {}
  return typeof payload.flavourId === 'string' && payload.flavourId.length > 0
    ? payload.flavourId
    : null
}

// ---------------------------------------------------------------------------
// Outbox Blob serialization (E2-S3)
// ---------------------------------------------------------------------------

/**
 * Marker for a Blob serialized into structured-clone-safe form before writing
 * to IndexedDB. Some IDB implementations (fake-indexeddb, older Safari) turn a
 * Blob into a plain object without `arrayBuffer()`, so photos are stored as
 * `{ __scanisterBlob: true, type, data }` and rehydrated on read.
 */
type SerializedBlob = {
  __scanisterBlob: true
  type: string
  data: ArrayBuffer | ArrayBufferView
}

/**
 * Return `value` when it is an ArrayBuffer or typed-array view, else null.
 * Cross-realm safe: under vitest/jsdom, ArrayBuffers created by fake-indexeddb's
 * structuredClone can fail `instanceof ArrayBuffer`, so the check uses
 * `ArrayBuffer.isView` and `Object.prototype.toString` instead.
 */
function asBlobBytes(value: unknown): ArrayBuffer | ArrayBufferView | null {
  if (ArrayBuffer.isView(value)) return value
  if (
    value !== null &&
    typeof value === 'object' &&
    Object.prototype.toString.call(value) === '[object ArrayBuffer]'
  ) {
    return value as ArrayBuffer
  }
  return null
}

/** True when the value is a Blob serialized by {@link serializeOutboxRecord}. */
function isSerializedBlob(value: unknown): value is SerializedBlob {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>).__scanisterBlob === true &&
    typeof (value as Record<string, unknown>).type === 'string' &&
    asBlobBytes((value as Record<string, unknown>).data) !== null
  )
}

/** Serialize one Blob field; non-Blob values pass through unchanged. */
async function serializeBlobField(value: unknown): Promise<unknown> {
  // Duck-typed Blob detection (cross-realm safe: `instanceof Blob` can fail for
  // Blobs created in another realm, e.g. fake-indexeddb's structuredClone).
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { arrayBuffer?: unknown }).arrayBuffer === 'function' &&
    typeof (value as { type?: unknown }).type === 'string'
  ) {
    const data = await (value as Blob).arrayBuffer()
    const serialized: SerializedBlob = { __scanisterBlob: true, type: (value as Blob).type, data }
    return serialized
  }
  // Defensive: a plain object already in serialized form round-trips as-is.
  if (isSerializedBlob(value)) return value
  return value
}

/** Rehydrate one Blob field; anything not in serialized form passes through. */
function rehydrateBlobField(value: unknown): unknown {
  if (isSerializedBlob(value)) {
    const bytes = asBlobBytes(value.data)
    return new Blob([bytes as unknown as BlobPart], { type: value.type })
  }
  return value
}

/**
 * Convert an outbox record's `fullBlob`/`previewBlob` into a form safe for
 * structured clone before writing to IndexedDB. Awaiting the blob data happens
 * here, outside any transaction.
 */
async function serializeOutboxRecord(record: OutboxRecord): Promise<OutboxRecord> {
  const serialized: OutboxRecord = { ...record }
  if (record.fullBlob !== undefined) {
    serialized.fullBlob = (await serializeBlobField(record.fullBlob)) as Blob
  }
  if (record.previewBlob !== undefined) {
    serialized.previewBlob = (await serializeBlobField(record.previewBlob)) as Blob
  }
  return serialized
}

/** Rehydrate an outbox record read from IndexedDB, restoring real Blobs. */
function rehydrateOutboxRecord(record: OutboxRecord): OutboxRecord {
  const restored: OutboxRecord = { ...record }
  if (record.fullBlob !== undefined) {
    restored.fullBlob = rehydrateBlobField(record.fullBlob) as Blob
  }
  if (record.previewBlob !== undefined) {
    restored.previewBlob = rehydrateBlobField(record.previewBlob) as Blob
  }
  return restored
}

// ---------------------------------------------------------------------------
// CatalogueStore
// ---------------------------------------------------------------------------

/**
 * The catalogue store. All read methods merge stored records with pending
 * outbox overlays; all write methods go through `applySyncResponse` or the
 * outbox helpers. When IndexedDB is unavailable the store falls back to an
 * in-memory implementation with identical semantics (`memoryOnly === true`).
 */
export class CatalogueStore {
  readonly memoryOnly: boolean

  private db: IDBDatabase | null = null
  private closed = false

  // Memory-only state (used when IndexedDB is unavailable).
  private memBrands = new Map<string, StoredBrand>()
  private memFlavours = new Map<string, StoredFlavour>()
  private memEditions = new Map<string, StoredEdition>()
  private memEans = new Map<string, StoredEanGroup>()
  private memUsers = new Map<string, StoredUser>()
  private memCollection = new Map<string, StoredFind>()
  private memWishlist = new Map<string, StoredWishlistItem>()
  private memMeta: CatalogueMeta = defaultMeta()
  private memOutbox = new Map<string, OutboxRecord>()

  /**
   * Monotonic epoch guarding outbox writes. Bumped by `clearAll` and by a
   * user-switch apply (which clears the outbox); callers that captured an
   * epoch before starting work pass it as `expectedEpoch` so their write is
   * silently skipped once a logout/clear/user-switch invalidated them.
   *
   * For IDB-backed stores the epoch is ALSO persisted in localStorage under
   * `epochStorageKey`, so a `clearAll` (or user switch) in one tab invalidates
   * stale writes captured by another tab's store instance. Memory-only stores
   * keep it purely in-memory (not shared across tabs anyway).
   */
  private dataEpoch = 0

  /** localStorage key persisting the epoch; null for memory-only stores. */
  private readonly epochStorageKey: string | null

  /**
   * Serializes write operations (`applySyncResponse`, `clearAll`) so they run
   * one after another in call order; a logout `clearAll` queued behind an
   * in-flight apply therefore wins. Rejections reach the caller but never break
   * the queue.
   */
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(memoryOnly: boolean, epochStorageKey?: string | null) {
    this.memoryOnly = memoryOnly
    this.epochStorageKey = memoryOnly ? null : (epochStorageKey ?? null)
  }

  /** Attach an open IDBDatabase (called internally by `openCatalogueStore`). */
  setDb(db: IDBDatabase): void {
    this.db = db
  }

  /**
   * Current data epoch, read fresh on every call so bumps made through another
   * store instance on the same database (e.g. another tab's `clearAll`) are
   * seen immediately. Memory-only stores return the in-memory value.
   */
  getDataEpoch(): number {
    if (this.memoryOnly || this.epochStorageKey === null) return this.dataEpoch

    const persisted = readPersistedEpoch(this.epochStorageKey)
    if (persisted !== null && persisted > this.dataEpoch) {
      // Adopt another instance's bump so later bumps build on it.
      this.dataEpoch = persisted
    }
    return this.dataEpoch
  }

  /**
   * Bump the epoch by one and persist it (IDB-backed stores). Returns the new
   * value. Called inside queued write ops so any writer that captured an
   * earlier epoch is invalidated once the bump lands.
   */
  private bumpEpoch(): number {
    const next = this.getDataEpoch() + 1
    this.dataEpoch = next
    if (this.epochStorageKey !== null) {
      writePersistedEpoch(this.epochStorageKey, next)
    }
    return next
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  close(): void {
    if (this.closed) return
    this.closed = true
    if (this.db) {
      this.db.close()
      this.db = null
    }
  }

  private requireDb(): IDBDatabase {
    if (!this.db) throw new Error('CatalogueStore is closed')
    return this.db
  }

  /**
   * Run a write operation through the serialized write queue. The caller sees
   * the operation's result or rejection; the queue itself always stays alive so
   * later writes still execute in call order.
   */
  private enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(operation, operation)
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  /** Clear every memory map and reset meta (memory-only `clearAll`). */
  private clearMemory(): void {
    this.memBrands = new Map()
    this.memFlavours = new Map()
    this.memEditions = new Map()
    this.memEans = new Map()
    this.memUsers = new Map()
    this.memCollection = new Map()
    this.memWishlist = new Map()
    this.memOutbox = new Map()
    this.memMeta = defaultMeta()
  }

  // -------------------------------------------------------------------------
  // Meta
  // -------------------------------------------------------------------------

  async getMeta(): Promise<CatalogueMeta> {
    if (this.memoryOnly) return { ...this.memMeta }

    const db = this.requireDb()
    const tx = db.transaction('meta', 'readonly')
    const meta = await getOne<CatalogueMeta>(tx, 'meta', 'sync')
    await txDone(tx)
    return meta ?? defaultMeta()
  }

  // -------------------------------------------------------------------------
  // Apply sync response
  // -------------------------------------------------------------------------

  /**
   * Validate and apply a sync response atomically. On any validation or write
   * error the previous data and cursor are left unchanged. Applies run through
   * the serialized write queue, so they execute one after another in call
   * order (a `clearAll` queued afterwards wins). When the stored meta belongs
   * to a different user than `response.currentUser`, this apply behaves like a
   * full reset INCLUDING the outbox: the previous user's catalogue, personal
   * state and pending mutations must not leak into the new session.
   */
  async applySyncResponse(response: SyncCatalogResponse): Promise<CatalogueMeta> {
    validateSyncResponse(response)
    return this.enqueueWrite(() => this.doApplySyncResponse(response))
  }

  private async doApplySyncResponse(response: SyncCatalogResponse): Promise<CatalogueMeta> {
    if (this.memoryOnly) {
      return this.applyMemory(response)
    }

    const db = this.requireDb()

    // Pre-read existing brands/flavours/meta so delta editions can resolve
    // parent names and a user switch can be detected. This read happens outside
    // the write transaction; all writes happen in one tx below.
    const preReadTx = db.transaction(['brands', 'flavours', 'meta'], 'readonly')
    const [existingBrands, existingFlavours, existingMeta] = await Promise.all([
      getAll<StoredBrand>(preReadTx, 'brands'),
      getAll<StoredFlavour>(preReadTx, 'flavours'),
      getOne<CatalogueMeta>(preReadTx, 'meta', 'sync'),
    ])
    await txDone(preReadTx)

    // A different user's data (including pending outbox mutations) must not
    // leak: force full-reset semantics even when the server sends a delta.
    const userSwitch =
      existingMeta !== undefined && existingMeta.userId !== null
        ? existingMeta.userId !== response.currentUser.id
        : false
    const fullReset = response.fullReset || userSwitch

    // A user switch clears the outbox, so bump the epoch in this queued op to
    // invalidate any flush that captured an earlier one. Same-user resets keep
    // the outbox and must NOT bump it.
    if (userSwitch) {
      this.bumpEpoch()
    }

    // Single readwrite transaction: all clears/puts/meta in one atomic unit. On
    // a user switch the outbox is cleared too; on a same-user full reset it is
    // preserved (pending mutations survive re-sync).
    const writeStores: string[] = [
      'brands',
      'flavours',
      'editions',
      'eans',
      'users',
      'collection',
      'wishlist',
      'meta',
    ]
    if (userSwitch) writeStores.push('outbox')
    const tx = db.transaction(writeStores, 'readwrite')

    try {
      if (fullReset) {
        for (const name of [
          'brands',
          'flavours',
          'editions',
          'eans',
          'users',
          'collection',
          'wishlist',
        ]) {
          tx.objectStore(name).clear()
        }
      }
      if (userSwitch) {
        tx.objectStore('outbox').clear()
      }

      // Merge existing + incoming brands/flavours so delta editions resolve
      // names. On a full reset the cleared stores start empty, so pre-existing
      // rows are not re-introduced through name resolution.
      const brandMap = new Map<string, StoredBrand>()
      if (!fullReset) {
        for (const b of existingBrands) brandMap.set(b.id, b)
      }
      for (const b of response.brands) brandMap.set(b.id, b)

      const flavourMap = new Map<string, StoredFlavour>()
      if (!fullReset) {
        for (const f of existingFlavours) flavourMap.set(f.id, f)
      }
      for (const f of response.flavours) flavourMap.set(f.id, f)

      // Upsert brands.
      const brandStore = tx.objectStore('brands')
      for (const brand of response.brands) {
        brandStore.put(brand as StoredBrand)
      }

      // Upsert flavours.
      const flavourStore = tx.objectStore('flavours')
      for (const flavour of response.flavours) {
        flavourStore.put(flavour as StoredFlavour)
      }

      // Put editions with denormalized names and searchText. The validated
      // editionType is normalized here (missing/null -> 'SPECIAL') so stored
      // rows always carry the field (E11-S3).
      const editionStore = tx.objectStore('editions')
      for (const edition of response.editions) {
        const flavour = flavourMap.get(edition.flavourId)
        const brand = flavour ? brandMap.get(flavour.brandId) : undefined
        const brandName = brand?.name ?? ''
        const flavourName = flavour?.name ?? ''
        const editionType = normalizeEditionType(edition.editionType)
        const stored: StoredEdition = {
          ...edition,
          editionType,
          brandName,
          flavourName,
          searchText: buildSearchText(
            brandName,
            flavourName,
            edition.name,
            edition.places,
            editionType,
          ),
        }
        editionStore.put(stored)
      }

      // Upsert eans. Group rows by code: a delta replaces the complete group for
      // each changed code; codes absent from the delta are untouched (E11-S5).
      const eanStore = tx.objectStore('eans')
      const eanGroups = new Map<string, StoredEanGroup>()
      for (const ean of response.eans) {
        const existing = eanGroups.get(ean.code)
        if (existing) {
          existing.targets.push({ ...ean })
        } else {
          eanGroups.set(ean.code, { code: ean.code, targets: [{ ...ean }] })
        }
      }
      for (const group of eanGroups.values()) {
        eanStore.put(group)
      }

      // Upsert users.
      const userStore = tx.objectStore('users')
      for (const user of response.users) {
        userStore.put(user as StoredUser)
      }

      // Always replace collection with the server's full personal state.
      const collectionStore = tx.objectStore('collection')
      collectionStore.clear()
      for (const find of response.myFinds) {
        collectionStore.put(find as StoredFind)
      }

      // Always replace wishlist. The store uses inline keyPath `editionId`, so
      // items are written without an explicit key (validated above).
      const wishlistStore = tx.objectStore('wishlist')
      wishlistStore.clear()
      for (const item of response.wishlist as StoredWishlistItem[]) {
        wishlistStore.put(item)
      }

      // Write meta.
      const metaRecord: CatalogueMeta = {
        key: 'sync',
        cursor: response.cursor,
        serverTime: response.serverTime,
        lastSyncedAt: response.serverTime,
        userId: response.currentUser.id,
        schemaVersion: CATALOGUE_DB_VERSION,
      }
      tx.objectStore('meta').put(metaRecord)

      await txDone(tx)
      return metaRecord
    } catch (err) {
      // Abort so no partial writes land; previous data + cursor stay unchanged.
      try {
        tx.abort()
      } catch {
        // Transaction may already be done/aborted.
      }
      throw err
    }
  }

  /** Memory-only apply: same semantics as the IDB path (snapshot/delta, atomic). */
  private applyMemory(response: SyncCatalogResponse): CatalogueMeta {
    // Build the complete new state first; only commit to the live maps when all
    // steps succeed, so a mid-apply failure leaves the previous state intact.
    const userSwitch =
      this.memMeta.userId !== null && this.memMeta.userId !== response.currentUser.id
    const fullReset = response.fullReset || userSwitch

    const nextBrands = fullReset ? new Map<string, StoredBrand>() : new Map(this.memBrands)
    const nextFlavours = fullReset ? new Map<string, StoredFlavour>() : new Map(this.memFlavours)
    const nextEditions = fullReset ? new Map<string, StoredEdition>() : new Map(this.memEditions)
    const nextEans = fullReset ? new Map<string, StoredEanGroup>() : new Map(this.memEans)
    const nextUsers = fullReset ? new Map<string, StoredUser>() : new Map(this.memUsers)

    for (const brand of response.brands) nextBrands.set(brand.id, { ...brand })
    for (const flavour of response.flavours) nextFlavours.set(flavour.id, { ...flavour })
    // Group EAN rows by code; a delta replaces the complete group for each
    // changed code (E11-S5). Codes absent from the delta are untouched.
    const eanGroups = new Map<string, StoredEanGroup>()
    for (const ean of response.eans) {
      const existing = eanGroups.get(ean.code)
      if (existing) {
        existing.targets.push({ ...ean })
      } else {
        eanGroups.set(ean.code, { code: ean.code, targets: [{ ...ean }] })
      }
    }
    for (const [code, group] of eanGroups) nextEans.set(code, group)
    for (const user of response.users) nextUsers.set(user.id, { ...user })

    // Build a merged brand/flavour map for name resolution. On a full reset the
    // cleared maps start empty; delta merges existing + incoming as before.
    const brandMap = new Map<string, StoredBrand>()
    for (const b of nextBrands.values()) brandMap.set(b.id, b)
    const flavourMap = new Map<string, StoredFlavour>()
    for (const f of nextFlavours.values()) flavourMap.set(f.id, f)

    for (const edition of response.editions) {
      const flavour = flavourMap.get(edition.flavourId)
      const brand = flavour ? brandMap.get(flavour.brandId) : undefined
      const brandName = brand?.name ?? ''
      const flavourName = flavour?.name ?? ''
      // Normalize the validated editionType (missing/null -> 'SPECIAL') so
      // memory rows match the IDB path (E11-S3).
      const editionType = normalizeEditionType(edition.editionType)
      nextEditions.set(edition.id, {
        ...edition,
        editionType,
        brandName,
        flavourName,
        searchText: buildSearchText(
          brandName,
          flavourName,
          edition.name,
          edition.places,
          editionType,
        ),
      })
    }

    // Always replace collection and wishlist with the server's full personal
    // state (the wishlist store's inline keyPath is `editionId`).
    const nextCollection = new Map<string, StoredFind>()
    for (const find of response.myFinds) nextCollection.set(find.editionId, { ...find })
    const nextWishlist = new Map<string, StoredWishlistItem>()
    for (const item of response.wishlist as StoredWishlistItem[]) {
      nextWishlist.set(item.editionId, { ...item })
    }

    // A user switch clears the previous user's pending mutations; a same-user
    // full reset preserves them. The epoch bump invalidates any flush that
    // captured an earlier one (same queued op, both paths).
    const nextOutbox = userSwitch ? new Map<string, OutboxRecord>() : new Map(this.memOutbox)
    if (userSwitch) {
      this.bumpEpoch()
    }

    const meta: CatalogueMeta = {
      key: 'sync',
      cursor: response.cursor,
      serverTime: response.serverTime,
      lastSyncedAt: response.serverTime,
      userId: response.currentUser.id,
      schemaVersion: CATALOGUE_DB_VERSION,
    }

    // Commit atomically.
    this.memBrands = nextBrands
    this.memFlavours = nextFlavours
    this.memEditions = nextEditions
    this.memEans = nextEans
    this.memUsers = nextUsers
    this.memCollection = nextCollection
    this.memWishlist = nextWishlist
    this.memOutbox = nextOutbox
    this.memMeta = meta
    return { ...meta }
  }

  // -------------------------------------------------------------------------
  // Clear all (logout / 401)
  // -------------------------------------------------------------------------

  /**
   * Atomically clear every store (catalogue, personal state, meta and outbox).
   * Used on logout or a 401 so no data of the previous session survives. Runs
   * through the serialized write queue like `applySyncResponse` and bumps the
   * data epoch in the same queued op so stale outbox writes are ignored.
   */
  async clearAll(): Promise<void> {
    return this.enqueueWrite(() => this.doClearAll())
  }

  private async doClearAll(): Promise<void> {
    // Bump BEFORE clearing so any queued put/delete that captured an earlier
    // epoch is skipped once this op runs.
    this.bumpEpoch()
    if (this.memoryOnly) {
      this.clearMemory()
      return
    }

    const db = this.requireDb()
    const tx = db.transaction([...CATALOGUE_STORE_NAMES], 'readwrite')
    try {
      for (const name of CATALOGUE_STORE_NAMES) {
        tx.objectStore(name).clear()
      }
      await txDone(tx)
    } catch (err) {
      try {
        tx.abort()
      } catch {
        // Transaction may already be done/aborted.
      }
      throw err
    }
  }

  // -------------------------------------------------------------------------
  // Brands
  // -------------------------------------------------------------------------

  async getBrand(id: string): Promise<StoredBrand | null> {
    if (this.memoryOnly) {
      const stored = this.memBrands.get(id) ?? null
      if (stored) return { ...stored }
      // Check pending overlay.
      for (const record of [...this.memOutbox.values()]
        .filter(isPendingRecord)
        .sort(byOutboxOrder)) {
        if (!isPendingRecord(record) || record.type !== 'CREATE_BRAND') continue
        const synthetic = syntheticBrand(record)
        if (synthetic && synthetic.id === id) return synthetic
      }
      return null
    }

    const db = this.requireDb()
    const tx = db.transaction(['brands', 'outbox'], 'readonly')
    const [stored, outboxRecords] = await Promise.all([
      getOne<StoredBrand>(tx, 'brands', id),
      getAll<OutboxRecord>(tx, 'outbox'),
    ])
    await txDone(tx)

    if (stored) return { ...stored }

    // Pending overlay.
    for (const record of outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)) {
      if (!isPendingRecord(record) || record.type !== 'CREATE_BRAND') continue
      const synthetic = syntheticBrand(record)
      if (synthetic && synthetic.id === id) return synthetic
    }
    return null
  }

  async listBrands(): Promise<StoredBrand[]> {
    if (this.memoryOnly) {
      const stored = [...this.memBrands.values()].filter((b) => !b.deleted).map((b) => ({ ...b }))
      const pending: StoredBrand[] = []
      for (const record of [...this.memOutbox.values()]
        .filter(isPendingRecord)
        .sort(byOutboxOrder)) {
        if (!isPendingRecord(record) || record.type !== 'CREATE_BRAND') continue
        const synthetic = syntheticBrand(record)
        if (synthetic) pending.push(synthetic)
      }
      return [...stored, ...pending].sort(byNameThenId)
    }

    const db = this.requireDb()
    const tx = db.transaction(['brands', 'outbox'], 'readonly')
    const [allBrands, outboxRecords] = await Promise.all([
      getAll<StoredBrand>(tx, 'brands'),
      getAll<OutboxRecord>(tx, 'outbox'),
    ])
    await txDone(tx)

    const stored = allBrands.filter((b) => !b.deleted).map((b) => ({ ...b }))
    const pending: StoredBrand[] = []
    for (const record of outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)) {
      if (!isPendingRecord(record) || record.type !== 'CREATE_BRAND') continue
      const synthetic = syntheticBrand(record)
      if (synthetic) pending.push(synthetic)
    }
    return [...stored, ...pending].sort(byNameThenId)
  }

  // -------------------------------------------------------------------------
  // Flavours
  // -------------------------------------------------------------------------

  async getFlavour(id: string): Promise<StoredFlavour | null> {
    if (this.memoryOnly) {
      const stored = this.memFlavours.get(id) ?? null
      if (stored) return { ...stored }
      for (const record of [...this.memOutbox.values()]
        .filter(isPendingRecord)
        .sort(byOutboxOrder)) {
        if (!isPendingRecord(record) || record.type !== 'CREATE_FLAVOUR') continue
        const synthetic = syntheticFlavour(record)
        if (synthetic && synthetic.id === id) return synthetic
      }
      return null
    }

    const db = this.requireDb()
    const tx = db.transaction(['flavours', 'outbox'], 'readonly')
    const [stored, outboxRecords] = await Promise.all([
      getOne<StoredFlavour>(tx, 'flavours', id),
      getAll<OutboxRecord>(tx, 'outbox'),
    ])
    await txDone(tx)

    if (stored) return { ...stored }

    for (const record of outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)) {
      if (!isPendingRecord(record) || record.type !== 'CREATE_FLAVOUR') continue
      const synthetic = syntheticFlavour(record)
      if (synthetic && synthetic.id === id) return synthetic
    }
    return null
  }

  async listFlavours(brandId?: string): Promise<StoredFlavour[]> {
    if (this.memoryOnly) {
      let stored = [...this.memFlavours.values()].filter((f) => !f.deleted).map((f) => ({ ...f }))
      if (brandId !== undefined) stored = stored.filter((f) => f.brandId === brandId)
      const pending: StoredFlavour[] = []
      for (const record of [...this.memOutbox.values()]
        .filter(isPendingRecord)
        .sort(byOutboxOrder)) {
        if (!isPendingRecord(record) || record.type !== 'CREATE_FLAVOUR') continue
        const synthetic = syntheticFlavour(record)
        if (!synthetic) continue
        if (brandId !== undefined && synthetic.brandId !== brandId) continue
        pending.push(synthetic)
      }
      return [...stored, ...pending].sort(byNameThenId)
    }

    const db = this.requireDb()
    const tx = db.transaction(['flavours', 'outbox'], 'readonly')
    const [allFlavours, outboxRecords] = await Promise.all([
      getAll<StoredFlavour>(tx, 'flavours'),
      getAll<OutboxRecord>(tx, 'outbox'),
    ])
    await txDone(tx)

    let stored = allFlavours.filter((f) => !f.deleted).map((f) => ({ ...f }))
    if (brandId !== undefined) stored = stored.filter((f) => f.brandId === brandId)

    const pending: StoredFlavour[] = []
    for (const record of outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)) {
      if (!isPendingRecord(record) || record.type !== 'CREATE_FLAVOUR') continue
      const synthetic = syntheticFlavour(record)
      if (!synthetic) continue
      if (brandId !== undefined && synthetic.brandId !== brandId) continue
      pending.push(synthetic)
    }
    return [...stored, ...pending].sort(byNameThenId)
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------

  /**
   * The synced member list (friend-group users). Returns copies of the stored
   * records; users have no outbox mutations, so there is no pending overlay.
   */
  async listUsers(): Promise<StoredUser[]> {
    if (this.memoryOnly) {
      return [...this.memUsers.values()].map((user) => ({ ...user }))
    }

    const db = this.requireDb()
    const tx = db.transaction('users', 'readonly')
    const users = await getAll<StoredUser>(tx, 'users')
    await txDone(tx)
    return users.map((user) => ({ ...user }))
  }

  // -------------------------------------------------------------------------
  // Editions
  // -------------------------------------------------------------------------

  async getEdition(id: string): Promise<StoredEdition | null> {
    if (this.memoryOnly) {
      const pendingRecords = [...this.memOutbox.values()]
        .filter(isPendingRecord)
        .sort(byOutboxOrder)
      const stored = this.memEditions.get(id) ?? null
      if (stored) return this.withPendingEans({ ...stored }, id, pendingRecords)
      for (const record of pendingRecords) {
        if (!isEditionCreateRecord(record)) continue
        const synthetic = this.buildPendingEdition(record)
        if (synthetic && synthetic.id === id)
          return this.withPendingEans(synthetic, id, pendingRecords)
      }
      return null
    }

    const db = this.requireDb()
    // Read everything needed for stored editions and pending overlays in ONE
    // readonly transaction; no request is issued after `txDone`.
    const tx = db.transaction(['editions', 'outbox', 'flavours', 'brands'], 'readonly')
    const [stored, outboxRecords, allFlavours, allBrands] = await Promise.all([
      getOne<StoredEdition>(tx, 'editions', id),
      getAll<OutboxRecord>(tx, 'outbox'),
      getAll<StoredFlavour>(tx, 'flavours'),
      getAll<StoredBrand>(tx, 'brands'),
    ])
    await txDone(tx)

    const pendingRecords = outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)

    if (stored) {
      return this.withPendingEans({ ...stored }, id, pendingRecords)
    }

    // Pending overlay: resolve parent names from the records read above,
    // including pending CREATE_BRAND/CREATE_FLAVOUR overlays (chained offline
    // creations). No awaits inside the loop; the transaction is already done.
    const flavourIndex = new Map<string, StoredFlavour>()
    for (const f of allFlavours) flavourIndex.set(f.id, f)
    const brandIndex = new Map<string, StoredBrand>()
    for (const b of allBrands) brandIndex.set(b.id, b)

    for (const record of pendingRecords) {
      if (!isEditionCreateRecord(record)) continue
      const synthetic = this.buildPendingEditionFromRecords(
        record,
        flavourIndex,
        brandIndex,
        pendingRecords,
      )
      if (synthetic && synthetic.id === id)
        return this.withPendingEans(synthetic, id, pendingRecords)
    }
    return null
  }

  async listEditions(flavourId?: string): Promise<StoredEdition[]> {
    if (this.memoryOnly) {
      const pendingRecords = [...this.memOutbox.values()]
        .filter(isPendingRecord)
        .sort(byOutboxOrder)
      let stored = [...this.memEditions.values()]
        .filter((e) => !e.deleted && e.mergedIntoId === null)
        .map((e) => this.withPendingEans({ ...e }, e.id, pendingRecords))
      if (flavourId !== undefined) stored = stored.filter((e) => e.flavourId === flavourId)
      const pending: StoredEdition[] = []
      for (const record of pendingRecords) {
        if (!isEditionCreateRecord(record)) continue
        const synthetic = this.buildPendingEdition(record)
        if (!synthetic) continue
        if (flavourId !== undefined && synthetic.flavourId !== flavourId) continue
        pending.push(this.withPendingEans(synthetic, synthetic.id, pendingRecords))
      }
      return [...stored, ...pending].sort(byNameThenId)
    }

    const db = this.requireDb()
    // Read everything needed for stored editions and pending overlays in ONE
    // readonly transaction; no request is issued after `txDone`.
    const tx = db.transaction(['editions', 'outbox', 'flavours', 'brands'], 'readonly')
    const [allEditions, outboxRecords, allFlavours, allBrands] = await Promise.all([
      getAll<StoredEdition>(tx, 'editions'),
      getAll<OutboxRecord>(tx, 'outbox'),
      getAll<StoredFlavour>(tx, 'flavours'),
      getAll<StoredBrand>(tx, 'brands'),
    ])
    await txDone(tx)

    const pendingRecords = outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)

    let stored = allEditions
      .filter((e) => !e.deleted && e.mergedIntoId === null)
      .map((e) => this.withPendingEans({ ...e }, e.id, pendingRecords))
    if (flavourId !== undefined) stored = stored.filter((e) => e.flavourId === flavourId)

    const flavourIndex = new Map<string, StoredFlavour>()
    for (const f of allFlavours) flavourIndex.set(f.id, f)
    const brandIndex = new Map<string, StoredBrand>()
    for (const b of allBrands) brandIndex.set(b.id, b)

    const pending: StoredEdition[] = []
    for (const record of pendingRecords) {
      if (!isEditionCreateRecord(record)) continue
      const synthetic = this.buildPendingEditionFromRecords(
        record,
        flavourIndex,
        brandIndex,
        pendingRecords,
      )
      if (!synthetic) continue
      if (flavourId !== undefined && synthetic.flavourId !== flavourId) continue
      pending.push(this.withPendingEans(synthetic, synthetic.id, pendingRecords))
    }
    return [...stored, ...pending].sort(byNameThenId)
  }

  /**
   * Overlay pending EAN outbox mutations onto an edition's `eans` array so the
   * edition shows codes attached or reassigned offline but not yet synced. The
   * input edition must already be a copy; its `eans` array is replaced, never
   * mutated in place. `pendingRecords` are the already-filtered pending outbox
   * records from the same read that produced the edition, in outbox order so
   * later records win (E11-S5).
   */
  private withPendingEans(
    edition: StoredEdition,
    editionId: string,
    pendingRecords: OutboxRecord[],
  ): StoredEdition {
    let eans = [...edition.eans]

    // Apply in outbox (sequence) order, not key/insertion order, so a later
    // REASSIGN_EAN/ATTACH_EAN wins over an earlier one.
    for (const record of [...pendingRecords].sort(byOutboxOrder)) {
      if (record.type === 'ATTACH_EAN') {
        const synthetic = syntheticEan(record)
        if (!synthetic || synthetic.editionId !== editionId) continue
        if (!eans.includes(synthetic.code)) eans.push(synthetic.code)
      } else if (record.type === 'REASSIGN_EAN') {
        const payload = record.payload ?? {}
        const code = typeof payload.code === 'string' ? payload.code : ''
        if (code.length === 0) continue
        const targetEditionId =
          typeof payload.editionId === 'string' && payload.editionId.length > 0
            ? payload.editionId
            : null
        // A reassign replaces the code's single target: remove it from this
        // edition unless the new target points here (E11-S5).
        if (targetEditionId !== editionId) {
          eans = eans.filter((c) => c !== code)
        } else if (!eans.includes(code)) {
          eans.push(code)
        }
      }
    }

    if (eans.length === edition.eans.length && eans.every((code, i) => code === edition.eans[i])) {
      return edition
    }
    return { ...edition, eans }
  }

  /** Build a pending edition overlay using memory maps (memory-only path). */
  private buildPendingEdition(record: OutboxRecord): StoredEdition | null {
    const payload = record.payload ?? {}
    const flavourId = typeof payload.flavourId === 'string' ? payload.flavourId : ''
    const pendingRecords = [...this.memOutbox.values()].filter(isPendingRecord).sort(byOutboxOrder)

    let brandName = ''
    let flavourName = ''
    if (flavourId.length > 0) {
      const storedFlavour = this.memFlavours.get(flavourId)
      if (storedFlavour) {
        flavourName = storedFlavour.name
        const brand = this.memBrands.get(storedFlavour.brandId)
        if (brand) {
          brandName = brand.name
        } else {
          // Pending CREATE_BRAND overlay for the flavour's brand.
          for (const outboxRecord of pendingRecords) {
            if (!isPendingRecord(outboxRecord) || outboxRecord.type !== 'CREATE_BRAND') continue
            const synthetic = syntheticBrand(outboxRecord)
            if (synthetic && synthetic.id === storedFlavour.brandId) {
              brandName = synthetic.name
              break
            }
          }
        }
      } else {
        // Pending CREATE_FLAVOUR overlay (possibly under a pending brand), so
        // the memory path matches the IDB path in buildPendingEditionFromRecords.
        for (const outboxRecord of pendingRecords) {
          if (!isPendingRecord(outboxRecord) || outboxRecord.type !== 'CREATE_FLAVOUR') continue
          const synthetic = syntheticFlavour(outboxRecord)
          if (synthetic && synthetic.id === flavourId) {
            flavourName = synthetic.name
            const storedBrand = this.memBrands.get(synthetic.brandId)
            if (storedBrand) {
              brandName = storedBrand.name
            } else {
              for (const brandRecord of pendingRecords) {
                if (!isPendingRecord(brandRecord) || brandRecord.type !== 'CREATE_BRAND') continue
                const pendingBrand = syntheticBrand(brandRecord)
                if (pendingBrand && pendingBrand.id === synthetic.brandId) {
                  brandName = pendingBrand.name
                  break
                }
              }
            }
            break
          }
        }
      }
    }

    return syntheticEdition(record, brandName, flavourName)
  }

  /**
   * Build a pending edition overlay from records read in one readonly
   * transaction (IDB path). Parent names resolve through stored brands/
   * flavours AND pending CREATE_BRAND/CREATE_FLAVOUR overlays, so an offline
   * "new brand + new flavour + new edition" chain shows full names. Pure and
   * synchronous: the caller must have finished all IDB requests before calling.
   */
  private buildPendingEditionFromRecords(
    record: OutboxRecord,
    flavourIndex: Map<string, StoredFlavour>,
    brandIndex: Map<string, StoredBrand>,
    outboxRecords: OutboxRecord[],
  ): StoredEdition | null {
    const payload = record.payload ?? {}
    const flavourId = typeof payload.flavourId === 'string' ? payload.flavourId : ''
    const orderedRecords = [...outboxRecords].sort(byOutboxOrder)

    let brandName = ''
    let flavourName = ''
    if (flavourId.length > 0) {
      const flavour = flavourIndex.get(flavourId)
      if (flavour) {
        flavourName = flavour.name
        const brand = brandIndex.get(flavour.brandId)
        if (brand) {
          brandName = brand.name
        } else {
          // Pending CREATE_BRAND overlay for the flavour's brand.
          for (const outboxRecord of orderedRecords) {
            if (!isPendingRecord(outboxRecord) || outboxRecord.type !== 'CREATE_BRAND') continue
            const synthetic = syntheticBrand(outboxRecord)
            if (synthetic && synthetic.id === flavour.brandId) {
              brandName = synthetic.name
              break
            }
          }
        }
      } else {
        // Pending CREATE_FLAVOUR overlay (possibly under a pending brand).
        for (const outboxRecord of orderedRecords) {
          if (!isPendingRecord(outboxRecord) || outboxRecord.type !== 'CREATE_FLAVOUR') continue
          const synthetic = syntheticFlavour(outboxRecord)
          if (synthetic && synthetic.id === flavourId) {
            flavourName = synthetic.name
            const storedBrand = brandIndex.get(synthetic.brandId)
            if (storedBrand) {
              brandName = storedBrand.name
            } else {
              for (const brandRecord of orderedRecords) {
                if (!isPendingRecord(brandRecord) || brandRecord.type !== 'CREATE_BRAND') continue
                const pendingBrand = syntheticBrand(brandRecord)
                if (pendingBrand && pendingBrand.id === synthetic.brandId) {
                  brandName = pendingBrand.name
                  break
                }
              }
            }
            break
          }
        }
      }
    }

    return syntheticEdition(record, brandName, flavourName)
  }

  // -------------------------------------------------------------------------
  // Canonical edition id (merge chain resolution)
  // -------------------------------------------------------------------------

  async resolveCanonicalEditionId(id: string): Promise<string> {
    if (this.memoryOnly) {
      const seen = new Set<string>()
      seen.add(id)
      let currentId = id
      for (let step = 0; step < MAX_MERGE_HOPS; step++) {
        const edition = this.memEditions.get(currentId)
        if (!edition) return currentId
        const nextId = edition.mergedIntoId
        if (nextId === null) return currentId
        if (!seen.add(nextId)) return id // Cycle: return original.
        currentId = nextId
      }
      return id // Step limit exhausted.
    }

    const db = this.requireDb()
    const tx = db.transaction('editions', 'readonly')
    const seen = new Set<string>()
    seen.add(id)
    let currentId = id
    try {
      for (let step = 0; step < MAX_MERGE_HOPS; step++) {
        const edition = await getOne<StoredEdition>(tx, 'editions', currentId)
        if (!edition) return currentId
        const nextId = edition.mergedIntoId
        if (nextId === null) return currentId
        if (!seen.add(nextId)) return id // Cycle: return original.
        currentId = nextId
      }
      return id // Step limit exhausted.
    } finally {
      await txDone(tx)
    }
  }

  // -------------------------------------------------------------------------
  // Collection
  // -------------------------------------------------------------------------

  async listCollection(): Promise<StoredFind[]> {
    if (this.memoryOnly) {
      const stored = [...this.memCollection.values()].map((f) => ({ ...f }))
      const pending: StoredFind[] = []
      for (const record of [...this.memOutbox.values()]
        .filter(isPendingRecord)
        .sort(byOutboxOrder)) {
        if (!isPendingRecord(record) || !isFindCreateRecord(record)) continue
        const synthetic = syntheticFind(record)
        if (synthetic) pending.push(synthetic)
      }
      // Merge: pending overrides stored by editionId.
      const map = new Map<string, StoredFind>()
      for (const find of stored) map.set(find.editionId, find)
      for (const find of pending) map.set(find.editionId, find)
      return [...map.values()].sort((a, b) => a.editionId.localeCompare(b.editionId))
    }

    const db = this.requireDb()
    const tx = db.transaction(['collection', 'outbox'], 'readonly')
    const [storedFinds, outboxRecords] = await Promise.all([
      getAll<StoredFind>(tx, 'collection'),
      getAll<OutboxRecord>(tx, 'outbox'),
    ])
    await txDone(tx)

    const pending: StoredFind[] = []
    for (const record of outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)) {
      if (!isPendingRecord(record) || !isFindCreateRecord(record)) continue
      const synthetic = syntheticFind(record)
      if (synthetic) pending.push(synthetic)
    }

    // Merge: pending overrides stored by editionId.
    const map = new Map<string, StoredFind>()
    for (const find of storedFinds) map.set(find.editionId, { ...find })
    for (const find of pending) map.set(find.editionId, find)
    return [...map.values()].sort((a, b) => a.editionId.localeCompare(b.editionId))
  }

  // -------------------------------------------------------------------------
  // Wishlist
  // -------------------------------------------------------------------------

  /**
   * The current user's wishlist. Every sync response carries the full personal
   * state, so this simply returns the stored (or memory) wishlist items as
   * copies; pending `WISHLIST_ADD`/`WISHLIST_REMOVE` outbox items are applied
   * by E2-S3 through the next sync, not here.
   */
  async listWishlist(): Promise<StoredWishlistItem[]> {
    if (this.memoryOnly) {
      return [...this.memWishlist.values()].map((item) => ({ ...item }))
    }

    const db = this.requireDb()
    const tx = db.transaction('wishlist', 'readonly')
    const items = await getAll<StoredWishlistItem>(tx, 'wishlist')
    await txDone(tx)
    return items.map((item) => ({ ...item }))
  }

  // -------------------------------------------------------------------------
  // EAN lookup
  // -------------------------------------------------------------------------

  async lookupEan(code: string): Promise<EanLookup | null> {
    const trimmed = code.trim()
    if (trimmed.length === 0) return null

    if (this.memoryOnly) {
      const stored = this.memEans.get(trimmed) ?? null
      const outboxRecords = [...this.memOutbox.values()].filter(isPendingRecord).sort(byOutboxOrder)
      const targets = await this.resolveEanTargetsMemory(trimmed, stored, outboxRecords)
      if (targets.length === 0) return null
      return this.buildEanLookupMemory(trimmed, targets)
    }

    const db = this.requireDb()
    const tx = db.transaction(['eans', 'outbox'], 'readonly')
    const [stored, outboxRecords] = await Promise.all([
      getOne<StoredEanGroup>(tx, 'eans', trimmed),
      getAll<OutboxRecord>(tx, 'outbox'),
    ])
    await txDone(tx)

    const targets = await this.resolveEanTargetsIdb(
      trimmed,
      stored ?? null,
      outboxRecords.filter(isPendingRecord).sort(byOutboxOrder),
    )
    if (targets.length === 0) return null
    return this.buildEanLookupIdb(trimmed, targets)
  }

  /** Combine the stored group with pending outbox records in outbox order and
   * resolve each target to a canonical edition (memory path). Returns an empty
   * array when no visible target remains. */
  private async resolveEanTargetsMemory(
    code: string,
    stored: StoredEanGroup | null,
    outboxRecords: OutboxRecord[],
  ): Promise<SyncEan[]> {
    let targets = stored ? stored.targets.map((t) => ({ ...t })) : []
    const orderedRecords = [...outboxRecords].sort(byOutboxOrder)

    for (const record of orderedRecords) {
      if (record.type === 'ATTACH_EAN') {
        const synthetic = syntheticEan(record)
        if (!synthetic || synthetic.code !== code) continue
        targets.push({ ...synthetic })
      } else if (record.type === 'REASSIGN_EAN') {
        const payload = record.payload ?? {}
        const payloadCode = typeof payload.code === 'string' ? payload.code : ''
        if (payloadCode !== code) continue
        // A reassign replaces the whole target set with its single target.
        targets = [
          {
            code,
            flavourId:
              typeof payload.flavourId === 'string' && payload.flavourId.length > 0
                ? payload.flavourId
                : null,
            editionId:
              typeof payload.editionId === 'string' && payload.editionId.length > 0
                ? payload.editionId
                : null,
            source: payloadSource(payload),
            createdBy: '',
            createdAt: record.createdAt ?? '',
          },
        ]
      }
    }

    return this.canonicalizeEanTargetsMemory(targets, orderedRecords)
  }

  /** Combine the stored group with pending outbox records (IDB path). */
  private async resolveEanTargetsIdb(
    code: string,
    stored: StoredEanGroup | null,
    outboxRecords: OutboxRecord[],
  ): Promise<SyncEan[]> {
    let targets = stored ? stored.targets.map((t) => ({ ...t })) : []
    const orderedRecords = [...outboxRecords].sort(byOutboxOrder)

    for (const record of orderedRecords) {
      if (record.type === 'ATTACH_EAN') {
        const synthetic = syntheticEan(record)
        if (!synthetic || synthetic.code !== code) continue
        targets.push({ ...synthetic })
      } else if (record.type === 'REASSIGN_EAN') {
        const payload = record.payload ?? {}
        const payloadCode = typeof payload.code === 'string' ? payload.code : ''
        if (payloadCode !== code) continue
        // A reassign replaces the whole target set with its single target.
        targets = [
          {
            code,
            flavourId:
              typeof payload.flavourId === 'string' && payload.flavourId.length > 0
                ? payload.flavourId
                : null,
            editionId:
              typeof payload.editionId === 'string' && payload.editionId.length > 0
                ? payload.editionId
                : null,
            source: payloadSource(payload),
            createdBy: '',
            createdAt: record.createdAt ?? '',
          },
        ]
      }
    }

    return this.canonicalizeEanTargetsIdb(targets, orderedRecords)
  }

  /**
   * Canonicalize edition targets through merge chains (memory path), drop
   * targets whose flavour/edition or any brand/flavour ancestor is missing or
   * deleted, dedupe semantically equal targets and sort deterministically
   * (backend parity order). Pending outbox records are checked so
   * offline-created flavours/editions/brands are kept.
   */
  private canonicalizeEanTargetsMemory(
    targets: SyncEan[],
    pendingRecords: OutboxRecord[],
  ): SyncEan[] {
    const seen = new Set<string>()
    const result: SyncEan[] = []

    for (const target of targets) {
      let editionId = target.editionId
      if (editionId) {
        const canonicalId = this.resolveCanonicalEditionMemory(editionId)
        // Fall back to the original when the canonical edition is missing.
        editionId = this.memEditions.has(canonicalId) ? canonicalId : editionId
      }

      // A target needs a flavour or an edition; the effective flavour is the
      // target's own flavour, or the canonical edition's flavour.
      if (!target.flavourId && !editionId) continue
      if (target.flavourId && !this.flavourActiveMemory(target.flavourId, pendingRecords)) {
        continue
      }
      if (editionId) {
        const storedEdition = this.memEditions.get(editionId)
        if (!storedEdition || storedEdition.deleted) {
          // Check for pending CREATE_EDITION or CREATE_EDITION_FIND with matching id.
          if (!pendingEditionRecordById(pendingRecords, editionId)) continue
        }
        const flavourId = this.editionFlavourIdMemory(editionId, pendingRecords)
        if (!flavourId || !this.flavourActiveMemory(flavourId, pendingRecords)) continue
      }

      // Dedupe semantically equal targets after canonicalisation.
      const key = `${target.flavourId ?? ''}|${editionId ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)

      result.push({ ...target, editionId })
    }

    return sortEanTargets(result)
  }

  /** True when the brand exists and is not deleted, or a pending CREATE_BRAND creates it. */
  private brandActiveMemory(brandId: string, pendingRecords: OutboxRecord[]): boolean {
    const stored = this.memBrands.get(brandId)
    if (stored && !stored.deleted) return true
    return pendingBrandById(pendingRecords, brandId) !== null
  }

  /** True when the flavour exists and is not deleted and its brand is active. */
  private flavourActiveMemory(flavourId: string, pendingRecords: OutboxRecord[]): boolean {
    const stored = this.memFlavours.get(flavourId)
    if (stored && !stored.deleted) {
      return this.brandActiveMemory(stored.brandId, pendingRecords)
    }
    const pending = pendingFlavourById(pendingRecords, flavourId)
    if (pending) return this.brandActiveMemory(pending.brandId, pendingRecords)
    return false
  }

  /** The flavour id of a stored or pending edition, or null when unknown. */
  private editionFlavourIdMemory(editionId: string, pendingRecords: OutboxRecord[]): string | null {
    const stored = this.memEditions.get(editionId)
    if (stored && !stored.deleted) return stored.flavourId || null
    const pendingRecord = pendingEditionRecordById(pendingRecords, editionId)
    if (pendingRecord) return pendingEditionFlavourId(pendingRecord)
    return stored ? stored.flavourId || null : null
  }

  /** Memory-only merge-chain resolution (no IDB access). */
  private resolveCanonicalEditionMemory(id: string): string {
    const seen = new Set<string>()
    seen.add(id)
    let currentId = id
    for (let step = 0; step < MAX_MERGE_HOPS; step++) {
      const edition = this.memEditions.get(currentId)
      if (!edition) return currentId
      const nextId = edition.mergedIntoId
      if (nextId === null) return currentId
      if (!seen.add(nextId)) return id // Cycle: return original.
      currentId = nextId
    }
    return id // Step limit exhausted.
  }

  /** Canonicalize edition targets through merge chains (IDB path). Pending
   * outbox records are checked so offline-created flavours/editions/brands
   * are kept; targets whose flavour/edition or any brand/flavour ancestor is
   * missing or deleted are dropped. */
  private async canonicalizeEanTargetsIdb(
    targets: SyncEan[],
    pendingRecords: OutboxRecord[],
  ): Promise<SyncEan[]> {
    const db = this.requireDb()
    const tx = db.transaction(['editions', 'flavours', 'brands'], 'readonly')
    const seen = new Set<string>()
    const result: SyncEan[] = []

    try {
      for (const target of targets) {
        let editionId = target.editionId
        if (editionId) {
          const canonicalId = await this.resolveCanonicalEditionIdInTx(tx, editionId)
          // Fall back to the original when the canonical edition is missing.
          const canonical = await getOne<StoredEdition>(tx, 'editions', canonicalId)
          editionId = canonical ? canonicalId : editionId
        }

        // A target needs a flavour or an edition; the effective flavour is the
        // target's own flavour, or the canonical edition's flavour.
        if (!target.flavourId && !editionId) continue
        if (
          target.flavourId &&
          !(await this.flavourActiveIdb(tx, target.flavourId, pendingRecords))
        ) {
          continue
        }
        if (editionId) {
          const storedEdition = await getOne<StoredEdition>(tx, 'editions', editionId)
          if (!storedEdition || storedEdition.deleted) {
            // Check for pending CREATE_EDITION or CREATE_EDITION_FIND with matching id.
            if (!pendingEditionRecordById(pendingRecords, editionId)) continue
          }
          const flavourId = await this.editionFlavourIdIdb(tx, editionId, pendingRecords)
          if (!flavourId || !(await this.flavourActiveIdb(tx, flavourId, pendingRecords))) {
            continue
          }
        }

        // Dedupe semantically equal targets after canonicalisation.
        const key = `${target.flavourId ?? ''}|${editionId ?? ''}`
        if (seen.has(key)) continue
        seen.add(key)

        result.push({ ...target, editionId })
      }
    } finally {
      await txDone(tx)
    }

    return sortEanTargets(result)
  }

  /** True when the brand exists and is not deleted, or a pending CREATE_BRAND creates it. */
  private async brandActiveIdb(
    tx: IDBTransaction,
    brandId: string,
    pendingRecords: OutboxRecord[],
  ): Promise<boolean> {
    const stored = await getOne<StoredBrand>(tx, 'brands', brandId)
    if (stored && !stored.deleted) return true
    return pendingBrandById(pendingRecords, brandId) !== null
  }

  /** True when the flavour exists and is not deleted and its brand is active. */
  private async flavourActiveIdb(
    tx: IDBTransaction,
    flavourId: string,
    pendingRecords: OutboxRecord[],
  ): Promise<boolean> {
    const stored = await getOne<StoredFlavour>(tx, 'flavours', flavourId)
    if (stored && !stored.deleted) {
      return this.brandActiveIdb(tx, stored.brandId, pendingRecords)
    }
    const pending = pendingFlavourById(pendingRecords, flavourId)
    if (pending) return this.brandActiveIdb(tx, pending.brandId, pendingRecords)
    return false
  }

  /** The flavour id of a stored or pending edition, or null when unknown. */
  private async editionFlavourIdIdb(
    tx: IDBTransaction,
    editionId: string,
    pendingRecords: OutboxRecord[],
  ): Promise<string | null> {
    const stored = await getOne<StoredEdition>(tx, 'editions', editionId)
    if (stored && !stored.deleted) return stored.flavourId || null
    const pendingRecord = pendingEditionRecordById(pendingRecords, editionId)
    if (pendingRecord) return pendingEditionFlavourId(pendingRecord)
    return stored ? stored.flavourId || null : null
  }

  /** Resolve canonical edition id within an open transaction (IDB path). */
  private async resolveCanonicalEditionIdInTx(tx: IDBTransaction, id: string): Promise<string> {
    const seen = new Set<string>()
    seen.add(id)
    let currentId = id
    for (let step = 0; step < MAX_MERGE_HOPS; step++) {
      const edition = await getOne<StoredEdition>(tx, 'editions', currentId)
      if (!edition) return currentId
      const nextId = edition.mergedIntoId
      if (nextId === null) return currentId
      if (!seen.add(nextId)) return id // Cycle: return original.
      currentId = nextId
    }
    return id // Step limit exhausted.
  }

  /** Build the EanLookup result with nested flavour/edition summaries (memory). */
  private async buildEanLookupMemory(code: string, targets: SyncEan[]): Promise<EanLookup> {
    const lookup: EanLookup = {
      code,
      targets: [],
      // Legacy top-level fields mirror the first target (E11-S5 contract);
      // overwritten below once nested summaries are resolved.
      flavourId: null,
      editionId: null,
      source: 'OURS',
      createdBy: '',
      createdAt: '',
      existing: true,
      flavour: null,
      edition: null,
    }

    const pendingRecords = [...this.memOutbox.values()].filter(isPendingRecord).sort(byOutboxOrder)

    for (const target of targets) {
      const eanTarget: EanTarget = {
        flavourId: target.flavourId,
        editionId: target.editionId,
        source: target.source,
        createdBy: target.createdBy ?? '',
        createdAt: target.createdAt ?? '',
        flavour: null,
        edition: null,
      }

      if (target.flavourId) {
        const storedFlavour = this.memFlavours.get(target.flavourId)
        if (storedFlavour) {
          // Stored path.
          const brand = this.memBrands.get(storedFlavour.brandId)
          eanTarget.flavour = {
            id: storedFlavour.id,
            brandId: storedFlavour.brandId,
            brandName: brand?.name ?? '',
            name: storedFlavour.name,
            normalizedName: storedFlavour.normalizedName,
          }
        } else {
          // Pending CREATE_FLAVOUR overlay.
          for (const record of pendingRecords) {
            if (record.type !== 'CREATE_FLAVOUR') continue
            const synthetic = syntheticFlavour(record)
            if (synthetic && synthetic.id === target.flavourId) {
              // Resolve brand name from stored or pending CREATE_BRAND.
              let brandName = ''
              const storedBrand = this.memBrands.get(synthetic.brandId)
              if (storedBrand) {
                brandName = storedBrand.name
              } else {
                for (const brandRecord of pendingRecords) {
                  if (brandRecord.type !== 'CREATE_BRAND') continue
                  const pendingBrand = syntheticBrand(brandRecord)
                  if (pendingBrand && pendingBrand.id === synthetic.brandId) {
                    brandName = pendingBrand.name
                    break
                  }
                }
              }
              eanTarget.flavour = {
                id: synthetic.id,
                brandId: synthetic.brandId,
                brandName,
                name: synthetic.name,
                normalizedName: synthetic.normalizedName,
              }
              break
            }
          }
        }
      }

      if (target.editionId) {
        const storedEdition = this.memEditions.get(target.editionId)
        if (storedEdition) {
          // Stored path.
          const flavour = storedEdition.flavourId
            ? this.memFlavours.get(storedEdition.flavourId)
            : undefined
          const brand = flavour ? this.memBrands.get(flavour.brandId) : undefined
          eanTarget.edition = {
            id: storedEdition.id,
            flavourId: storedEdition.flavourId,
            brandId: flavour?.brandId ?? '',
            brandName: brand?.name ?? storedEdition.brandName,
            flavourName: flavour?.name ?? storedEdition.flavourName,
            name: storedEdition.name,
            normalizedName: storedEdition.normalizedName,
            editionType: storedEdition.editionType ?? 'SPECIAL',
          }
        } else {
          // Pending CREATE_EDITION or CREATE_EDITION_FIND overlay.
          for (const record of pendingRecords) {
            if (!isEditionCreateRecord(record)) continue
            const localId = deriveLocalEditionId(record)
            if (localId !== target.editionId) continue

            const synthetic = this.buildPendingEdition(record)
            if (!synthetic) break

            // Resolve brandId from the flavour (stored or pending).
            let brandId = ''
            const storedFlavour = this.memFlavours.get(synthetic.flavourId)
            if (storedFlavour) {
              brandId = storedFlavour.brandId
            } else {
              for (const flavourRecord of pendingRecords) {
                if (flavourRecord.type !== 'CREATE_FLAVOUR') continue
                const pendingFlavour = syntheticFlavour(flavourRecord)
                if (pendingFlavour && pendingFlavour.id === synthetic.flavourId) {
                  brandId = pendingFlavour.brandId
                  break
                }
              }
            }

            eanTarget.edition = {
              id: synthetic.id,
              flavourId: synthetic.flavourId,
              brandId,
              brandName: synthetic.brandName,
              flavourName: synthetic.flavourName,
              name: synthetic.name,
              normalizedName: synthetic.normalizedName,
              editionType: synthetic.editionType ?? 'SPECIAL',
            }
            break
          }
        }
      }

      lookup.targets.push(eanTarget)
    }

    // Legacy top-level fields mirror the first target.
    if (lookup.targets.length > 0) {
      const first = lookup.targets[0]
      lookup.flavourId = first.flavourId
      lookup.editionId = first.editionId
      lookup.source = first.source
      lookup.createdBy = first.createdBy
      lookup.createdAt = first.createdAt
      lookup.flavour = first.flavour
      lookup.edition = first.edition
    }

    return lookup
  }

  /** Build the EanLookup result with nested flavour/edition summaries (IDB). */
  private async buildEanLookupIdb(code: string, targets: SyncEan[]): Promise<EanLookup> {
    const lookup: EanLookup = {
      code,
      targets: [],
      // Legacy top-level fields mirror the first target (E11-S5 contract);
      // overwritten below once nested summaries are resolved.
      flavourId: null,
      editionId: null,
      source: 'OURS',
      createdBy: '',
      createdAt: '',
      existing: true,
      flavour: null,
      edition: null,
    }

    const db = this.requireDb()
    // Read everything needed for stored records and pending overlays in ONE
    // readonly transaction; no request is issued after `txDone`.
    const tx = db.transaction(['flavours', 'editions', 'brands', 'outbox'], 'readonly')
    const [allFlavours, allEditions, allBrands, outboxRecords] = await Promise.all([
      getAll<StoredFlavour>(tx, 'flavours'),
      getAll<StoredEdition>(tx, 'editions'),
      getAll<StoredBrand>(tx, 'brands'),
      getAll<OutboxRecord>(tx, 'outbox'),
    ])
    await txDone(tx)

    const pendingRecords = outboxRecords.filter(isPendingRecord).sort(byOutboxOrder)
    const flavourIndex = new Map<string, StoredFlavour>()
    for (const f of allFlavours) flavourIndex.set(f.id, f)
    const editionIndex = new Map<string, StoredEdition>()
    for (const e of allEditions) editionIndex.set(e.id, e)
    const brandIndex = new Map<string, StoredBrand>()
    for (const b of allBrands) brandIndex.set(b.id, b)

    for (const target of targets) {
      const eanTarget: EanTarget = {
        flavourId: target.flavourId,
        editionId: target.editionId,
        source: target.source,
        createdBy: target.createdBy ?? '',
        createdAt: target.createdAt ?? '',
        flavour: null,
        edition: null,
      }

      if (target.flavourId) {
        const storedFlavour = flavourIndex.get(target.flavourId)
        if (storedFlavour) {
          // Stored path.
          const brand = brandIndex.get(storedFlavour.brandId)
          eanTarget.flavour = {
            id: storedFlavour.id,
            brandId: storedFlavour.brandId,
            brandName: brand?.name ?? '',
            name: storedFlavour.name,
            normalizedName: storedFlavour.normalizedName,
          }
        } else {
          // Pending CREATE_FLAVOUR overlay.
          for (const record of pendingRecords) {
            if (record.type !== 'CREATE_FLAVOUR') continue
            const synthetic = syntheticFlavour(record)
            if (synthetic && synthetic.id === target.flavourId) {
              // Resolve brand name from stored or pending CREATE_BRAND.
              let brandName = ''
              const storedBrand = brandIndex.get(synthetic.brandId)
              if (storedBrand) {
                brandName = storedBrand.name
              } else {
                for (const brandRecord of pendingRecords) {
                  if (brandRecord.type !== 'CREATE_BRAND') continue
                  const pendingBrand = syntheticBrand(brandRecord)
                  if (pendingBrand && pendingBrand.id === synthetic.brandId) {
                    brandName = pendingBrand.name
                    break
                  }
                }
              }
              eanTarget.flavour = {
                id: synthetic.id,
                brandId: synthetic.brandId,
                brandName,
                name: synthetic.name,
                normalizedName: synthetic.normalizedName,
              }
              break
            }
          }
        }
      }

      if (target.editionId) {
        const storedEdition = editionIndex.get(target.editionId)
        if (storedEdition) {
          // Stored path.
          const flavour = storedEdition.flavourId
            ? flavourIndex.get(storedEdition.flavourId)
            : undefined
          const brand = flavour ? brandIndex.get(flavour.brandId) : undefined
          eanTarget.edition = {
            id: storedEdition.id,
            flavourId: storedEdition.flavourId,
            brandId: flavour?.brandId ?? '',
            brandName: brand?.name ?? storedEdition.brandName,
            flavourName: flavour?.name ?? storedEdition.flavourName,
            name: storedEdition.name,
            normalizedName: storedEdition.normalizedName,
            editionType: storedEdition.editionType ?? 'SPECIAL',
          }
        } else {
          // Pending CREATE_EDITION or CREATE_EDITION_FIND overlay.
          for (const record of pendingRecords) {
            if (!isEditionCreateRecord(record)) continue
            const localId = deriveLocalEditionId(record)
            if (localId !== target.editionId) continue

            const synthetic = this.buildPendingEditionFromRecords(
              record,
              flavourIndex,
              brandIndex,
              pendingRecords,
            )
            if (!synthetic) break

            // Resolve brandId from the flavour (stored or pending).
            let brandId = ''
            const storedFlavour = flavourIndex.get(synthetic.flavourId)
            if (storedFlavour) {
              brandId = storedFlavour.brandId
            } else {
              for (const flavourRecord of pendingRecords) {
                if (flavourRecord.type !== 'CREATE_FLAVOUR') continue
                const pendingFlavour = syntheticFlavour(flavourRecord)
                if (pendingFlavour && pendingFlavour.id === synthetic.flavourId) {
                  brandId = pendingFlavour.brandId
                  break
                }
              }
            }

            eanTarget.edition = {
              id: synthetic.id,
              flavourId: synthetic.flavourId,
              brandId,
              brandName: synthetic.brandName,
              flavourName: synthetic.flavourName,
              name: synthetic.name,
              normalizedName: synthetic.normalizedName,
              editionType: synthetic.editionType ?? 'SPECIAL',
            }
            break
          }
        }
      }

      lookup.targets.push(eanTarget)
    }

    // Legacy top-level fields mirror the first target.
    if (lookup.targets.length > 0) {
      const first = lookup.targets[0]
      lookup.flavourId = first.flavourId
      lookup.editionId = first.editionId
      lookup.source = first.source
      lookup.createdBy = first.createdBy
      lookup.createdAt = first.createdAt
      lookup.flavour = first.flavour
      lookup.edition = first.edition
    }

    return lookup
  }

  // -------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------

  async searchEditions(query: string): Promise<StoredEdition[]> {
    const normalized = normalizeName(query)
    if (normalized.length === 0) return []

    const editions = await this.listEditions()
    return editions.filter((e) => e.searchText.includes(normalized))
  }

  // -------------------------------------------------------------------------
  // Outbox
  // -------------------------------------------------------------------------

  async listOutboxItems(): Promise<OutboxRecord[]> {
    if (this.memoryOnly) {
      return [...this.memOutbox.values()].map((record) => ({ ...record }))
    }

    const db = this.requireDb()
    const tx = db.transaction('outbox', 'readonly')
    const records = await getAll<OutboxRecord>(tx, 'outbox')
    await txDone(tx)
    return records.map((record) => rehydrateOutboxRecord(record))
  }

  /**
   * Write one outbox record through the serialized write queue. When
   * `expectedEpoch` is given and no longer matches the current data epoch (a
   * logout/clearAll/user-switch happened), the write is silently skipped so a
   * stale flush cannot resurrect cleared items. Blob serialization happens
   * inside the queued op but before opening the IDB transaction, keeping queue
   * order while still awaiting blob data outside any transaction.
   */
  async putOutboxItem(record: OutboxRecord, expectedEpoch?: number): Promise<void> {
    return this.enqueueWrite(async () => {
      if (expectedEpoch !== undefined && expectedEpoch !== this.getDataEpoch()) return

      if (this.memoryOnly) {
        this.memOutbox.set(record.clientMutationId, { ...record })
        return
      }

      // Serialize any Blobs BEFORE opening the transaction: structured clone in
      // some IndexedDB implementations turns a Blob into a plain object without
      // `arrayBuffer()`, so photos must be stored as ArrayBuffer-backed data.
      const stored = await serializeOutboxRecord(record)

      const db = this.requireDb()
      const tx = db.transaction('outbox', 'readwrite')
      tx.objectStore('outbox').put(stored)
      await txDone(tx)
    })
  }

  /**
   * Delete one outbox record through the serialized write queue, with the same
   * epoch guard as {@link CatalogueStore.putOutboxItem}. Deleting a missing id
   * is a no-op.
   */
  async deleteOutboxItem(clientMutationId: string, expectedEpoch?: number): Promise<void> {
    return this.enqueueWrite(async () => {
      if (expectedEpoch !== undefined && expectedEpoch !== this.getDataEpoch()) return

      if (this.memoryOnly) {
        this.memOutbox.delete(clientMutationId)
        return
      }

      const db = this.requireDb()
      const tx = db.transaction('outbox', 'readwrite')
      tx.objectStore('outbox').delete(clientMutationId)
      await txDone(tx)
    })
  }
}

// ---------------------------------------------------------------------------
// Factory functions
// ---------------------------------------------------------------------------

/**
 * Open (or create) the catalogue database and return a ready-to-use store.
 * When IndexedDB is unavailable or `open` fails, falls back to a memory-only
 * store with identical semantics and logs one warning.
 */
export async function openCatalogueStore(options?: CatalogueStoreOptions): Promise<CatalogueStore> {
  const name = options?.name ?? CATALOGUE_DB_NAME
  const version = options?.version ?? CATALOGUE_DB_VERSION
  const factory = options?.indexedDBFactory

  // Explicit memory-only mode.
  if (factory === null) {
    console.warn('Catalogue storage unavailable; using memory-only mode')
    return new CatalogueStore(true)
  }

  // No factory provided: use the global indexedDB (may be undefined in tests).
  const idbFactory = factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : null)

  if (!idbFactory) {
    console.warn('Catalogue storage unavailable; using memory-only mode')
    return new CatalogueStore(true)
  }

  let db: IDBDatabase | undefined
  let needsEansMigration = false
  try {
    const openRequest = idbFactory.open(name, version)
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      openRequest.onupgradeneeded = (event: IDBVersionChangeEvent) => {
        const db = openRequest.result
        // Create object stores if they do not exist yet.
        for (const storeName of CATALOGUE_STORE_NAMES) {
          if (!db.objectStoreNames.contains(storeName)) {
            let keyPath: string
            switch (storeName) {
              case 'brands':
                keyPath = 'id'
                break
              case 'flavours':
                keyPath = 'id'
                break
              case 'editions':
                keyPath = 'id'
                break
              case 'eans':
                keyPath = 'code'
                break
              case 'users':
                keyPath = 'id'
                break
              case 'collection':
                keyPath = 'editionId'
                break
              case 'wishlist':
                keyPath = 'editionId'
                break
              case 'meta':
                keyPath = 'key'
                break
              case 'outbox':
                keyPath = 'clientMutationId'
                break
              default:
                throw new Error(`Unknown store name: ${storeName}`)
            }
            db.createObjectStore(storeName, { keyPath })
          }
        }

        // v1 -> v2 (E11-S5): mark that we need to migrate flat eans records
        // into grouped form and reset the sync cursor. The actual migration
        // runs after the database opens in a normal transaction. Read the old
        // version from the event: `openRequest.oldVersion` is not reliably set
        // during the event under fake-indexeddb.
        const oldVersion = (event as IDBVersionChangeEvent).oldVersion
        if (oldVersion > 0 && oldVersion < 2) {
          needsEansMigration = true
        }
      }
      openRequest.onsuccess = () => resolve(openRequest.result)
      openRequest.onerror = () => reject(openRequest.error ?? new Error('IndexedDB open failed'))
      openRequest.onblocked = () => reject(new Error('IndexedDB open blocked'))
    })

    // Capture a non-optional reference for the remaining uses in this
    // block: TypeScript does not narrow the mutable `db` inside the
    // `onversionchange` closure below. Throwing here (rather than
    // returning) lets the outer catch fall back to memory-only mode,
    // as the post-try `if (!db)` check would have done.
    const connection = db
    if (!connection) {
      throw new Error('IndexedDB open returned no database')
    }

    // Run the v1 -> v2 eans migration in a normal transaction after the
    // database opens. Detection is idempotent on every open: the upgrade flag
    // covers the first v1 -> v2 open, the `eansMigrated` marker (written in
    // the same transaction as the rewrite) short-circuits already-migrated
    // databases, and a legacy-flat-record scan catches a database whose
    // migration transaction aborted after the version had already committed
    // to 2. If the migration fails, let the error propagate to the outer
    // catch which falls back to memory-only mode (safer than returning a
    // broken store); the next open retries the migration.
    const alreadyMigrated = await readEansMigratedMarker(connection)
    if (!alreadyMigrated && (needsEansMigration || (await hasLegacyEanRecords(connection)))) {
      await migrateEansToGroupsDb(connection)
    }

    // v2 -> v3 (E12-S4): once-only reset of waiting outbox photos that failed
    // with the removed PHOTO_METADATA_REJECTED error. Gated on the requested
    // schema version so test opens at older versions do not write the marker;
    // the marker check is idempotent and retries an aborted migration.
    if (version >= 3) {
      const outboxPhotoRetryMigrated = await readOutboxPhotoRetryMarker(connection)
      if (!outboxPhotoRetryMigrated) {
        await migrateOutboxPhotoMetadataRetryDb(connection)
      }
    }

    // Release the connection when another tab/context requests a version
    // change, so the upgrade is not blocked by this stale connection.
    connection.onversionchange = () => {
      try {
        connection.close()
      } catch {
        // Connection already closed; nothing to do.
      }
    }
  } catch {
    // Close a database that opened successfully but failed a later step
    // (e.g. the eans migration) so the connection is not leaked; the
    // memory-only fallback does not use it.
    if (db) {
      try {
        db.close()
      } catch {
        // Connection already closed; nothing to do.
      }
    }
    console.warn('Catalogue storage unavailable; using memory-only mode')
    return new CatalogueStore(true)
  }

  if (!db) {
    console.warn('Catalogue storage unavailable; using memory-only mode')
    return new CatalogueStore(true)
  }
  const store = new CatalogueStore(false, `${EPOCH_STORAGE_PREFIX}${name}`)
  store.setDb(db)
  return store
}

/** Cached promise for the default catalogue database. */
let defaultStorePromise: Promise<CatalogueStore> | null = null

/**
 * Return the singleton catalogue store for the default database name. The
 * promise is cached so concurrent callers share one open request. A memory-only
 * fallback (IndexedDB unavailable at that moment) is NOT cached forever: the
 * next call retries opening IndexedDB, while a real IDB-backed store stays
 * cached.
 */
export function getCatalogueStore(): Promise<CatalogueStore> {
  if (!defaultStorePromise) {
    defaultStorePromise = openCatalogueStore().catch((err: unknown) => {
      // Never cache a failed open; the next call retries.
      defaultStorePromise = null
      throw err
    })
  }
  const promise = defaultStorePromise
  return promise.then((store) => {
    if (store.memoryOnly && defaultStorePromise === promise) {
      // Allow the next caller to retry IndexedDB instead of reusing the
      // memory-only fallback forever. The in-flight store keeps working for
      // callers that already received it.
      defaultStorePromise = null
    }
    return store
  })
}
