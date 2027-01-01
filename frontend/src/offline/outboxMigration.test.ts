import 'fake-indexeddb/auto'
import { describe, it, expect, afterEach } from 'vitest'
import { openCatalogueStore } from './CatalogueStore'
import type { OutboxRecord } from './schema'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let dbCounter = 0
const dbNames: string[] = []

function uniqueDbName(prefix: string): string {
  dbCounter += 1
  const name = `${prefix}-${Date.now()}-${dbCounter}`
  dbNames.push(name)
  return name
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'))
    request.onblocked = () => reject(new Error('deleteDatabase blocked'))
  })
}

/** Read a meta-store record from the raw IndexedDB (no store-layer accessor). */
function readMetaRaw(name: string, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name)
    request.onerror = () => reject(request.error ?? new Error('open failed'))
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('meta', 'readonly')
      const get = tx.objectStore('meta').get(key)
      get.onsuccess = () => {
        db.close()
        resolve(get.result)
      }
      get.onerror = () => {
        db.close()
        reject(get.error ?? new Error('get failed'))
      }
    }
  })
}

function bytesOf(blob: Blob | undefined): Promise<number[]> {
  if (!blob) return Promise.reject(new Error('missing blob'))
  return blob.arrayBuffer().then((buffer) => Array.from(new Uint8Array(buffer)))
}

const FULL_BYTES = [1, 2, 3, 4, 250, 251, 252]
const PREVIEW_BYTES = [9, 8, 7]

function fullBlob(): Blob {
  return new Blob([new Uint8Array(FULL_BYTES)], { type: 'image/jpeg' })
}

function previewBlob(): Blob {
  return new Blob([new Uint8Array(PREVIEW_BYTES)], { type: 'image/jpeg' })
}

const MARKER_KEY = 'outboxPhotoMetadataRetryMigrated'

afterEach(async () => {
  for (const name of dbNames.splice(0)) {
    await deleteDatabase(name)
  }
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('outbox photo metadata retry migration (schema v2 -> v3)', () => {
  it('resets failed PHOTO_METADATA_REJECTED photo items to pending once and keeps blobs', async () => {
    const name = uniqueDbName('outbox-retry')

    // Seed a v2 database (what an existing installation has before this change).
    const v2 = await openCatalogueStore({ name, version: 2 })
    const failedPhoto: OutboxRecord = {
      clientMutationId: 'mut-photo',
      type: 'CREATE_FIND',
      payload: { editionId: 'e1' },
      status: 'failed',
      error: 'PHOTO_METADATA_REJECTED',
      attempts: 3,
      nextRetryAt: '2099-01-01T00:00:00Z',
      fullBlob: fullBlob(),
      previewBlob: previewBlob(),
      sequence: 1,
      createdAt: '2026-01-01T00:00:00Z',
    }
    const failedOther: OutboxRecord = {
      clientMutationId: 'mut-other',
      type: 'CREATE_FIND',
      payload: { editionId: 'e2' },
      status: 'failed',
      error: 'VALIDATION_ERROR',
      attempts: 1,
      nextRetryAt: null,
      fullBlob: fullBlob(),
      previewBlob: previewBlob(),
      sequence: 2,
      createdAt: '2026-01-01T00:01:00Z',
    }
    const pending: OutboxRecord = {
      clientMutationId: 'mut-pending',
      type: 'ATTACH_EAN',
      payload: { code: '4006381333931', editionId: 'e1' },
      status: 'pending',
      error: null,
      attempts: 0,
      nextRetryAt: null,
      sequence: 3,
      createdAt: '2026-01-01T00:02:00Z',
    }
    await v2.putOutboxItem(failedPhoto)
    await v2.putOutboxItem(failedOther)
    await v2.putOutboxItem(pending)
    v2.close()

    // No marker exists at v2.
    expect(await readMetaRaw(name, MARKER_KEY)).toBeUndefined()

    // Reopen at the current version (3): the migration runs once.
    const migrated = await openCatalogueStore({ name })
    const items = await migrated.listOutboxItems()

    const photo = items.find((item) => item.clientMutationId === 'mut-photo')
    expect(photo).toBeDefined()
    expect(photo?.status).toBe('pending')
    expect(photo?.error).toBeNull()
    expect(photo?.attempts).toBe(0)
    expect(photo?.nextRetryAt).toBeNull()
    expect(await bytesOf(photo?.fullBlob)).toEqual(FULL_BYTES)
    expect(await bytesOf(photo?.previewBlob)).toEqual(PREVIEW_BYTES)

    const other = items.find((item) => item.clientMutationId === 'mut-other')
    expect(other?.status).toBe('failed')
    expect(other?.error).toBe('VALIDATION_ERROR')
    expect(other?.attempts).toBe(1)

    const stillPending = items.find((item) => item.clientMutationId === 'mut-pending')
    expect(stillPending?.status).toBe('pending')

    expect(await readMetaRaw(name, MARKER_KEY)).toEqual({ key: MARKER_KEY, migrated: true })
    migrated.close()
  })

  it('does not reset an item that fails with PHOTO_METADATA_REJECTED again after the migration', async () => {
    const name = uniqueDbName('outbox-retry-once')
    const v2 = await openCatalogueStore({ name, version: 2 })
    await v2.putOutboxItem({
      clientMutationId: 'mut-photo',
      type: 'CREATE_FIND',
      payload: { editionId: 'e1' },
      status: 'failed',
      error: 'PHOTO_METADATA_REJECTED',
      attempts: 1,
      nextRetryAt: null,
      fullBlob: fullBlob(),
      previewBlob: previewBlob(),
      sequence: 1,
      createdAt: '2026-01-01T00:00:00Z',
    })
    v2.close()

    const migrated = await openCatalogueStore({ name })
    const after = await migrated.listOutboxItems()
    expect(after[0]?.status).toBe('pending')

    // It fails with the same error again after the marker is present.
    await migrated.putOutboxItem({
      ...after[0],
      status: 'failed',
      error: 'PHOTO_METADATA_REJECTED',
      attempts: 1,
      nextRetryAt: null,
    })
    migrated.close()

    const reopened = await openCatalogueStore({ name })
    const items = await reopened.listOutboxItems()
    expect(items[0]?.status).toBe('failed')
    expect(items[0]?.error).toBe('PHOTO_METADATA_REJECTED')
    reopened.close()
  })

  it('writes the marker on a fresh database and never resets later failures', async () => {
    const name = uniqueDbName('outbox-retry-fresh')

    const fresh = await openCatalogueStore({ name })
    expect(await readMetaRaw(name, MARKER_KEY)).toEqual({ key: MARKER_KEY, migrated: true })
    await fresh.putOutboxItem({
      clientMutationId: 'mut-late',
      type: 'ADD_EDITION_PHOTO',
      payload: { editionId: 'e1' },
      status: 'failed',
      error: 'PHOTO_METADATA_REJECTED',
      attempts: 2,
      nextRetryAt: null,
      fullBlob: fullBlob(),
      previewBlob: previewBlob(),
      sequence: 1,
      createdAt: '2026-01-02T00:00:00Z',
    })
    fresh.close()

    const reopened = await openCatalogueStore({ name })
    const items = await reopened.listOutboxItems()
    expect(items[0]?.status).toBe('failed')
    expect(items[0]?.error).toBe('PHOTO_METADATA_REJECTED')
    reopened.close()
  })
})
