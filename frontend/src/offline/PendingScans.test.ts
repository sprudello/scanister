import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  openPendingScansStore,
  savePendingScan,
  listPendingScans,
  getPendingScan,
  updatePendingScanDraft,
  deletePendingScan,
  clearPendingScans,
  resolvePendingScan,
  createPendingScanDraftMutations,
  consumePendingScanDraft,
  PENDING_SCANS_CHANGED_EVENT,
} from './PendingScans'
import type { PendingScan, PendingScansStore } from './PendingScans'
import { openCatalogueStore } from './CatalogueStore'
import type { CatalogueStore } from './CatalogueStore'
import { listOutboxItems, OUTBOX_CHANGED_EVENT } from './Outbox'
import type { EanLookupOutcome } from '../scanner/EanLookup'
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

/** Minimal valid EanLookup for resolution tests. */
function fakeEanLookup(code: string) {
  return {
    code,
    targets: [],
    flavourId: null,
    editionId: null,
    source: 'OURS' as const,
    createdBy: '',
    createdAt: '',
    existing: true,
    flavour: null,
    edition: null,
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PendingScans', () => {
  let store: PendingScansStore
  let dbName: string

  beforeEach(async () => {
    dbName = uniqueDbName('test-pending-scans')
    store = await openPendingScansStore({ name: dbName })
  })

  afterEach(async () => {
    store.close()
    await deleteDatabase(dbName)
  })

  describe('save/get/list/delete/clear round-trip', () => {
    it('saves, gets, lists, deletes and clears records', async () => {
      const ean1 = '4006381333931'
      const ean2 = '5901234123457'

      await savePendingScan({ ean: ean1 }, store)
      await savePendingScan({ ean: ean2 }, store)

      const list = await listPendingScans(store)
      expect(list).toHaveLength(2)

      const got = await getPendingScan(ean1, store)
      expect(got).not.toBeNull()
      expect(got?.ean).toBe(ean1)

      await deletePendingScan(ean1, store)
      const afterDelete = await listPendingScans(store)
      expect(afterDelete).toHaveLength(1)
      expect(afterDelete[0].ean).toBe(ean2)

      await clearPendingScans(store)
      const afterClear = await listPendingScans(store)
      expect(afterClear).toHaveLength(0)
    })

    it('rejects invalid EAN on save', async () => {
      await expect(savePendingScan({ ean: 'invalid' }, store)).rejects.toThrow('Invalid EAN')
      await expect(savePendingScan({ ean: '' }, store)).rejects.toThrow('Invalid EAN')
      await expect(savePendingScan({ ean: '123' }, store)).rejects.toThrow('Invalid EAN')
    })

    it('sanitizes draft fields', async () => {
      const ean = '4006381333931'
      await savePendingScan(
        {
          ean,
          draft: {
            brandName: '  Brand A  ',
            flavourName: '',
            editionName: '   ',
            find: { placeText: 'Berlin', placeCountry: '' },
          },
        },
        store,
      )

      const got = await getPendingScan(ean, store)
      expect(got?.draft?.brandName).toBe('Brand A')
      expect(got?.draft?.flavourName).toBeUndefined()
      expect(got?.draft?.editionName).toBeUndefined()
      expect(got?.draft?.find?.placeText).toBe('Berlin')
      expect(got?.draft?.find?.placeCountry).toBeUndefined()
    })

    it('omits draft when all fields are empty', async () => {
      const ean = '4006381333931'
      await savePendingScan({ ean, draft: { brandName: '', flavourName: '' } }, store)
      const got = await getPendingScan(ean, store)
      expect(got?.draft).toBeUndefined()
    })

    it('truncates oversized draft fields to their bounds', async () => {
      const ean = '4006381333931'
      const longName = 'x'.repeat(500)
      const longPlace = 'y'.repeat(500)
      const longFoundAt = `  ${'2'.repeat(100)}  `

      await savePendingScan(
        {
          ean,
          draft: {
            brandName: longName,
            flavourName: longName,
            editionName: longName,
            find: { placeText: longPlace, placeCountry: longPlace, clientFoundAt: longFoundAt },
          },
        },
        store,
      )

      const got = await getPendingScan(ean, store)
      expect(got?.draft?.brandName).toBe('x'.repeat(120))
      expect(got?.draft?.flavourName).toBe('x'.repeat(120))
      expect(got?.draft?.editionName).toBe('x'.repeat(120))
      expect(got?.draft?.find?.placeText).toBe('y'.repeat(200))
      expect(got?.draft?.find?.placeCountry).toBe('y'.repeat(200))
      // clientFoundAt is trimmed first, then bounded to 64 chars.
      expect(got?.draft?.find?.clientFoundAt).toBe('2'.repeat(64))
    })

    it('omits fields that are empty after trimming even when oversized', async () => {
      const ean = '4006381333931'
      await savePendingScan(
        {
          ean,
          draft: {
            brandName: '   ',
            find: { placeText: '\t\n ', clientFoundAt: '' },
          },
        },
        store,
      )

      const got = await getPendingScan(ean, store)
      expect(got?.draft).toBeUndefined()
    })

    it('uses provided scannedAt or defaults to ISO', async () => {
      const ean1 = '4006381333931'
      const ean2 = '5901234123457'
      const customTime = '2026-01-01T12:00:00Z'

      await savePendingScan({ ean: ean1, scannedAt: customTime }, store)
      await savePendingScan({ ean: ean2 }, store)

      const got1 = await getPendingScan(ean1, store)
      expect(got1?.scannedAt).toBe(customTime)

      const got2 = await getPendingScan(ean2, store)
      expect(got2?.scannedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })
  })

  describe('dedupe same EAN', () => {
    it('keeps one record with first scannedAt and merges drafts', async () => {
      const ean = '4006381333931'
      const firstTime = '2026-01-01T10:00:00Z'

      await savePendingScan({ ean, scannedAt: firstTime, draft: { brandName: 'Brand A' } }, store)
      await savePendingScan(
        { ean, scannedAt: '2026-01-02T10:00:00Z', draft: { flavourName: 'Flavour X' } },
        store,
      )

      const list = await listPendingScans(store)
      expect(list).toHaveLength(1)

      const got = await getPendingScan(ean, store)
      expect(got?.scannedAt).toBe(firstTime)
      expect(got?.draft?.brandName).toBe('Brand A')
      expect(got?.draft?.flavourName).toBe('Flavour X')
    })

    it('preserves existing draft when incoming has none', async () => {
      const ean = '4006381333931'
      await savePendingScan(
        { ean, draft: { brandName: 'Brand A', flavourName: 'Flavour X' } },
        store,
      )
      await savePendingScan({ ean }, store)

      const got = await getPendingScan(ean, store)
      expect(got?.draft?.brandName).toBe('Brand A')
      expect(got?.draft?.flavourName).toBe('Flavour X')
    })
  })

  describe('persistence across close/reopen', () => {
    it('survives reload with draft intact', async () => {
      const ean = '4006381333931'
      await savePendingScan(
        { ean, draft: { brandName: 'Brand A', find: { placeText: 'Berlin' } } },
        store,
      )
      store.close()

      const reopened = await openPendingScansStore({ name: dbName })
      const got = await getPendingScan(ean, reopened)
      expect(got?.ean).toBe(ean)
      expect(got?.draft?.brandName).toBe('Brand A')
      expect(got?.draft?.find?.placeText).toBe('Berlin')
      reopened.close()
    })
  })

  describe('data epoch guard', () => {
    let store2: PendingScansStore

    beforeEach(async () => {
      store2 = await openPendingScansStore({ name: dbName })
    })

    afterEach(async () => {
      store2.close()
    })

    it('clear increments and persists epoch; two instances share it', async () => {
      const epoch1Before = store.getDataEpoch()
      await store.clear()
      const epoch1After = store.getDataEpoch()
      expect(epoch1After).toBeGreaterThan(epoch1Before)

      // The second instance sees the same persisted epoch.
      const epoch2 = store2.getDataEpoch()
      expect(epoch2).toBe(epoch1After)
    })

    it('save initiated before another store clear is skipped or cleared', async () => {
      const ean = '4006381333931'
      // Start a save on store1, then immediately clear via store2. Due to IDB
      // transaction ordering the save may complete before or after the clear;
      // assert the final state is consistent (no resurrection). Attach handlers
      // immediately so a rejection is not unhandled while awaiting the clear.
      const saveResult = store.save({ ean, draft: { brandName: 'Test' } }).then(
        (record) => ({ ok: true as const, record }),
        (err: unknown) => ({ ok: false as const, err }),
      )
      await store2.clear()

      const outcome = await saveResult
      if (!outcome.ok) {
        expect(outcome.err instanceof Error && outcome.err.message).toBe(
          'Pending scans were cleared',
        )
      }

      const list = await listPendingScans(store)
      expect(list).toHaveLength(0)
    })

    it('memory store bumps epoch on clear', async () => {
      const memStore = await openPendingScansStore({ indexedDBFactory: null })
      const before = memStore.getDataEpoch()
      await memStore.clear()
      const after = memStore.getDataEpoch()
      expect(after).toBeGreaterThan(before)
      memStore.close()
    })

    it('save rejects with stale epoch (deterministic spy)', async () => {
      const ean = '4006381333931'
      const originalGetEpoch = store.getDataEpoch.bind(store)
      let callCount = 0

      // Spy: first call returns current epoch, later calls return current+1.
      const spy = vi.spyOn(store, 'getDataEpoch').mockImplementation(() => {
        callCount++
        if (callCount === 1) return originalGetEpoch()
        return originalGetEpoch() + 1
      })

      try {
        await expect(store.save({ ean, draft: { brandName: 'Test' } })).rejects.toThrow(
          'Pending scans were cleared',
        )

        // Record was not stored.
        const list = await listPendingScans(store)
        expect(list).toHaveLength(0)
      } finally {
        spy.mockRestore()
      }
    })

    it('updateDraft returns null and keeps old draft when epoch is stale (deterministic spy)', async () => {
      const ean = '4006381333931'
      const originalGetEpoch = store.getDataEpoch.bind(store)

      // Setup: save a record first with normal spy/no spy.
      await store.save({
        ean,
        draft: { brandName: 'Original Brand', flavourName: 'Original Flavour' },
      })

      let callCount = 0

      // Spy: first call returns current epoch, later calls return current+1.
      const spy = vi.spyOn(store, 'getDataEpoch').mockImplementation(() => {
        callCount++
        if (callCount === 1) return originalGetEpoch()
        return originalGetEpoch() + 1
      })

      try {
        const result = await store.updateDraft(ean, { brandName: 'New Brand' })
        expect(result).toBeNull()

        // Old draft is kept.
        const got = await getPendingScan(ean, store)
        expect(got?.draft?.brandName).toBe('Original Brand')
        expect(got?.draft?.flavourName).toBe('Original Flavour')
      } finally {
        spy.mockRestore()
      }
    })
  })

  describe('concurrent saves merge without losing data', () => {
    it('two concurrent saves with different drafts both survive', async () => {
      const ean = '4006381333931'
      const firstTime = '2026-01-01T10:00:00Z'

      // Two saves in Promise.all; the second sees the first's write because
      // they run in one readwrite transaction per save (serialized by queue).
      await Promise.all([
        store.save({ ean, scannedAt: firstTime, draft: { brandName: 'Brand A' } }),
        store.save({ ean, draft: { flavourName: 'Flavour X' } }),
      ])

      const list = await listPendingScans(store)
      expect(list).toHaveLength(1)

      const got = await getPendingScan(ean, store)
      // First scannedAt survives (the second save merged into the first).
      expect(got?.scannedAt).toBe(firstTime)
      // Both draft fields are present.
      expect(got?.draft?.brandName).toBe('Brand A')
      expect(got?.draft?.flavourName).toBe('Flavour X')
    })
  })

  describe('updatePendingScanDraft', () => {
    it('replaces draft and removes cleared fields', async () => {
      const ean = '4006381333931'
      await savePendingScan(
        { ean, draft: { brandName: 'Brand A', flavourName: 'Flavour X' } },
        store,
      )

      const updated = await updatePendingScanDraft(ean, { brandName: 'New Brand' }, store)
      expect(updated?.draft?.brandName).toBe('New Brand')
      expect(updated?.draft?.flavourName).toBeUndefined()
    })

    it('returns null for missing record', async () => {
      const result = await updatePendingScanDraft('9999999999999', { brandName: 'X' }, store)
      expect(result).toBeNull()
    })

    it('delete of missing EAN is no-op', async () => {
      await deletePendingScan('9999999999999', store)
      const list = await listPendingScans(store)
      expect(list).toHaveLength(0)
    })

    it('invalid EAN get returns null, delete is no-op', async () => {
      const got = await getPendingScan('invalid', store)
      expect(got).toBeNull()
      await deletePendingScan('invalid', store)
    })
  })

  describe('memory-only fallback', () => {
    it('works with memoryOnly === true', async () => {
      const memStore = await openPendingScansStore({ indexedDBFactory: null })
      expect(memStore.memoryOnly).toBe(true)

      const ean = '4006381333931'
      await savePendingScan({ ean, draft: { brandName: 'Test' } }, memStore)
      const got = await getPendingScan(ean, memStore)
      expect(got?.draft?.brandName).toBe('Test')

      memStore.close()
    })

    it('default wrapper API uses the same memory-only store instance', async () => {
      // Stub indexedDB to undefined so openPendingScansStore falls back to memory.
      vi.stubGlobal('indexedDB', undefined)

      const ean = '4006381333931'
      await savePendingScan({ ean, draft: { brandName: 'Brand A' } })

      const list = await listPendingScans()
      expect(list).toHaveLength(1)
      expect(list[0].ean).toBe(ean)

      const got = await getPendingScan(ean)
      expect(got?.draft?.brandName).toBe('Brand A')

      await deletePendingScan(ean)
      const afterDelete = await listPendingScans()
      expect(afterDelete).toHaveLength(0)

      // Save again and clear to ensure the same store instance is used.
      await savePendingScan({ ean, draft: { brandName: 'Brand B' } })
      await clearPendingScans()
      const afterClear = await listPendingScans()
      expect(afterClear).toHaveLength(0)

      vi.unstubAllGlobals()
    })
  })

  describe('list sorting', () => {
    it('sorts by scannedAt desc then ean asc', async () => {
      await savePendingScan({ ean: '1111111111111', scannedAt: '2026-01-01T10:00:00Z' }, store)
      await savePendingScan({ ean: '2222222222222', scannedAt: '2026-01-03T10:00:00Z' }, store)
      await savePendingScan({ ean: '3333333333333', scannedAt: '2026-01-02T10:00:00Z' }, store)

      const list = await listPendingScans(store)
      expect(list[0].ean).toBe('2222222222222')
      expect(list[1].ean).toBe('3333333333333')
      expect(list[2].ean).toBe('1111111111111')

      await savePendingScan({ ean: '4444444444444', scannedAt: '2026-01-03T10:00:00Z' }, store)
      const list2 = await listPendingScans(store)
      expect(list2[0].ean).toBe('2222222222222')
      expect(list2[1].ean).toBe('4444444444444')
    })
  })

  describe('resolvePendingScan', () => {
    it('calls sync before local, returns local on hit', async () => {
      const calls: string[] = []
      const ean = '4006381333931'
      const lookup = fakeEanLookup(ean)

      const result = await resolvePendingScan(ean, {
        sync: async () => {
          calls.push('sync')
        },
        localLookup: async () => {
          calls.push('local')
          return lookup
        },
        resolveOff: async () => {
          calls.push('off')
          return { status: 'not-found' }
        },
      })

      expect(calls).toEqual(['sync', 'local'])
      expect(result.status).toBe('local')
    })

    it('calls off when local returns null and maps outcome', async () => {
      const ean = '4006381333931'
      const product = { code: ean, name: 'Test', brands: [], quantity: null, imageUrl: null }

      const result = await resolvePendingScan(ean, {
        localLookup: async () => null,
        resolveOff: async () => ({ status: 'off', product, cached: true }),
      })

      expect(result.status).toBe('off')
    })

    it('maps rate-limited outcome', async () => {
      const ean = '4006381333931'
      const result = await resolvePendingScan(ean, {
        localLookup: async () => null,
        resolveOff: async (): Promise<EanLookupOutcome> => ({
          status: 'rate-limited',
          retryAfterMs: 5000,
        }),
      })

      expect(result.status).toBe('rate-limited')
    })

    it('maps offline outcome', async () => {
      const ean = '4006381333931'
      const result = await resolvePendingScan(ean, {
        localLookup: async () => null,
        resolveOff: async (): Promise<EanLookupOutcome> => ({ status: 'offline' }),
      })

      expect(result.status).toBe('offline')
    })

    it('maps error outcome', async () => {
      const ean = '4006381333931'
      const result = await resolvePendingScan(ean, {
        localLookup: async () => null,
        resolveOff: async (): Promise<EanLookupOutcome> => ({ status: 'error' }),
      })

      expect(result.status).toBe('error')
    })

    it('sync NetworkError continues to local/off lookups', async () => {
      const calls: string[] = []
      const ean = '4006381333931'

      const result = await resolvePendingScan(ean, {
        sync: async () => {
          calls.push('sync')
          throw new NetworkError()
        },
        localLookup: async () => {
          calls.push('local')
          return null
        },
        resolveOff: async () => {
          calls.push('off')
          return { status: 'not-found' }
        },
      })

      expect(calls).toEqual(['sync', 'local', 'off'])
      expect(result.status).toBe('not-found')
    })

    it('sync generic error continues to local/off lookups', async () => {
      const calls: string[] = []
      const ean = '4006381333931'

      const result = await resolvePendingScan(ean, {
        sync: async () => {
          calls.push('sync')
          throw new Error('generic')
        },
        localLookup: async () => {
          calls.push('local')
          return fakeEanLookup(ean)
        },
        resolveOff: async () => {
          calls.push('off')
          return { status: 'not-found' }
        },
      })

      expect(calls).toEqual(['sync', 'local'])
      expect(result.status).toBe('local')
    })

    it('invalid EAN returns not-found without any call', async () => {
      const calls: string[] = []
      const result = await resolvePendingScan('invalid', {
        sync: async () => {
          calls.push('sync')
        },
        localLookup: async () => {
          calls.push('local')
          return null
        },
        resolveOff: async () => {
          calls.push('off')
          return { status: 'not-found' }
        },
      })

      expect(calls).toEqual([])
      expect(result.status).toBe('not-found')
    })
  })

  describe('createPendingScanDraftMutations', () => {
    let outboxStore: CatalogueStore
    let outboxDbName: string

    beforeEach(async () => {
      outboxDbName = uniqueDbName('outbox-for-pending')
      outboxStore = await openCatalogueStore({ name: outboxDbName })
    })

    afterEach(async () => {
      outboxStore.close()
      await deleteDatabase(outboxDbName)
    })

    it('enqueues 4 mutations in order with correct payloads', async () => {
      const scan: PendingScan = {
        ean: '4006381333931',
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A', flavourName: 'Flavour X' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      const ids = await createPendingScanDraftMutations(scan, outboxStore)
      expect(ids.brandId).toMatch(/^local-/)
      expect(ids.flavourId).toMatch(/^local-/)
      expect(ids.editionId).toMatch(/^local-/)
      expect(ids.clientMutationIds).toHaveLength(4)

      const items = await listOutboxItems(outboxStore)
      expect(items).toHaveLength(4)
      expect(items[0].type).toBe('CREATE_BRAND')
      expect(items[0].payload?.name).toBe('Brand A')
      expect(items[1].type).toBe('CREATE_FLAVOUR')
      expect(items[1].payload?.brandId).toBe(ids.brandId)
      expect(items[2].type).toBe('CREATE_EDITION')
      expect(items[2].payload?.flavourId).toBe(ids.flavourId)
      expect(items[3].type).toBe('ATTACH_EAN')
      expect(items[3].payload?.code).toBe(scan.ean)
      expect(items[3].payload?.editionId).toBe(ids.editionId)
    })

    it('uses fallback edition name when draft has none', async () => {
      const scan: PendingScan = {
        ean: '4006381333931',
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A', flavourName: 'Flavour X' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      await createPendingScanDraftMutations(scan, outboxStore)
      const items = await listOutboxItems(outboxStore)
      expect(items[2].payload?.name).toBe('Brand A Flavour X')
    })

    it('uses provided edition name when draft has one', async () => {
      const scan: PendingScan = {
        ean: '4006381333931',
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A', flavourName: 'Flavour X', editionName: 'Limited Edition' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      await createPendingScanDraftMutations(scan, outboxStore)
      const items = await listOutboxItems(outboxStore)
      expect(items[2].payload?.name).toBe('Limited Edition')
    })

    it('throws on missing draft', async () => {
      const scan: PendingScan = {
        ean: '4006381333931',
        scannedAt: '2026-01-01T10:00:00Z',
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      await expect(createPendingScanDraftMutations(scan, outboxStore)).rejects.toThrow(
        'Draft requires brand and flavour',
      )
    })

    it('throws on missing brand or flavour', async () => {
      const scan1: PendingScan = {
        ean: '4006381333931',
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { flavourName: 'Flavour X' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      await expect(createPendingScanDraftMutations(scan1, outboxStore)).rejects.toThrow(
        'Draft requires brand and flavour',
      )

      const scan2: PendingScan = {
        ean: '4006381333931',
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      await expect(createPendingScanDraftMutations(scan2, outboxStore)).rejects.toThrow(
        'Draft requires brand and flavour',
      )
    })

    it('throws on invalid EAN', async () => {
      const scan: PendingScan = {
        ean: 'invalid',
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A', flavourName: 'Flavour X' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      await expect(createPendingScanDraftMutations(scan, outboxStore)).rejects.toThrow(
        'Invalid EAN',
      )
    })
  })

  describe('consumePendingScanDraft', () => {
    let pendingStore: PendingScansStore
    let pendingDbName: string
    let outboxStore: CatalogueStore
    let outboxDbName: string

    beforeEach(async () => {
      pendingDbName = uniqueDbName('pending-for-consume')
      pendingStore = await openPendingScansStore({ name: pendingDbName })
      outboxDbName = uniqueDbName('outbox-for-consume')
      outboxStore = await openCatalogueStore({ name: outboxDbName })
    })

    afterEach(async () => {
      pendingStore.close()
      await deleteDatabase(pendingDbName)
      outboxStore.close()
      await deleteDatabase(outboxDbName)
    })

    it('enqueues mutations and deletes the pending scan on success', async () => {
      const ean = '4006381333931'
      const scan: PendingScan = {
        ean,
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A', flavourName: 'Flavour X' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      // Save the scan first so it exists in the pending store.
      await savePendingScan({ ean, draft: scan.draft }, pendingStore)

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        const ids = await consumePendingScanDraft(scan, outboxStore, pendingStore)
        expect(ids.brandId).toMatch(/^local-/)
        expect(ids.flavourId).toMatch(/^local-/)
        expect(ids.editionId).toMatch(/^local-/)
        expect(ids.clientMutationIds).toHaveLength(4)

        // Outbox has the 4 mutations.
        const items = await listOutboxItems(outboxStore)
        expect(items).toHaveLength(4)

        // Pending scan is deleted.
        const list = await listPendingScans(pendingStore)
        expect(list).toHaveLength(0)

        // Exactly one outbox-changed event, dispatched after the delete.
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('throws when the pending scan no longer exists', async () => {
      const ean = '4006381333931'
      const scan: PendingScan = {
        ean,
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A', flavourName: 'Flavour X' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      // Do NOT save the record — it does not exist in pendingStore.

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await expect(consumePendingScanDraft(scan, outboxStore, pendingStore)).rejects.toThrow(
          'Pending scan not found',
        )

        // Outbox is unchanged (nothing was enqueued).
        const items = await listOutboxItems(outboxStore)
        expect(items).toHaveLength(0)

        // No event dispatched.
        expect(listener).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })

    it('rolls back outbox mutations when delete fails', async () => {
      const ean = '4006381333931'
      const scan: PendingScan = {
        ean,
        scannedAt: '2026-01-01T10:00:00Z',
        draft: { brandName: 'Brand A', flavourName: 'Flavour X' },
        createdAt: '2026-01-01T09:00:00Z',
        updatedAt: '2026-01-01T09:00:00Z',
      }

      // Create a wrapper store that throws on delete. The pending record must
      // exist so the new existence guard passes before the delete is attempted.
      const failingStore: PendingScansStore = {
        memoryOnly: false,
        getDataEpoch: () => 0,
        list: async () => [],
        get: async (code) => (code === scan.ean ? scan : null),
        save: async (input) => ({ ...scan, ...input }),
        updateDraft: async () => null,
        delete: async () => {
          throw new Error('Delete failed')
        },
        clear: async () => {},
        close: () => {},
      }

      const listener = vi.fn()
      window.addEventListener(OUTBOX_CHANGED_EVENT, listener)
      try {
        await expect(consumePendingScanDraft(scan, outboxStore, failingStore)).rejects.toThrow(
          'Delete failed',
        )

        // Outbox is empty (mutations were rolled back).
        const items = await listOutboxItems(outboxStore)
        expect(items).toHaveLength(0)

        // No flush trigger on the failure path.
        expect(listener).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener(OUTBOX_CHANGED_EVENT, listener)
      }
    })
  })

  describe('PENDING_SCANS_CHANGED_EVENT', () => {
    it('is dispatched after savePendingScan', async () => {
      const ean = '4006381333931'

      const listener = vi.fn()
      window.addEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      try {
        await savePendingScan({ ean }, store)
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      }
    })

    it('is dispatched after updatePendingScanDraft when record exists', async () => {
      const ean = '4006381333931'
      await savePendingScan({ ean, draft: { brandName: 'Brand A' } }, store)

      const listener = vi.fn()
      window.addEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      try {
        await updatePendingScanDraft(ean, { brandName: 'New Brand' }, store)
        // Listener attached after the save, so only the update dispatches.
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      }
    })

    it('is not dispatched after updatePendingScanDraft when record is missing', async () => {
      const listener = vi.fn()
      window.addEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      try {
        await updatePendingScanDraft('9999999999999', { brandName: 'X' }, store)
        expect(listener).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      }
    })

    it('is dispatched after deletePendingScan', async () => {
      const ean = '4006381333931'
      await savePendingScan({ ean }, store)

      const listener = vi.fn()
      window.addEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      try {
        await deletePendingScan(ean, store)
        // Listener attached after the save, so only the delete dispatches.
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      }
    })

    it('is dispatched after clearPendingScans', async () => {
      const ean = '4006381333931'
      await savePendingScan({ ean }, store)

      const listener = vi.fn()
      window.addEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      try {
        await clearPendingScans(store)
        // Listener attached after the save, so only the clear dispatches.
        expect(listener).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      }
    })

    it('is not dispatched when save throws due to stale epoch', async () => {
      const ean = '4006381333931'
      const originalGetEpoch = store.getDataEpoch.bind(store)
      let callCount = 0

      // Spy: first call returns current epoch, later calls return current+1.
      const spy = vi.spyOn(store, 'getDataEpoch').mockImplementation(() => {
        callCount++
        if (callCount === 1) return originalGetEpoch()
        return originalGetEpoch() + 1
      })

      const listener = vi.fn()
      window.addEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      try {
        await expect(savePendingScan({ ean }, store)).rejects.toThrow('Pending scans were cleared')
        expect(listener).not.toHaveBeenCalled()
      } finally {
        spy.mockRestore()
        window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      }
    })

    it('is not dispatched when clear fails', async () => {
      const failingStore: PendingScansStore = {
        memoryOnly: false,
        getDataEpoch: () => 0,
        list: async () => [],
        get: async () => null,
        save: async (input) => ({ ...input, scannedAt: '', createdAt: '', updatedAt: '' }),
        updateDraft: async () => null,
        delete: async () => {},
        clear: async () => {
          throw new Error('Clear failed')
        },
        close: () => {},
      }

      const listener = vi.fn()
      window.addEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      try {
        await expect(clearPendingScans(failingStore)).rejects.toThrow('Clear failed')
        expect(listener).not.toHaveBeenCalled()
      } finally {
        window.removeEventListener(PENDING_SCANS_CHANGED_EVENT, listener)
      }
    })
  })
})
