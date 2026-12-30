import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { openCatalogueStore } from './CatalogueStore'
import type { CatalogueStore } from './CatalogueStore'
import {
  createClientMutationId,
  blobToBase64,
  backoffDelayMs,
  enqueueOutboxMutation,
  enqueueOutboxMutations,
  listOutboxItems,
  retryOutboxItem,
  flushOutbox,
  removeOutboxItem,
  resolveLocalId,
  OUTBOX_CHANGED_EVENT,
} from './Outbox'
import type { MutationRequest, MutationResponse } from '../api/sync'
import { ApiError } from '../api/client'
import { NetworkError } from '../lib/errors'

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

let dbCounter = 0
function uniqueDbName(prefix: string): string {
  dbCounter += 1
  return `${prefix}-${Date.now()}-${dbCounter}`
}

async function deleteDatabase(name: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'))
    request.onblocked = () => reject(new Error('deleteDatabase blocked'))
  })
}

/** Small test blob. */
function testBlob(content: string): Blob {
  return new Blob([content], { type: 'image/jpeg' })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Outbox', () => {
  let store: CatalogueStore
  let dbName: string

  beforeEach(async () => {
    dbName = uniqueDbName('outbox-test')
    store = await openCatalogueStore({ name: dbName })
  })

  afterEach(async () => {
    store.close()
    await deleteDatabase(dbName)
  })

  describe('createClientMutationId', () => {
    it('creates a unique ID', () => {
      const id1 = createClientMutationId()
      const id2 = createClientMutationId()
      expect(id1).not.toBe(id2)
      expect(typeof id1).toBe('string')
      expect(id1.length).toBeGreaterThan(0)
    })
  })

  describe('blobToBase64', () => {
    it('converts a blob to base64', async () => {
      const blob = testBlob('Hello, World!')
      const base64 = await blobToBase64(blob)
      expect(typeof base64).toBe('string')
      expect(base64.length).toBeGreaterThan(0)
    })

    it('throws on unsupported blob', async () => {
      const fakeBlob = {} as Blob
      await expect(blobToBase64(fakeBlob)).rejects.toThrow('Unsupported blob encoding')
    })
  })

  describe('backoffDelayMs', () => {
    it('backoffDelayMs jitter bounds and 60s cap', () => {
      // Jitter = floor(capped * 0.5 * random()).
      const zeroRandom = () => 0
      expect(backoffDelayMs(1, zeroRandom)).toBe(1000) // 1000 + 0
      expect(backoffDelayMs(2, zeroRandom)).toBe(2000) // 2000 + 0
      expect(backoffDelayMs(3, zeroRandom)).toBe(4000) // 4000 + 0

      const oneRandom = () => 1
      expect(backoffDelayMs(1, oneRandom)).toBe(1500) // 1000 + 500
      expect(backoffDelayMs(2, oneRandom)).toBe(3000) // 2000 + 1000
      expect(backoffDelayMs(3, oneRandom)).toBe(6000) // 4000 + 2000

      // Cap at 60 seconds (attempt 10 with zero jitter).
      expect(backoffDelayMs(10, zeroRandom)).toBe(60000)
    })

    it('handles attempt < 1', () => {
      const random = () => 0
      expect(backoffDelayMs(0, random)).toBe(1000)
    })
  })

  describe('enqueueOutboxMutation', () => {
    it('creates a pending record with sequence and blobs', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      const record = await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'e1' },
          name: 'Test find',
          scanTime: '2026-12-30T12:00:00Z',
          fullBlob,
          previewBlob,
        },
        store,
      )

      expect(record.clientMutationId).toBeTruthy()
      expect(record.type).toBe('CREATE_FIND')
      expect(record.status).toBe('pending')
      expect(record.sequence).toBe(1)
      expect(record.attempts).toBe(0)
      expect(record.nextRetryAt).toBeNull()
      expect(record.fullBlob).toBeDefined()
      expect(record.previewBlob).toBeDefined()

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(1)
      expect(items[0].clientMutationId).toBe(record.clientMutationId)
    })

    it('preserves an explicit non-empty clientMutationId', async () => {
      const record = await enqueueOutboxMutation(
        { type: 'CREATE_BRAND', clientMutationId: 'explicit-id-123' },
        store,
      )

      expect(record.clientMutationId).toBe('explicit-id-123')

      const items = await listOutboxItems(store)
      expect(items[0].clientMutationId).toBe('explicit-id-123')
    })

    it('generates a fresh id when clientMutationId is omitted', async () => {
      const record = await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      expect(record.clientMutationId).toBeTruthy()
      expect(record.clientMutationId.length).toBeGreaterThan(0)
    })

    it('generates a fresh id when clientMutationId is empty or whitespace', async () => {
      const r1 = await enqueueOutboxMutation({ type: 'CREATE_BRAND', clientMutationId: '' }, store)
      const r2 = await enqueueOutboxMutation(
        { type: 'CREATE_FLAVOUR', clientMutationId: '   ' },
        store,
      )

      expect(r1.clientMutationId).toBeTruthy()
      expect(r2.clientMutationId).toBeTruthy()
      expect(r1.clientMutationId).not.toBe('')
      expect(r2.clientMutationId).not.toBe('   ')
    })

    it('assigns incrementing sequence numbers', async () => {
      const r1 = await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)
      const r2 = await enqueueOutboxMutation({ type: 'CREATE_FLAVOUR' }, store)
      const r3 = await enqueueOutboxMutation({ type: 'CREATE_EDITION' }, store)

      expect(r1.sequence).toBe(1)
      expect(r2.sequence).toBe(2)
      expect(r3.sequence).toBe(3)
    })
  })

  describe('listOutboxItems', () => {
    it('returns items sorted by sequence', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)
      await enqueueOutboxMutation({ type: 'CREATE_FLAVOUR' }, store)
      await enqueueOutboxMutation({ type: 'CREATE_EDITION' }, store)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(3)
      expect(items[0].sequence).toBe(1)
      expect(items[1].sequence).toBe(2)
      expect(items[2].sequence).toBe(3)
    })
  })

  describe('retryOutboxItem', () => {
    it('resets a failed item to pending', async () => {
      const record = await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)
      await store.putOutboxItem({
        ...record,
        status: 'failed',
        error: 'VALIDATION_ERROR',
        attempts: 2,
        nextRetryAt: null,
      })

      await retryOutboxItem(record.clientMutationId, store)

      const items = await listOutboxItems(store)
      const updated = items.find((i) => i.clientMutationId === record.clientMutationId)
      expect(updated?.status).toBe('pending')
      expect(updated?.error).toBeNull()
      expect(updated?.attempts).toBe(0)
      expect(updated?.nextRetryAt).toBeNull()
    })
  })

  describe('flushOutbox', () => {
    it('flushes a CREATE_FIND with blobs and deletes the item', async () => {
      const fullBlob = testBlob('full image data')
      const previewBlob = testBlob('preview image data')

      await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'e1' },
          name: 'Test find',
          fullBlob,
          previewBlob,
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        expect(body.type).toBe('CREATE_FIND')
        expect(body.photo).toBeDefined()
        expect(body.photo?.fullBase64).toBeTruthy()
        expect(body.photo?.previewBase64).toBeTruthy()

        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'find-1', photoId: 'p1', editionId: 'e1' },
        }
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(1)
      expect(summary.replayed).toBe(0)
      expect(summary.pending).toBe(0)
      expect(summary.failed).toBe(0)
      expect(submitMock).toHaveBeenCalledTimes(1)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)
    })

    it('reconciles temp IDs after server ID arrives', async () => {
      // Enqueue a chain: brand -> flavour -> edition.
      await enqueueOutboxMutation(
        { type: 'CREATE_BRAND', payload: { localId: 'local-b', name: 'B' } },
        store,
      )
      await enqueueOutboxMutation(
        { type: 'CREATE_FLAVOUR', payload: { localId: 'local-f', brandId: 'local-b', name: 'F' } },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION',
          payload: { localId: 'local-e', flavourId: 'local-f', name: 'E' },
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        // Simulate server assigning real IDs.
        if (body.type === 'CREATE_BRAND') {
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'brand-server' },
          }
        }
        if (body.type === 'CREATE_FLAVOUR') {
          // The flavour payload should have been reconciled to use brand-server.
          expect(body.payload.brandId).toBe('brand-server')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'flavour-server' },
          }
        }
        if (body.type === 'CREATE_EDITION') {
          // The edition payload should have been reconciled to use flavour-server.
          expect(body.payload.flavourId).toBe('flavour-server')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'edition-server' },
          }
        }
        throw new Error(`Unexpected type: ${body.type}`)
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(3)
      expect(submitMock).toHaveBeenCalledTimes(3)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)
    })

    it('reconciles temp IDs in CREATE_FIND after CREATE_EDITION', async () => {
      // Enqueue a chain: edition -> find (find references the edition's localId).
      await enqueueOutboxMutation(
        { type: 'CREATE_EDITION', payload: { localId: 'local-ed', name: 'E' } },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'local-ed' },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        if (body.type === 'CREATE_EDITION') {
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'ed-server' },
          }
        }
        if (body.type === 'CREATE_FIND') {
          // The find payload should have been reconciled to use ed-server.
          expect(body.payload.editionId).toBe('ed-server')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'find-server' },
          }
        }
        throw new Error(`Unexpected type: ${body.type}`)
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(2)
      expect(submitMock).toHaveBeenCalledTimes(2)
      // Both submitted in order: edition first, then find.
      expect(submitMock.mock.calls[0][0].type).toBe('CREATE_EDITION')
      expect(submitMock.mock.calls[1][0].type).toBe('CREATE_FIND')

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)
    })

    it('reconciles brand -> flavour -> CREATE_EDITION_FIND and records aliases', async () => {
      // Enqueue a chain: brand -> flavour -> atomic edition+find.
      await enqueueOutboxMutation(
        { type: 'CREATE_BRAND', payload: { localId: 'local-b', name: 'B' } },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'CREATE_FLAVOUR',
          payload: { localId: 'local-f', brandId: 'local-b', name: 'F' },
        },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: {
            localId: 'local-e',
            flavourId: 'local-f',
            name: 'Atomic Edition',
            source: 'OURS',
            clientFoundAt: '2026-12-30T12:00:00Z',
            placeText: 'Berlin',
            placeCountry: 'Germany',
          },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        if (body.type === 'CREATE_BRAND') {
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'b-server' },
          }
        }
        if (body.type === 'CREATE_FLAVOUR') {
          // The flavour payload should have been reconciled to use b-server.
          expect(body.payload.brandId).toBe('b-server')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'f-server' },
          }
        }
        if (body.type === 'CREATE_EDITION_FIND') {
          // The find payload should have been reconciled to use f-server.
          expect(body.payload.flavourId).toBe('f-server')
          expect(body.payload.localId).toBe('local-e')
          expect(body.photo?.fullBase64).toBeTruthy()
          expect(body.photo?.previewBase64).toBeTruthy()
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'e-server', find: { id: 'find-server' } },
          }
        }
        throw new Error(`Unexpected type: ${body.type}`)
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(3)
      expect(submitMock).toHaveBeenCalledTimes(3)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)

      // Aliases recorded for brand, flavour and the atomic edition+find.
      expect(await resolveLocalId('local-b', store)).toBe('b-server')
      expect(await resolveLocalId('local-f', store)).toBe('f-server')
      expect(await resolveLocalId('local-e', store)).toBe('e-server')
      // Unknown local ID returns unchanged.
      expect(await resolveLocalId('local-unknown', store)).toBe('local-unknown')
      // Non-local IDs pass through unchanged.
      expect(await resolveLocalId('server-id', store)).toBe('server-id')
    })

    it('reconciles ATTACH_EAN editionId after CREATE_EDITION_FIND and records alias', async () => {
      // E11-S3: barcode attached to a new special edition created offline.
      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: {
            localId: 'local-e',
            flavourId: 'f-server',
            name: 'Atomic Edition',
            source: 'OURS',
            clientFoundAt: '2026-12-30T12:00:00Z',
          },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'ATTACH_EAN',
          payload: { code: '1234567890123', editionId: 'local-e' },
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        if (body.type === 'CREATE_EDITION_FIND') {
          expect(body.payload.localId).toBe('local-e')
          expect(body.photo?.fullBase64).toBeTruthy()
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'e-server', find: { id: 'find-server' } },
          }
        }
        if (body.type === 'ATTACH_EAN') {
          // The ATTACH_EAN payload should have been reconciled to use e-server.
          expect(body.payload.editionId).toBe('e-server')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: '1234567890123' },
          }
        }
        throw new Error(`Unexpected type: ${body.type}`)
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(2)
      expect(submitMock).toHaveBeenCalledTimes(2)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)

      // Alias recorded for the atomic edition+find.
      expect(await resolveLocalId('local-e', store)).toBe('e-server')
    })

    it('reconciles ATTACH_EAN editionId after replayed CREATE_EDITION_FIND and records alias', async () => {
      // Same as above but the CREATE_EDITION_FIND is replayed (lost response).
      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: {
            localId: 'local-e',
            flavourId: 'f-server',
            name: 'Atomic Edition',
            source: 'OURS',
            clientFoundAt: '2026-12-30T12:00:00Z',
          },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'ATTACH_EAN',
          payload: { code: '1234567890123', editionId: 'local-e' },
        },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        if (body.type === 'CREATE_EDITION_FIND') {
          callCount++
          if (callCount === 1) {
            // Simulate server applied but response lost.
            throw new NetworkError('offline')
          }
          // Second attempt: server replays with the original result.
          return {
            status: 'replayed',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'e-server', find: { id: 'find-server' } },
          }
        }
        if (body.type === 'ATTACH_EAN') {
          // The ATTACH_EAN payload should have been reconciled to use e-server.
          expect(body.payload.editionId).toBe('e-server')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: '1234567890123' },
          }
        }
        throw new Error(`Unexpected type: ${body.type}`)
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(2)

      // Flush again with force to bypass nextRetryAt.
      const summary2 = await flushOutbox({ store, submit: submitMock, force: true })

      expect(summary2.replayed).toBe(1)
      expect(summary2.applied).toBe(1)
      expect(summary2.pending).toBe(0)
      expect(summary2.failed).toBe(0)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)

      // Alias recorded for the atomic edition+find even on replay.
      expect(await resolveLocalId('local-e', store)).toBe('e-server')
    })

    it('replays CREATE_EDITION_FIND with the same clientMutationId after lost response', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')
      const fixedCmid = 'fixed-cmid-123'

      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: { localId: 'local-e', flavourId: 'f1', name: 'Atomic', source: 'OURS' },
          fullBlob,
          previewBlob,
          clientMutationId: fixedCmid,
        },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        callCount++
        if (callCount === 1) {
          // Simulate server applied but response lost.
          throw new NetworkError('offline')
        }
        // Second attempt: server replays with the original result.
        return {
          status: 'replayed',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'e-server', find: { id: 'f-server' } },
        }
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].clientMutationId).toBe(fixedCmid)
      expect(items[0].type).toBe('CREATE_EDITION_FIND')
      expect(items[0].payload?.localId).toBe('local-e')
      expect(items[0].fullBlob).toBeDefined()
      expect(items[0].previewBlob).toBeDefined()
      expect(items[0].status).toBe('pending')
      expect(items[0].attempts).toBe(1)

      // Flush again with force to bypass nextRetryAt.
      const summary2 = await flushOutbox({ store, submit: submitMock, force: true })

      expect(summary2.replayed).toBe(1)
      expect(summary2.applied).toBe(0)
      expect(summary2.pending).toBe(0)
      expect(summary2.failed).toBe(0)

      // Both submits used the same clientMutationId.
      expect(submitMock.mock.calls[0][0].clientMutationId).toBe(fixedCmid)
      expect(submitMock.mock.calls[1][0].clientMutationId).toBe(fixedCmid)
      // Same payload submitted both times.
      expect(submitMock.mock.calls[0][0].payload).toEqual(submitMock.mock.calls[1][0].payload)

      const remaining = await listOutboxItems(store)
      expect(remaining).toHaveLength(0)
    })

    it('resolveLocalId returns input unchanged when no aliases exist', async () => {
      // No mutations flushed, so no aliases recorded.
      expect(await resolveLocalId('local-xyz', store)).toBe('local-xyz')
      expect(await resolveLocalId('server-id', store)).toBe('server-id')
    })

    it('does not record alias when submit rejects (no response)', async () => {
      // Enqueue a brand mutation whose server ID would differ from the temp ID.
      await enqueueOutboxMutation(
        { type: 'CREATE_BRAND', payload: { localId: 'local-b', name: 'B' } },
        store,
      )

      const submitMock = vi.fn(async (): Promise<MutationResponse> => {
        // The response never arrives; the alias must not be recorded.
        throw new NetworkError('offline')
      })

      await flushOutbox({ store, submit: submitMock })

      // The item is still pending (retryable) and no alias was recorded.
      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
      expect(await resolveLocalId('local-b', store)).toBe('local-b')
    })

    it('rewrites payload aliases atomically when enqueued behind an in-flight flush', async () => {
      // Seed a flavour whose temp ID will be aliased to f-server by the flush.
      await enqueueOutboxMutation(
        { type: 'CREATE_FLAVOUR', payload: { localId: 'local-f', brandId: 'b1', name: 'F' } },
        store,
      )

      // Deferred submit keeps the flush in flight while we enqueue behind it.
      let resolveSubmit!: (value: MutationResponse) => void
      const deferred = new Promise<MutationResponse>((resolve) => {
        resolveSubmit = resolve
      })
      const submitMock = vi.fn(async (): Promise<MutationResponse> => deferred)

      const flushPromise = flushOutbox({ store, submit: submitMock })

      // Wait until the flush is in flight (bounded, no sleeps).
      await vi.waitFor(() => {
        expect(submitMock).toHaveBeenCalledTimes(1)
      })

      // Enqueue a composite behind the in-flight flush WITHOUT awaiting. The
      // enqueue runs inside the serialization lock after the flush finishes and
      // records its alias, so flavourId must be rewritten to f-server before
      // the record is written — even though resolveLocalId was never called.
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')
      const enqueuePromise = enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: {
            localId: 'local-e',
            flavourId: 'local-f',
            name: 'Atomic',
            source: 'OURS',
            clientFoundAt: '2026-12-30T12:00:00Z',
          },
          fullBlob,
          previewBlob,
        },
        store,
      )

      // Resolve the flush with the server ID; ensure cleanup even on failure.
      try {
        resolveSubmit({
          status: 'applied',
          clientMutationId: 'ignored',
          type: 'CREATE_FLAVOUR',
          result: { id: 'f-server' },
        })

        await flushPromise
        const record = await enqueuePromise

        // The stored payload was rewritten atomically at write time.
        expect(record.payload?.flavourId).toBe('f-server')
        expect(record.payload?.localId).toBe('local-e')
        expect(record.fullBlob).toBeDefined()
        expect(record.previewBlob).toBeDefined()

        const items = await listOutboxItems(store)
        expect(items).toHaveLength(1)
        expect(items[0].payload?.flavourId).toBe('f-server')
        expect(items[0].payload?.localId).toBe('local-e')
      } finally {
        // Make sure nothing hangs if an assertion above failed.
        resolveSubmit({
          status: 'applied',
          clientMutationId: 'ignored',
          type: 'CREATE_FLAVOUR',
          result: { id: 'f-server' },
        })
      }

      // Flush again: the submitted composite carries the aliased flavourId.
      const submitMock2 = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        expect(body.type).toBe('CREATE_EDITION_FIND')
        expect(body.payload.flavourId).toBe('f-server')
        expect(body.payload.localId).toBe('local-e')
        expect(body.photo?.fullBase64).toBeTruthy()
        expect(body.photo?.previewBase64).toBeTruthy()
        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'e-server', find: { id: 'find-server' } },
        }
      })

      const summary = await flushOutbox({ store, submit: submitMock2 })
      expect(summary.applied).toBe(1)
      expect(await listOutboxItems(store)).toHaveLength(0)
    })

    it('counts replayed mutations', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        return {
          status: 'replayed',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'brand-1' },
        }
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(0)
      expect(summary.replayed).toBe(1)
      expect(summary.pending).toBe(0)
      expect(summary.failed).toBe(0)
    })

    it('marks CREATE_FIND as failed when blobs are missing', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_FIND', payload: { editionId: 'e1' } }, store)

      const submitMock = vi.fn()

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.failed).toBe(1)
      expect(submitMock).not.toHaveBeenCalled()

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('failed')
      expect(items[0].error).toBe('VALIDATION_ERROR')
    })

    it('flushes a CREATE_EDITION_FIND with photo body and deletes the item', async () => {
      const fullBlob = testBlob('full edition photo')
      const previewBlob = testBlob('preview edition photo')

      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: {
            localId: 'local-e1',
            flavourId: 'f1',
            name: 'Atomic Edition',
            source: 'OURS',
            clientFoundAt: '2026-12-30T12:00:00Z',
            placeText: 'Berlin',
            placeCountry: 'Germany',
          },
          name: 'Atomic Edition',
          scanTime: '2026-12-30T12:00:00Z',
          fullBlob,
          previewBlob,
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        expect(body.type).toBe('CREATE_EDITION_FIND')
        expect(body.photo).toBeDefined()
        expect(body.photo?.fullBase64).toBeTruthy()
        expect(body.photo?.previewBase64).toBeTruthy()

        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'edition-server' },
        }
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(1)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)
    })

    it('marks CREATE_EDITION_FIND as failed when blobs are missing', async () => {
      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: {
            localId: 'local-e2',
            flavourId: 'f1',
            name: 'No Photo Edition',
            source: 'OURS',
          },
        },
        store,
      )

      const submitMock = vi.fn()

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.failed).toBe(1)
      expect(submitMock).not.toHaveBeenCalled()

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('failed')
      expect(items[0].error).toBe('VALIDATION_ERROR')
    })

    it('retries on network error with exponential backoff', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        callCount++
        if (callCount === 1) {
          throw new NetworkError('offline')
        }
        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'find-1' },
        }
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
      expect(items[0].attempts).toBe(1)
      expect(items[0].nextRetryAt).toBeTruthy()
      // Blob retained for retry.
      expect(items[0].fullBlob).toBeDefined()

      // Flush again after nextRetryAt.
      const later = now + 10000
      const summary2 = await flushOutbox({ store, submit: submitMock, now: () => later })

      expect(summary2.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(2)

      const remaining = await listOutboxItems(store)
      expect(remaining).toHaveLength(0)
    })

    it('retries a CREATE_EDITION_FIND with the same clientMutationId after network error', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: { localId: 'local-e1', flavourId: 'f1', name: 'Atomic', source: 'OURS' },
          fullBlob,
          previewBlob,
        },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        callCount++
        if (callCount === 1) {
          throw new NetworkError('offline')
        }
        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'edition-server' },
        }
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
      expect(items[0].attempts).toBe(1)
      // Blob retained for retry.
      expect(items[0].fullBlob).toBeDefined()
      expect(items[0].previewBlob).toBeDefined()

      // Flush again after nextRetryAt; the same clientMutationId is reused so
      // the server idempotency key stays stable across retries.
      const later = now + 10000
      const summary2 = await flushOutbox({ store, submit: submitMock, now: () => later })

      expect(summary2.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(2)
      // Both submits used the same clientMutationId.
      expect(submitMock.mock.calls[0][0].clientMutationId).toBe(
        submitMock.mock.calls[1][0].clientMutationId,
      )

      const remaining = await listOutboxItems(store)
      expect(remaining).toHaveLength(0)
    })

    it('retries on TypeError (fetch failure)', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        callCount++
        if (callCount === 1) {
          throw new TypeError('Failed to fetch')
        }
        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'find-1' },
        }
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
      expect(items[0].attempts).toBe(1)
      expect(items[0].nextRetryAt).toBeTruthy()
      expect(items[0].fullBlob).toBeDefined()

      // Flush again after nextRetryAt.
      const later = now + 10000
      const summary2 = await flushOutbox({ store, submit: submitMock, now: () => later })

      expect(summary2.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(2)
    })

    it('retries on 500, 429, 408 ApiError', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        callCount++
        if (callCount === 1) {
          throw new ApiError(500, 'SERVER_ERROR', 'Internal server error')
        }
        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'find-1' },
        }
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
      expect(items[0].attempts).toBe(1)
      expect(items[0].nextRetryAt).toBeTruthy()
      expect(items[0].fullBlob).toBeDefined()

      // Flush again after nextRetryAt.
      const later = now + 10000
      const summary2 = await flushOutbox({ store, submit: submitMock, now: () => later })

      expect(summary2.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(2)
    })

    it('marks failed on non-retryable error', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      const submitMock = vi.fn(async (): Promise<MutationResponse> => {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Bad request')
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.failed).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('failed')
      expect(items[0].error).toBe('VALIDATION_ERROR')
      // Blob retained on failure.
      expect(items[0].fullBlob).toBeDefined()
    })

    it('marks failed on 404 and 409 ApiError', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      const submitMock404 = vi.fn(async (): Promise<MutationResponse> => {
        throw new ApiError(404, 'NOT_FOUND', 'Not found')
      })

      const summary404 = await flushOutbox({ store, submit: submitMock404 })
      expect(summary404.failed).toBe(1)

      let items = await listOutboxItems(store)
      expect(items[0].status).toBe('failed')
      expect(items[0].error).toBe('NOT_FOUND')
      expect(items[0].fullBlob).toBeDefined()

      // Automatic flush skips failed items without submit.
      const submitMock2 = vi.fn(async (): Promise<MutationResponse> => ({
        status: 'applied',
        clientMutationId: 'x',
        type: 'CREATE_FIND',
        result: { id: 'find-1' },
      }))

      const summarySkip = await flushOutbox({ store, submit: submitMock2 })
      expect(summarySkip.failed).toBe(1)
      expect(submitMock2).not.toHaveBeenCalled()

      // retryOutboxItem resets to pending and force flush succeeds.
      await retryOutboxItem(items[0].clientMutationId, store)

      items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
      expect(items[0].error).toBeNull()
      expect(items[0].attempts).toBe(0)

      const submitMockRetry = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => ({
        status: 'applied',
        clientMutationId: body.clientMutationId,
        type: body.type,
        result: { id: 'find-1' },
      }))

      const summaryRetry = await flushOutbox({ store, submit: submitMockRetry, force: true })
      expect(summaryRetry.applied).toBe(1)
      expect(submitMockRetry).toHaveBeenCalledTimes(1)

      const remaining = await listOutboxItems(store)
      expect(remaining).toHaveLength(0)
    })

    it('skips items with future nextRetryAt unless forced', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      const now = Date.now()
      const submitMock = vi.fn<
        (body: MutationRequest, signal?: AbortSignal) => Promise<MutationResponse>
      >(async () => {
        throw new NetworkError('offline')
      })

      // First flush: sets nextRetryAt.
      await flushOutbox({ store, submit: submitMock, now: () => now })
      expect(submitMock).toHaveBeenCalledTimes(1)

      // Second flush before nextRetryAt: skips.
      const summary = await flushOutbox({ store, submit: submitMock, now: () => now + 100 })
      expect(summary.pending).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(1) // No additional call.

      // Third flush with force: retries.
      submitMock.mockImplementation(async (body: MutationRequest): Promise<MutationResponse> => ({
        status: 'applied',
        clientMutationId: body.clientMutationId,
        type: body.type,
        result: { id: 'find-1' },
      }))

      const summary2 = await flushOutbox({ store, submit: submitMock, force: true })
      expect(summary2.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(2)
    })

    it('leaves items pending on abort', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      const controller = new AbortController()
      const submitMock = vi.fn(async (): Promise<MutationResponse> => {
        controller.abort()
        throw new DOMException('Aborted', 'AbortError')
      })

      const summary = await flushOutbox({ store, submit: submitMock, signal: controller.signal })

      expect(summary.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
    })

    it('does not use setTimeout or setInterval during flush', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        { type: 'CREATE_FIND', payload: { editionId: 'e1' }, fullBlob, previewBlob },
        store,
      )

      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
      const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')

      try {
        const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => ({
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'find-1' },
        }))

        await flushOutbox({ store, submit: submitMock })

        expect(setTimeoutSpy).not.toHaveBeenCalled()
        expect(setIntervalSpy).not.toHaveBeenCalled()
      } finally {
        setTimeoutSpy.mockRestore()
        setIntervalSpy.mockRestore()
      }
    })

    // -------------------------------------------------------------------------
    // Epoch / serialization review fixes (E2-S3)
    // -------------------------------------------------------------------------

    it('leaves item pending on 401 UNAUTHENTICATED without marking failed', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const submitMock = vi.fn(async (): Promise<MutationResponse> => {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Auth')
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      // Not failed; the item stays pending so a later session can retry.
      expect(summary.failed).toBe(0)
      expect(summary.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
    })

    it('clearAll during in-flight flush: applied response does not re-add (IDB)', async () => {
      await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'e1' },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )

      let resolveSubmit!: (value: MutationResponse) => void
      const submitMock = vi.fn(
        () =>
          new Promise<MutationResponse>((resolve) => {
            resolveSubmit = resolve
          }),
      )

      const flushPromise = flushOutbox({ store, submit: submitMock })

      // Wait until the submit is actually in flight (bounded, no sleeps).
      await vi.waitFor(() => {
        expect(submitMock).toHaveBeenCalledTimes(1)
      })

      // Logout/clearAll while the submit is in flight.
      await store.clearAll()

      resolveSubmit({
        status: 'applied',
        clientMutationId: 'ignored',
        type: 'CREATE_FIND',
        result: { id: 'find-1' },
      })

      const summary = await flushPromise

      // Outbox stays empty; the acked item is not re-added and no extra submit.
      expect(await listOutboxItems(store)).toHaveLength(0)
      expect(submitMock).toHaveBeenCalledTimes(1)
      expect(summary.pending).toBe(0)
    })

    it('clearAll during in-flight flush: network error does not re-add (IDB)', async () => {
      await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'e1' },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )

      let rejectSubmit!: (err: unknown) => void
      const submitMock = vi.fn(
        () =>
          new Promise<MutationResponse>((_resolve, reject) => {
            rejectSubmit = reject
          }),
      )

      const flushPromise = flushOutbox({ store, submit: submitMock })

      await vi.waitFor(() => {
        expect(submitMock).toHaveBeenCalledTimes(1)
      })

      await store.clearAll()

      rejectSubmit(new NetworkError('offline'))

      await flushPromise

      // The old-epoch put that would restore the item is ignored by the store.
      expect(await listOutboxItems(store)).toHaveLength(0)
      expect(submitMock).toHaveBeenCalledTimes(1)
    })

    it('clearAll during in-flight enqueue: epoch captured before list read (IDB)', async () => {
      // Gate the listOutboxItems call so clearAll can run while the enqueue is
      // between the read and the write. The enqueue captures the epoch BEFORE
      // reading, so a clearAll that runs after the read still invalidates the
      // write (the epoch has changed by the time putOutboxItem checks it).
      const originalList = store.listOutboxItems.bind(store)
      let resolveGate!: () => void
      const gatePromise = new Promise<void>((resolve) => {
        resolveGate = resolve
      })

      const listSpy = vi.spyOn(store, 'listOutboxItems').mockImplementationOnce(async () => {
        const items = await originalList()
        // Hold the read result so clearAll can run before the write.
        await gatePromise
        return items
      })

      const enqueuePromise = enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      // Wait until listOutboxItems is called (bounded, no sleeps).
      await vi.waitFor(() => {
        expect(listSpy).toHaveBeenCalledTimes(1)
      })

      // clearAll runs while the enqueue is between read and write.
      await store.clearAll()

      // Release the gate; the enqueue resumes with its stale epoch.
      resolveGate()
      await enqueuePromise

      // The old-epoch put is ignored: outbox stays empty.
      expect(await listOutboxItems(store)).toHaveLength(0)

      listSpy.mockRestore()
    })

    it('clearAll during in-flight retry: epoch captured before list read (IDB)', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      // Gate the listOutboxItems call so clearAll can run while the retry is
      // between the read and the write. The retry captures the epoch BEFORE
      // reading, so a clearAll that runs after the read still invalidates the
      // write (the epoch has changed by the time putOutboxItem checks it).
      const originalList = store.listOutboxItems.bind(store)
      let resolveGate!: () => void
      const gatePromise = new Promise<void>((resolve) => {
        resolveGate = resolve
      })

      const listSpy = vi.spyOn(store, 'listOutboxItems').mockImplementationOnce(async () => {
        const items = await originalList()
        // Hold the read result so clearAll can run before the write.
        await gatePromise
        return items
      })

      const retryPromise = retryOutboxItem('mut-1', store)

      // Wait until listOutboxItems is called (bounded, no sleeps).
      await vi.waitFor(() => {
        expect(listSpy).toHaveBeenCalledTimes(1)
      })

      // clearAll runs while the retry is between read and write.
      await store.clearAll()

      // Release the gate; the retry resumes with its stale epoch.
      resolveGate()
      await retryPromise

      // The old-epoch put is ignored: outbox stays empty.
      expect(await listOutboxItems(store)).toHaveLength(0)

      listSpy.mockRestore()
    })

    it('concurrent flushes on the same store submit each item once', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      let resolveSubmit!: (value: MutationResponse) => void
      const submitMock = vi.fn(
        () =>
          new Promise<MutationResponse>((resolve) => {
            resolveSubmit = resolve
          }),
      )

      const first = flushOutbox({ store, submit: submitMock })

      await vi.waitFor(() => {
        expect(submitMock).toHaveBeenCalledTimes(1)
      })

      // Second flush queues behind the first (per-store serialization).
      const second = flushOutbox({ store, submit: submitMock })

      resolveSubmit({
        status: 'applied',
        clientMutationId: 'brand-1',
        type: 'CREATE_BRAND',
        result: { id: 'brand-server' },
      })

      await first
      await second

      // No double submit; the second flush sees an empty outbox.
      expect(submitMock).toHaveBeenCalledTimes(1)
      expect(await listOutboxItems(store)).toHaveLength(0)
    })

    it('concurrent enqueues produce distinct incrementing sequences', async () => {
      const records = await Promise.all([
        enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store),
        enqueueOutboxMutation({ type: 'CREATE_FLAVOUR' }, store),
        enqueueOutboxMutation({ type: 'CREATE_EDITION' }, store),
        enqueueOutboxMutation({ type: 'ATTACH_EAN' }, store),
      ])

      const sequences = records.map((r) => r.sequence ?? -1).sort((a, b) => a - b)
      expect(sequences).toEqual([1, 2, 3, 4])

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(4)
    })

    it('removeOutboxItem deletes the item and its blobs', async () => {
      const record = await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'e1' },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )

      await removeOutboxItem(record.clientMutationId, store)

      expect(await listOutboxItems(store)).toHaveLength(0)
    })

    it('removeOutboxItem resolves for a missing id', async () => {
      await expect(removeOutboxItem('does-not-exist', store)).resolves.toBeUndefined()
      expect(await listOutboxItems(store)).toHaveLength(0)
    })

    it('deleting a failed item unblocks later items on the next flush', async () => {
      const recordA = await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)
      const recordB = await enqueueOutboxMutation({ type: 'CREATE_FLAVOUR' }, store)

      // First flush: A fails with a non-retryable error and blocks B.
      const failMock = vi.fn(async (): Promise<MutationResponse> => {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Bad request')
      })
      const summary1 = await flushOutbox({ store, submit: failMock })
      expect(summary1.failed).toBe(1)

      // Remove the failed item; B is now first in line.
      await removeOutboxItem(recordA.clientMutationId, store)

      const okMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => ({
        status: 'applied',
        clientMutationId: body.clientMutationId,
        type: body.type,
        result: { id: 'flavour-server' },
      }))
      const summary2 = await flushOutbox({ store, submit: okMock })

      expect(summary2.applied).toBe(1)
      expect(okMock).toHaveBeenCalledTimes(1)
      expect(okMock.mock.calls[0][0].clientMutationId).toBe(recordB.clientMutationId)
      expect(await listOutboxItems(store)).toHaveLength(0)
    })

    // -------------------------------------------------------------------------
    // E11-S5: REASSIGN_EAN and ADD_EDITION_PHOTO flush support
    // -------------------------------------------------------------------------

    it('flushes a REASSIGN_EAN with payload code, flavourId, editionId and source', async () => {
      await enqueueOutboxMutation(
        {
          type: 'REASSIGN_EAN',
          payload: {
            code: '1234567890123',
            flavourId: 'f-server',
            editionId: 'e-server',
            source: 'OURS',
          },
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        expect(body.type).toBe('REASSIGN_EAN')
        expect(body.payload.code).toBe('1234567890123')
        expect(body.payload.flavourId).toBe('f-server')
        expect(body.payload.editionId).toBe('e-server')
        expect(body.payload.source).toBe('OURS')

        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: '1234567890123' },
        }
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(1)
      expect(summary.replayed).toBe(0)
      expect(summary.pending).toBe(0)
      expect(summary.failed).toBe(0)
      expect(submitMock).toHaveBeenCalledTimes(1)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)
    })

    it('reconciles REASSIGN_EAN editionId after CREATE_EDITION_FIND and records alias', async () => {
      // Barcode reassigned to a new special edition created offline.
      await enqueueOutboxMutation(
        {
          type: 'CREATE_EDITION_FIND',
          payload: {
            localId: 'local-e',
            flavourId: 'f-server',
            name: 'Atomic Edition',
            source: 'OURS',
            clientFoundAt: '2026-12-30T12:00:00Z',
          },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'REASSIGN_EAN',
          payload: { code: '1234567890123', editionId: 'local-e' },
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        if (body.type === 'CREATE_EDITION_FIND') {
          expect(body.payload.localId).toBe('local-e')
          expect(body.photo?.fullBase64).toBeTruthy()
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'e-server', find: { id: 'find-server' } },
          }
        }
        if (body.type === 'REASSIGN_EAN') {
          // The REASSIGN_EAN payload should have been reconciled to use e-server.
          expect(body.payload.editionId).toBe('e-server')
          expect(body.payload.code).toBe('1234567890123')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: '1234567890123' },
          }
        }
        throw new Error(`Unexpected type: ${body.type}`)
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(2)
      expect(submitMock).toHaveBeenCalledTimes(2)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)

      // Alias recorded for the atomic edition+find.
      expect(await resolveLocalId('local-e', store)).toBe('e-server')
    })

    it('reconciles REASSIGN_EAN flavourId after CREATE_FLAVOUR and records alias', async () => {
      // Barcode reassigned to a new flavour created offline.
      await enqueueOutboxMutation(
        { type: 'CREATE_FLAVOUR', payload: { localId: 'local-f', brandId: 'b-server', name: 'F' } },
        store,
      )
      await enqueueOutboxMutation(
        {
          type: 'REASSIGN_EAN',
          payload: { code: '1234567890123', flavourId: 'local-f' },
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        if (body.type === 'CREATE_FLAVOUR') {
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: 'f-server' },
          }
        }
        if (body.type === 'REASSIGN_EAN') {
          // The REASSIGN_EAN payload should have been reconciled to use f-server.
          expect(body.payload.flavourId).toBe('f-server')
          expect(body.payload.code).toBe('1234567890123')
          return {
            status: 'applied',
            clientMutationId: body.clientMutationId,
            type: body.type,
            result: { id: '1234567890123' },
          }
        }
        throw new Error(`Unexpected type: ${body.type}`)
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(2)
      expect(submitMock).toHaveBeenCalledTimes(2)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)

      // Alias recorded for the flavour.
      expect(await resolveLocalId('local-f', store)).toBe('f-server')
    })

    it('replays a REASSIGN_EAN with the same clientMutationId after lost response', async () => {
      await enqueueOutboxMutation(
        {
          type: 'REASSIGN_EAN',
          payload: { code: '1234567890123', editionId: 'e-server' },
          clientMutationId: 'reassign-cmid-123',
        },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        callCount++
        if (callCount === 1) {
          // Simulate server applied but response lost.
          throw new NetworkError('offline')
        }
        // Second attempt: server replays with the original result.
        return {
          status: 'replayed',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: '1234567890123' },
        }
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].clientMutationId).toBe('reassign-cmid-123')
      expect(items[0].type).toBe('REASSIGN_EAN')
      expect(items[0].status).toBe('pending')
      expect(items[0].attempts).toBe(1)

      // Flush again with force to bypass nextRetryAt.
      const summary2 = await flushOutbox({ store, submit: submitMock, force: true })

      expect(summary2.replayed).toBe(1)
      expect(summary2.applied).toBe(0)
      expect(summary2.pending).toBe(0)
      expect(summary2.failed).toBe(0)

      // Both submits used the same clientMutationId.
      expect(submitMock.mock.calls[0][0].clientMutationId).toBe('reassign-cmid-123')
      expect(submitMock.mock.calls[1][0].clientMutationId).toBe('reassign-cmid-123')

      const remaining = await listOutboxItems(store)
      expect(remaining).toHaveLength(0)
    })

    it('marks REASSIGN_EAN as failed on non-retryable error', async () => {
      await enqueueOutboxMutation(
        {
          type: 'REASSIGN_EAN',
          payload: { code: '1234567890123', editionId: 'e-server' },
        },
        store,
      )

      const submitMock = vi.fn(async (): Promise<MutationResponse> => {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Bad request')
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.failed).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('failed')
      expect(items[0].error).toBe('VALIDATION_ERROR')
    })

    it('flushes an ADD_EDITION_PHOTO with photo body and deletes the item', async () => {
      const fullBlob = testBlob('full edition photo')
      const previewBlob = testBlob('preview edition photo')

      await enqueueOutboxMutation(
        {
          type: 'ADD_EDITION_PHOTO',
          payload: { editionId: 'e-server' },
          name: 'Add photo',
          fullBlob,
          previewBlob,
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        expect(body.type).toBe('ADD_EDITION_PHOTO')
        expect(body.payload.editionId).toBe('e-server')
        expect(body.photo).toBeDefined()
        expect(body.photo?.fullBase64).toBeTruthy()
        expect(body.photo?.previewBase64).toBeTruthy()

        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'photo-server' },
        }
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(1)
      expect(summary.replayed).toBe(0)
      expect(summary.pending).toBe(0)
      expect(summary.failed).toBe(0)
      expect(submitMock).toHaveBeenCalledTimes(1)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)
    })

    it('marks ADD_EDITION_PHOTO as failed when blobs are missing', async () => {
      await enqueueOutboxMutation(
        {
          type: 'ADD_EDITION_PHOTO',
          payload: { editionId: 'e-server' },
        },
        store,
      )

      const submitMock = vi.fn()

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.failed).toBe(1)
      expect(submitMock).not.toHaveBeenCalled()

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('failed')
      expect(items[0].error).toBe('VALIDATION_ERROR')
    })

    it('retries an ADD_EDITION_PHOTO with the same clientMutationId after network error', async () => {
      const fullBlob = testBlob('full')
      const previewBlob = testBlob('preview')

      await enqueueOutboxMutation(
        {
          type: 'ADD_EDITION_PHOTO',
          payload: { editionId: 'e-server' },
          fullBlob,
          previewBlob,
        },
        store,
      )

      let callCount = 0
      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        callCount++
        if (callCount === 1) {
          throw new NetworkError('offline')
        }
        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: 'photo-server' },
        }
      })

      const now = Date.now()
      const summary1 = await flushOutbox({ store, submit: submitMock, now: () => now })

      expect(summary1.pending).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('pending')
      expect(items[0].attempts).toBe(1)
      // Blob retained for retry.
      expect(items[0].fullBlob).toBeDefined()
      expect(items[0].previewBlob).toBeDefined()

      // Flush again after nextRetryAt; the same clientMutationId is reused so
      // the server idempotency key stays stable across retries.
      const later = now + 10000
      const summary2 = await flushOutbox({ store, submit: submitMock, now: () => later })

      expect(summary2.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(2)
      // Both submits used the same clientMutationId.
      expect(submitMock.mock.calls[0][0].clientMutationId).toBe(
        submitMock.mock.calls[1][0].clientMutationId,
      )

      const remaining = await listOutboxItems(store)
      expect(remaining).toHaveLength(0)
    })

    it('marks ADD_EDITION_PHOTO as failed on non-retryable error', async () => {
      await enqueueOutboxMutation(
        {
          type: 'ADD_EDITION_PHOTO',
          payload: { editionId: 'e-server' },
          fullBlob: testBlob('full'),
          previewBlob: testBlob('preview'),
        },
        store,
      )

      const submitMock = vi.fn(async (): Promise<MutationResponse> => {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Bad request')
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.failed).toBe(1)

      const items = await listOutboxItems(store)
      expect(items[0].status).toBe('failed')
      expect(items[0].error).toBe('VALIDATION_ERROR')
      // Blob retained on failure.
      expect(items[0].fullBlob).toBeDefined()
    })

    it('flushes ATTACH_EAN with multiple targets per code', async () => {
      // E11-S5: one barcode can link to several editions or flavours. The outbox
      // submits the payload unchanged (no per-code restriction).
      await enqueueOutboxMutation(
        {
          type: 'ATTACH_EAN',
          payload: {
            code: '1234567890123',
            targets: [
              { flavourId: 'f-server-1', editionId: null },
              { flavourId: 'f-server-2', editionId: 'e-server' },
            ],
          },
        },
        store,
      )

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => {
        expect(body.type).toBe('ATTACH_EAN')
        expect(body.payload.code).toBe('1234567890123')
        expect(body.payload.targets).toEqual([
          { flavourId: 'f-server-1', editionId: null },
          { flavourId: 'f-server-2', editionId: 'e-server' },
        ])

        return {
          status: 'applied',
          clientMutationId: body.clientMutationId,
          type: body.type,
          result: { id: '1234567890123' },
        }
      })

      const summary = await flushOutbox({ store, submit: submitMock })

      expect(summary.applied).toBe(1)
      expect(submitMock).toHaveBeenCalledTimes(1)

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)
    })
  })

  describe('OUTBOX_CHANGED_EVENT', () => {
    it('is dispatched on window after an enqueue while online', async () => {
      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('is dispatched on window even while the browser reports offline', async () => {
      const onLineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
        if (onLineDescriptor) {
          Object.defineProperty(navigator, 'onLine', onLineDescriptor)
        } else {
          delete (navigator as { onLine?: boolean }).onLine
        }
      }
    })

    it('is dispatched after flushOutbox deletes items', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => ({
        status: 'applied',
        clientMutationId: body.clientMutationId,
        type: body.type,
        result: { id: 'brand-1' },
      }))

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await flushOutbox({ store, submit: submitMock })
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('does not dispatch when flushOutbox runs with dispatchEvent false', async () => {
      // E2-S7 finding: SyncManager's in-flight flush passes dispatchEvent:false so
      // the applied/replayed event does not re-trigger itself and cause a second
      // full sync run. The items are still flushed and the summary returned.
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => ({
        status: 'applied',
        clientMutationId: body.clientMutationId,
        type: body.type,
        result: { id: 'brand-1' },
      }))

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        const summary = await flushOutbox({ store, submit: submitMock, dispatchEvent: false })
        expect(summary.applied).toBe(1)
        expect(listener).not.toHaveBeenCalled()
        // The item was still flushed and deleted.
        expect(await listOutboxItems(store)).toHaveLength(0)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('dispatches by default when dispatchEvent is omitted', async () => {
      // Default behavior: the event fires after items were applied/replayed.
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const submitMock = vi.fn(async (body: MutationRequest): Promise<MutationResponse> => ({
        status: 'applied',
        clientMutationId: body.clientMutationId,
        type: body.type,
        result: { id: 'brand-1' },
      }))

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await flushOutbox({ store, submit: submitMock })
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('is dispatched after removeOutboxItem', async () => {
      const record = await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await removeOutboxItem(record.clientMutationId, store)
        // Listener attached after the enqueue, so only the remove dispatches.
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('is dispatched after retryOutboxItem', async () => {
      const record = await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)
      await store.putOutboxItem({
        ...record,
        status: 'failed',
        error: 'VALIDATION_ERROR',
        attempts: 2,
        nextRetryAt: null,
      })

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await retryOutboxItem(record.clientMutationId, store)
        // Listener attached after the enqueue, so only the retry dispatches.
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('is not dispatched when flushOutbox has nothing to apply', async () => {
      const submitMock = vi.fn()

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await flushOutbox({ store, submit: submitMock })
        expect(listener).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })
  })

  describe('enqueueOutboxMutations', () => {
    it('enqueues a batch with consecutive sequences and correct fields', async () => {
      // Seed an existing record so the batch starts at sequence 2.
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const inputs = [
        { type: 'CREATE_FLAVOUR' as const, name: 'F1', scanTime: '2026-12-30T10:00:00Z' },
        { type: 'CREATE_EDITION' as const, name: 'E1', payload: { key: 'value' } },
        { type: 'ATTACH_EAN' as const, name: 'A1', scanTime: '2026-12-30T11:00:00Z' },
        { type: 'WISHLIST_ADD' as const, name: 'W1' },
      ]

      const records = await enqueueOutboxMutations(inputs, store)

      expect(records).toHaveLength(4)
      expect(records[0].sequence).toBe(2)
      expect(records[1].sequence).toBe(3)
      expect(records[2].sequence).toBe(4)
      expect(records[3].sequence).toBe(5)

      expect(records[0].name).toBe('F1')
      expect(records[0].scanTime).toBe('2026-12-30T10:00:00Z')
      expect(records[1].payload).toEqual({ key: 'value' })
      expect(records[2].name).toBe('A1')
      expect(records[3].name).toBe('W1')

      const items = await listOutboxItems(store)
      expect(items).toHaveLength(5)
      expect(items[0].sequence).toBe(1) // The seeded record.
      expect(items[1].clientMutationId).toBe(records[0].clientMutationId)
      expect(items[2].clientMutationId).toBe(records[1].clientMutationId)
      expect(items[3].clientMutationId).toBe(records[2].clientMutationId)
      expect(items[4].clientMutationId).toBe(records[3].clientMutationId)
    })

    it('returns empty array for empty batch without dispatching', async () => {
      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        const records = await enqueueOutboxMutations([], store)
        expect(records).toEqual([])
        expect(listener).not.toHaveBeenCalled()
        expect(await listOutboxItems(store)).toHaveLength(0)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('rolls back on mid-batch put failure', async () => {
      // Spy on putOutboxItem to throw on the second call (simulating quota).
      let putCount = 0
      const originalPut = store.putOutboxItem.bind(store)
      const putSpy = vi
        .spyOn(store, 'putOutboxItem')
        .mockImplementation(async (record, expectedEpoch) => {
          putCount++
          if (putCount === 2) {
            throw new Error('Quota exceeded')
          }
          return originalPut(record, expectedEpoch)
        })

      const inputs = [
        { type: 'CREATE_BRAND' as const, name: 'B1' },
        { type: 'CREATE_FLAVOUR' as const, name: 'F1' },
        { type: 'CREATE_EDITION' as const, name: 'E1' },
      ]

      try {
        await expect(enqueueOutboxMutations(inputs, store)).rejects.toThrow('Quota exceeded')

        // The first record should have been rolled back.
        const items = await listOutboxItems(store)
        expect(items).toHaveLength(0)
      } finally {
        putSpy.mockRestore()
      }
    })

    it('preserves explicit clientMutationId in batch inputs', async () => {
      const records = await enqueueOutboxMutations(
        [
          { type: 'CREATE_BRAND', clientMutationId: 'batch-explicit-1' },
          { type: 'CREATE_FLAVOUR' },
        ],
        store,
      )

      expect(records[0].clientMutationId).toBe('batch-explicit-1')
      expect(records[1].clientMutationId).toBeTruthy()
      expect(records[1].clientMutationId).not.toBe('batch-explicit-1')
    })

    it('rejects an explicit clientMutationId that already exists without overwriting', async () => {
      const existing = await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'e1', note: 'original' },
          fullBlob: testBlob('original-full'),
          previewBlob: testBlob('original-preview'),
          clientMutationId: 'dup-id-1',
        },
        store,
      )

      // Attempt to enqueue another record with the same explicit id.
      await expect(
        enqueueOutboxMutation(
          {
            type: 'CREATE_FIND',
            payload: { editionId: 'e2', note: 'replacement' },
            fullBlob: testBlob('new-full'),
            previewBlob: testBlob('new-preview'),
            clientMutationId: 'dup-id-1',
          },
          store,
        ),
      ).rejects.toThrow('Outbox item already exists')

      // The original record and its blobs are intact.
      const items = await listOutboxItems(store)
      expect(items).toHaveLength(1)
      expect(items[0].clientMutationId).toBe(existing.clientMutationId)
      expect(items[0].payload).toEqual({ editionId: 'e1', note: 'original' })
      expect(items[0].fullBlob).toBeDefined()
      expect(items[0].previewBlob).toBeDefined()

      // Generated ids keep the existing behavior and still write.
      const generated = await enqueueOutboxMutation(
        { type: 'CREATE_BRAND', payload: { localId: 'local-b', name: 'B' } },
        store,
      )
      expect(generated.clientMutationId).toBeTruthy()

      const all = await listOutboxItems(store)
      expect(all).toHaveLength(2)
    })

    it('rejects a batch containing an existing explicit clientMutationId without partial writes', async () => {
      await enqueueOutboxMutation({ type: 'CREATE_BRAND', clientMutationId: 'batch-dup-1' }, store)

      // The batch contains one existing explicit id; nothing may be written.
      await expect(
        enqueueOutboxMutations(
          [
            { type: 'CREATE_FLAVOUR', name: 'F1' },
            { type: 'CREATE_EDITION', clientMutationId: 'batch-dup-1', name: 'E1' },
            { type: 'CREATE_BRAND', name: 'B2' },
          ],
          store,
        ),
      ).rejects.toThrow('Outbox item already exists')

      // Only the original record remains; no batch items were written.
      const items = await listOutboxItems(store)
      expect(items).toHaveLength(1)
      expect(items[0].clientMutationId).toBe('batch-dup-1')
      expect(items[0].type).toBe('CREATE_BRAND')
    })

    it('rejects a batch with two inputs sharing one explicit clientMutationId', async () => {
      // Seed a pre-existing record with blobs so we can prove nothing changed.
      const existing = await enqueueOutboxMutation(
        {
          type: 'CREATE_FIND',
          payload: { editionId: 'e1', note: 'original' },
          fullBlob: testBlob('original-full'),
          previewBlob: testBlob('original-preview'),
          clientMutationId: 'pre-existing-1',
        },
        store,
      )

      // Two inputs in the same batch share one explicit id; the second must not
      // overwrite the first. Nothing from the batch may be written.
      await expect(
        enqueueOutboxMutations(
          [
            {
              type: 'CREATE_BRAND',
              payload: { localId: 'local-b1', name: 'B1' },
              clientMutationId: 'batch-shared-1',
            },
            {
              type: 'CREATE_FLAVOUR',
              payload: { localId: 'local-f1', name: 'F1' },
              clientMutationId: 'batch-shared-1',
            },
          ],
          store,
        ),
      ).rejects.toThrow('Outbox item already exists')

      // Pre-existing contents and blobs are unchanged; no batch items written.
      const items = await listOutboxItems(store)
      expect(items).toHaveLength(1)
      expect(items[0].clientMutationId).toBe(existing.clientMutationId)
      expect(items[0].payload).toEqual({ editionId: 'e1', note: 'original' })
      expect(items[0].fullBlob).toBeDefined()
      expect(items[0].previewBlob).toBeDefined()
    })

    it('rejects a batch whose later input duplicates an earlier fresh item, with zero writes', async () => {
      // First input uses a fresh explicit id; the second input reuses that same
      // id (duplicating an earlier batch item, not just a pre-existing one).
      // The duplicate must be caught before any write.
      await expect(
        enqueueOutboxMutations(
          [
            { type: 'CREATE_BRAND', clientMutationId: 'batch-first-1', name: 'B1' },
            { type: 'CREATE_FLAVOUR', clientMutationId: 'batch-first-1', name: 'F1' },
          ],
          store,
        ),
      ).rejects.toThrow('Outbox item already exists')

      // Zero writes from the batch.
      const items = await listOutboxItems(store)
      expect(items).toHaveLength(0)

      // A fresh generated-id batch still works after the rejection.
      const records = await enqueueOutboxMutations(
        [
          { type: 'CREATE_BRAND', name: 'B2' },
          { type: 'CREATE_FLAVOUR', name: 'F2' },
        ],
        store,
      )
      expect(records).toHaveLength(2)
      expect(await listOutboxItems(store)).toHaveLength(2)
    })

    it('dispatches exactly one outbox-changed event for a batch', async () => {
      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await enqueueOutboxMutations(
          [{ type: 'CREATE_BRAND' }, { type: 'CREATE_FLAVOUR' }, { type: 'CREATE_EDITION' }],
          store,
        )
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('skips the outbox-changed event when dispatchEvent is false', async () => {
      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        const records = await enqueueOutboxMutations(
          [{ type: 'CREATE_BRAND' }, { type: 'CREATE_FLAVOUR' }],
          store,
          { dispatchEvent: false },
        )
        // Records are still written and returned; only the event is skipped.
        expect(records).toHaveLength(2)
        expect(listener).not.toHaveBeenCalled()
        expect(await listOutboxItems(store)).toHaveLength(2)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('queued batch behind in-flight flush is skipped after clearAll', async () => {
      // Hold the per-store serialization lock with a flush whose submit never
      // resolves until we release it. The batch enqueued behind it captures its
      // epoch before queueing; when the flush's clearAll bumps the epoch, the
      // queued batch must throw instead of writing under the post-clear epoch.
      let resolveSubmit!: (value: MutationResponse) => void
      const submitMock = vi.fn(
        () =>
          new Promise<MutationResponse>((resolve) => {
            resolveSubmit = resolve
          }),
      )

      // Seed one item so the flush has work and holds the lock.
      await enqueueOutboxMutation({ type: 'CREATE_BRAND' }, store)

      const flushPromise = flushOutbox({ store, submit: submitMock })

      // Wait until the flush is in flight (submit called), bounded, no sleeps.
      await vi.waitFor(() => {
        expect(submitMock).toHaveBeenCalledTimes(1)
      })

      // Queue a batch behind the in-flight flush; attach the rejection handler
      // immediately so it is not unhandled while we clearAll.
      const batchPromise = enqueueOutboxMutations(
        [{ type: 'CREATE_FLAVOUR' }, { type: 'CREATE_EDITION' }],
        store,
      )
      const batchOutcome = batchPromise.then(
        () => ({ ok: true as const }),
        (err: unknown) => ({ ok: false as const, err }),
      )

      // Logout/clearAll while the flush is in flight.
      await store.clearAll()

      // Release the flush; it breaks on the epoch change and frees the lock.
      resolveSubmit({
        status: 'applied',
        clientMutationId: 'ignored',
        type: 'CREATE_BRAND',
        result: { id: 'brand-1' },
      })

      await flushPromise

      // The queued batch sees the changed epoch and refuses to write.
      const outcome = await batchOutcome
      expect(outcome.ok).toBe(false)
      if (!outcome.ok) {
        expect(outcome.err instanceof Error && outcome.err.message).toBe('Outbox was cleared')
      }

      // Nothing resurrected: outbox stays empty.
      expect(await listOutboxItems(store)).toHaveLength(0)
    })

    it('throws when epoch changes mid-batch after a put', async () => {
      // Spy on putOutboxItem to bump the persisted epoch after the first write,
      // simulating a clearAll that lands between records. The batch must detect
      // the stale epoch and throw without dispatching an event.
      const originalPut = store.putOutboxItem.bind(store)
      let putCount = 0

      const putSpy = vi
        .spyOn(store, 'putOutboxItem')
        .mockImplementation(async (record, expectedEpoch) => {
          await originalPut(record, expectedEpoch)
          putCount++
          if (putCount === 1) {
            // Bump the persisted epoch so subsequent writes see a stale epoch.
            const currentEpoch = store.getDataEpoch()
            localStorage.setItem(`scanister.dataEpoch:${dbName}`, String(currentEpoch + 1))
          }
        })

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)

      try {
        await expect(
          enqueueOutboxMutations([{ type: 'CREATE_BRAND' }, { type: 'CREATE_FLAVOUR' }], store),
        ).rejects.toThrow('Outbox was cleared')

        // No event dispatched.
        expect(listener).not.toHaveBeenCalled()
      } finally {
        putSpy.mockRestore()
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })
  })
})
