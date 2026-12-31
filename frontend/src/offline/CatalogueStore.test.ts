import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { openCatalogueStore, CatalogueStore } from './CatalogueStore'
import type { SyncCatalogResponse, OutboxRecord } from './schema'

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/** Unique database name per test to avoid cross-test flakiness. */
let dbCounter = 0
function uniqueDbName(prefix: string): string {
  dbCounter += 1
  return `${prefix}-${Date.now()}-${dbCounter}`
}

/** Await `indexedDB.deleteDatabase` via its promise-style request. */
async function deleteDatabase(name: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'))
    request.onblocked = () => reject(new Error('deleteDatabase blocked'))
  })
}

/** Minimal valid sync response; override fields as needed. */
function baseResponse(overrides: Partial<SyncCatalogResponse> = {}): SyncCatalogResponse {
  return {
    cursor: 1,
    serverTime: '2026-12-30T12:00:00Z',
    fullReset: true,
    hasMore: false,
    currentUser: { id: 'u1', role: 'MEMBER' },
    users: [],
    brands: [],
    flavours: [],
    editions: [],
    eans: [],
    myFinds: [],
    wishlist: [],
    ...overrides,
  }
}

/** A complete brand row. */
function brand(id: string, name: string): SyncCatalogResponse['brands'][number] {
  return {
    id,
    name,
    normalizedName: name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deleted: false,
    deletedAt: null,
  }
}

/** A complete flavour row. */
function flavour(
  id: string,
  brandId: string,
  name: string,
): SyncCatalogResponse['flavours'][number] {
  return {
    id,
    brandId,
    name,
    normalizedName: name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deleted: false,
    deletedAt: null,
  }
}

/** A complete edition row. */
function edition(
  id: string,
  flavourId: string,
  name: string,
  overrides: Partial<SyncCatalogResponse['editions'][number]> = {},
): SyncCatalogResponse['editions'][number] {
  return {
    id,
    flavourId,
    name,
    normalizedName: name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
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
    ...overrides,
  }
}

/** A complete find row. */
function find(
  editionId: string,
  overrides: Partial<SyncCatalogResponse['myFinds'][number]> = {},
): SyncCatalogResponse['myFinds'][number] {
  return {
    id: `find-${editionId}`,
    editionId,
    photoId: null,
    clientFoundAt: '2026-01-01T00:00:00Z',
    effectiveFoundAt: '2026-01-01T00:00:00Z',
    receivedAt: '2026-01-01T00:00:00Z',
    placeText: null,
    placeCountry: null,
    discoveryBonus: 0,
    isDiscoverer: false,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('CatalogueStore', () => {
  let store: CatalogueStore
  let dbName: string

  beforeEach(async () => {
    dbName = uniqueDbName('test-catalogue')
    // Clear any epoch persisted by earlier tests for this database name so
    // each test starts from a fresh epoch of 0.
    localStorage.removeItem(`scanister.dataEpoch:${dbName}`)
    store = await openCatalogueStore({ name: dbName })
  })

  afterEach(async () => {
    store.close()
    await deleteDatabase(dbName)
    localStorage.removeItem(`scanister.dataEpoch:${dbName}`)
  })

  it('creates all 9 object stores', async () => {
    const testDbName = uniqueDbName('test-stores')
    const testStore = await openCatalogueStore({ name: testDbName })
    const db = (testStore as unknown as { db: IDBDatabase }).db
    expect(db.objectStoreNames.contains('brands')).toBe(true)
    expect(db.objectStoreNames.contains('flavours')).toBe(true)
    expect(db.objectStoreNames.contains('editions')).toBe(true)
    expect(db.objectStoreNames.contains('eans')).toBe(true)
    expect(db.objectStoreNames.contains('users')).toBe(true)
    expect(db.objectStoreNames.contains('collection')).toBe(true)
    expect(db.objectStoreNames.contains('wishlist')).toBe(true)
    expect(db.objectStoreNames.contains('meta')).toBe(true)
    expect(db.objectStoreNames.contains('outbox')).toBe(true)
    testStore.close()
    await deleteDatabase(testDbName)
  })

  it('applies a full snapshot and stores all entities', async () => {
    const response = baseResponse({
      cursor: 42,
      serverTime: '2026-12-30T12:00:00Z',
      currentUser: { id: 'u1', role: 'ADMIN' },
      users: [{ id: 'u1', displayName: 'Alice', role: 'ADMIN', active: true, formerMember: false }],
      brands: [brand('b1', 'Red Bull')],
      flavours: [flavour('f1', 'b1', 'Original')],
      editions: [
        edition('e1', 'f1', 'Classic', {
          eans: ['4006381333931'],
          ownerCount: 1,
          discovererId: 'u1',
          discovererName: 'Alice',
          titlePhotoId: 'p1',
          places: [
            {
              userId: 'u1',
              displayName: 'Alice',
              placeText: 'Berlin',
              placeCountry: 'Germany',
              foundAt: '2026-01-01T00:00:00Z',
            },
          ],
        }),
      ],
      eans: [
        {
          code: '4006381333931',
          flavourId: null,
          editionId: 'e1',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      myFinds: [find('e1', { photoId: 'p1', discoveryBonus: 10, isDiscoverer: true })],
    })

    const meta = await store.applySyncResponse(response)
    expect(meta.cursor).toBe(42)
    expect(meta.serverTime).toBe('2026-12-30T12:00:00Z')
    expect(meta.userId).toBe('u1')

    const brands = await store.listBrands()
    expect(brands).toHaveLength(1)
    expect(brands[0].name).toBe('Red Bull')

    const flavours = await store.listFlavours()
    expect(flavours).toHaveLength(1)
    expect(flavours[0].name).toBe('Original')

    const editions = await store.listEditions()
    expect(editions).toHaveLength(1)
    expect(editions[0].brandName).toBe('Red Bull')
    expect(editions[0].flavourName).toBe('Original')
    expect(editions[0].searchText).toContain('berlin')

    const collection = await store.listCollection()
    expect(collection).toHaveLength(1)
    expect(collection[0].editionId).toBe('e1')

    const eanLookup = await store.lookupEan('4006381333931')
    expect(eanLookup).not.toBeNull()
    expect(eanLookup?.editionId).toBe('e1')
    expect(eanLookup?.edition?.name).toBe('Classic')
  })

  it('applies a delta and upserts only changed entities', async () => {
    await store.applySyncResponse(baseResponse({ cursor: 10, brands: [brand('b1', 'Brand A')] }))

    const delta = baseResponse({
      cursor: 15,
      serverTime: '2026-12-30T11:00:00Z',
      fullReset: false,
      brands: [brand('b2', 'Brand B')],
    })
    const meta = await store.applySyncResponse(delta)
    expect(meta.cursor).toBe(15)

    const brands = await store.listBrands()
    expect(brands).toHaveLength(2)
    expect(brands.map((b) => b.id)).toContain('b1')
    expect(brands.map((b) => b.id)).toContain('b2')
  })

  it('is idempotent when applying the same delta twice', async () => {
    const response = baseResponse({
      cursor: 20,
      fullReset: false,
      brands: [brand('b1', 'Test')],
      flavours: [flavour('f1', 'b1', 'Test Flavour')],
      editions: [edition('e1', 'f1', 'Test Edition')],
      myFinds: [find('e1')],
    })

    await store.applySyncResponse(response)
    const meta1 = await store.getMeta()
    const brands1 = await store.listBrands()
    const editions1 = await store.listEditions()
    const collection1 = await store.listCollection()

    await store.applySyncResponse(response)
    const meta2 = await store.getMeta()
    const brands2 = await store.listBrands()
    const editions2 = await store.listEditions()
    const collection2 = await store.listCollection()

    expect(meta1.cursor).toBe(meta2.cursor)
    expect(meta1.serverTime).toBe(meta2.serverTime)
    // Counts and contents must be identical after reapply.
    expect(brands2).toHaveLength(brands1.length)
    expect(brands2.map((b) => b.id)).toEqual(brands1.map((b) => b.id))
    expect(editions2).toHaveLength(editions1.length)
    expect(editions2.map((e) => e.id)).toEqual(editions1.map((e) => e.id))
    expect(collection2).toHaveLength(collection1.length)
    expect(collection2.map((f) => f.editionId)).toEqual(collection1.map((f) => f.editionId))
  })

  it('fullReset clears previously stored records not in the new snapshot', async () => {
    await store.applySyncResponse(
      baseResponse({ cursor: 5, brands: [brand('b-old', 'Old Brand')] }),
    )

    let brands = await store.listBrands()
    expect(brands).toHaveLength(1)

    await store.applySyncResponse(baseResponse({ cursor: 10, brands: [] }))

    brands = await store.listBrands()
    expect(brands).toHaveLength(0)
  })

  it('throws on invalid response and leaves previous data unchanged', async () => {
    const valid = baseResponse({ cursor: 1 })
    await store.applySyncResponse(valid)

    const invalid = { ...valid, cursor: -1 } as SyncCatalogResponse
    await expect(store.applySyncResponse(invalid)).rejects.toThrow('Invalid sync response')

    // Cursor should still be 1.
    const meta = await store.getMeta()
    expect(meta.cursor).toBe(1)
  })

  it('rejects an edition without a places array and leaves data unchanged', async () => {
    await store.applySyncResponse(baseResponse({ cursor: 1, brands: [brand('b1', 'Keep Me')] }))

    const invalid = {
      ...baseResponse({ cursor: 2 }),
      editions: [{ ...edition('e1', 'f1', 'Bad'), places: undefined }],
    } as unknown as SyncCatalogResponse
    await expect(store.applySyncResponse(invalid)).rejects.toThrow('Invalid sync response')

    const meta = await store.getMeta()
    expect(meta.cursor).toBe(1)
    const brands = await store.listBrands()
    expect(brands).toHaveLength(1)
    expect(brands[0].name).toBe('Keep Me')
  })

  it('rejects a wishlist item without a string editionId', async () => {
    const invalid = baseResponse({ cursor: 1, wishlist: [{ notEditionId: true }] })
    await expect(store.applySyncResponse(invalid)).rejects.toThrow('Invalid sync response')
  })

  it('excludes deleted and merged editions from listEditions', async () => {
    const response = baseResponse({
      cursor: 30,
      editions: [
        edition('e-active', 'f1', 'Active'),
        edition('e-deleted', 'f1', 'Deleted', { deleted: true, deletedAt: '2026-01-02T00:00:00Z' }),
        edition('e-merged', 'f1', 'Merged', { mergedIntoId: 'e-active', canonicalId: 'e-active' }),
      ],
    })
    await store.applySyncResponse(response)

    const editions = await store.listEditions()
    expect(editions).toHaveLength(1)
    expect(editions[0].id).toBe('e-active')

    // getEdition still returns tombstones.
    const deleted = await store.getEdition('e-deleted')
    expect(deleted).not.toBeNull()
    expect(deleted?.deleted).toBe(true)
  })

  it('resolves canonical edition id through merge chain', async () => {
    const response = baseResponse({
      cursor: 40,
      editions: [
        edition('a', 'f1', 'A', { mergedIntoId: 'b', canonicalId: 'c' }),
        edition('b', 'f1', 'B', { mergedIntoId: 'c', canonicalId: 'c' }),
        edition('c', 'f1', 'C'),
      ],
    })
    await store.applySyncResponse(response)

    const canonical = await store.resolveCanonicalEditionId('a')
    expect(canonical).toBe('c')
  })

  it('returns original id on merge cycle', async () => {
    const response = baseResponse({
      cursor: 41,
      editions: [
        edition('x', 'f1', 'X', { mergedIntoId: 'y' }),
        edition('y', 'f1', 'Y', { mergedIntoId: 'x' }),
      ],
    })
    await store.applySyncResponse(response)

    const canonical = await store.resolveCanonicalEditionId('x')
    expect(canonical).toBe('x')
  })

  it('searches editions by place text', async () => {
    const response = baseResponse({
      cursor: 50,
      brands: [brand('b1', 'Test Brand')],
      flavours: [flavour('f1', 'b1', 'Test Flavour')],
      editions: [
        edition('e1', 'f1', 'Berlin Edition', {
          ownerCount: 1,
          discovererId: 'u1',
          discovererName: 'Alice',
          places: [
            {
              userId: 'u1',
              displayName: 'Alice',
              placeText: 'Berlin',
              placeCountry: 'Germany',
              foundAt: '2026-01-01T00:00:00Z',
            },
          ],
        }),
      ],
    })
    await store.applySyncResponse(response)

    const results = await store.searchEditions('berlin')
    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('e1')

    const noResults = await store.searchEditions('paris')
    expect(noResults).toHaveLength(0)

    const blank = await store.searchEditions('   ')
    expect(blank).toHaveLength(0)
  })

  it('overlays pending outbox items', async () => {
    const record: OutboxRecord = {
      clientMutationId: 'mut-1',
      type: 'CREATE_BRAND',
      payload: { name: 'Pending Brand' },
      status: 'pending',
      createdAt: '2026-12-30T16:00:00Z',
    }
    await store.putOutboxItem(record)

    const brands = await store.listBrands()
    expect(brands).toHaveLength(1)
    expect(brands[0].name).toBe('Pending Brand')
    expect(brands[0].pending).toBe(true)

    // Delete the outbox item.
    await store.deleteOutboxItem('mut-1')
    const brandsAfterDelete = await store.listBrands()
    expect(brandsAfterDelete).toHaveLength(0)
  })

  it('falls back to memory-only mode when indexedDBFactory is null', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    expect(memStore.memoryOnly).toBe(true)

    const response = baseResponse({ cursor: 100, brands: [brand('b1', 'Memory Brand')] })

    const meta = await memStore.applySyncResponse(response)
    expect(meta.cursor).toBe(100)

    const brands = await memStore.listBrands()
    expect(brands).toHaveLength(1)
    expect(brands[0].name).toBe('Memory Brand')

    memStore.close()
  })

  it('memory-only mode handles invalid response rollback', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })

    const valid = baseResponse({ cursor: 200 })
    await memStore.applySyncResponse(valid)

    const invalid = { ...valid, cursor: -5 } as SyncCatalogResponse
    await expect(memStore.applySyncResponse(invalid)).rejects.toThrow('Invalid sync response')

    // Cursor should still be 200.
    const meta = await memStore.getMeta()
    expect(meta.cursor).toBe(200)

    memStore.close()
  })

  it('searchText includes normalized place text and country', async () => {
    const response = baseResponse({
      cursor: 60,
      editions: [
        edition('e1', 'f1', 'Crème Brûlée', {
          normalizedName: 'creme brulee',
          ownerCount: 1,
          discovererId: 'u1',
          discovererName: 'Alice',
          places: [
            {
              userId: 'u1',
              displayName: 'Alice',
              placeText: 'Zürich',
              placeCountry: 'Suisse',
              foundAt: '2026-01-01T00:00:00Z',
            },
          ],
        }),
      ],
    })
    await store.applySyncResponse(response)

    // Search should find by normalized text (diacritics stripped).
    const results = await store.searchEditions('creme')
    expect(results).toHaveLength(1)

    const zurich = await store.searchEditions('zurich')
    expect(zurich).toHaveLength(1)

    const suisse = await store.searchEditions('suisse')
    expect(suisse).toHaveLength(1)
  })

  // -------------------------------------------------------------------------
  // Wishlist (fix 1)
  // -------------------------------------------------------------------------

  it('applies and reads back a non-empty wishlist (IDB)', async () => {
    const response = baseResponse({
      cursor: 70,
      editions: [edition('e1', 'f1', 'Wanted One'), edition('e2', 'f1', 'Wanted Two')],
      wishlist: [{ editionId: 'e1' }, { editionId: 'e2' }],
    })
    await store.applySyncResponse(response)

    const wishlist = await store.listWishlist()
    expect(wishlist).toHaveLength(2)
    expect(wishlist.map((item) => item.editionId).sort()).toEqual(['e1', 'e2'])
  })

  it('applies and reads back a non-empty wishlist (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    const response = baseResponse({
      cursor: 71,
      editions: [edition('e1', 'f1', 'Wanted One'), edition('e2', 'f1', 'Wanted Two')],
      wishlist: [{ editionId: 'e1' }, { editionId: 'e2' }],
    })
    await memStore.applySyncResponse(response)

    const wishlist = await memStore.listWishlist()
    expect(wishlist).toHaveLength(2)
    expect(wishlist.map((item) => item.editionId).sort()).toEqual(['e1', 'e2'])

    memStore.close()
  })

  it('replaces the wishlist on every sync (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({ cursor: 72, wishlist: [{ editionId: 'e1' }, { editionId: 'e2' }] }),
    )
    await memStore.applySyncResponse(
      baseResponse({ cursor: 73, fullReset: false, wishlist: [{ editionId: 'e3' }] }),
    )

    const wishlist = await memStore.listWishlist()
    expect(wishlist).toHaveLength(1)
    expect(wishlist[0].editionId).toBe('e3')

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // getEdition transaction fix (fix 2)
  // -------------------------------------------------------------------------

  it('getEdition resolves a pending CREATE_EDITION overlay by id', async () => {
    const record: OutboxRecord = {
      clientMutationId: 'mut-ed-1',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e1', flavourId: 'f-missing', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-12-30T17:00:00Z',
    }
    await store.putOutboxItem(record)

    const result = await store.getEdition('local-e1')
    expect(result).not.toBeNull()
    expect(result?.id).toBe('local-e1')
    expect(result?.name).toBe('Offline Edition')
    expect(result?.pending).toBe(true)
  })

  it('getEdition resolves null for unknown id with one pending edition (no hang)', async () => {
    const record: OutboxRecord = {
      clientMutationId: 'mut-ed-2',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e2', flavourId: 'f-x', name: 'Another' },
      status: 'pending',
      createdAt: '2026-12-30T17:05:00Z',
    }
    await store.putOutboxItem(record)

    const result = await store.getEdition('does-not-exist')
    expect(result).toBeNull()
  })

  it('getEdition resolves null for unknown id with multiple pending editions (no hang)', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-ed-3',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e3', flavourId: 'f-a', name: 'First' },
      status: 'pending',
      createdAt: '2026-12-30T17:10:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-ed-4',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e4', flavourId: 'f-b', name: 'Second' },
      status: 'failed',
      createdAt: '2026-12-30T17:11:00Z',
    })

    const result = await store.getEdition('nope')
    expect(result).toBeNull()
  })

  // -------------------------------------------------------------------------
  // User switch / clearAll (fix 3)
  // -------------------------------------------------------------------------

  it('same-user fullReset preserves the outbox', async () => {
    await store.applySyncResponse(baseResponse({ cursor: 80, brands: [brand('b1', 'Old')] }))
    await store.putOutboxItem({
      clientMutationId: 'mut-keep',
      type: 'CREATE_BRAND',
      payload: { name: 'Pending Keeps' },
      status: 'pending',
      createdAt: '2026-12-30T18:00:00Z',
    })

    // Same user, full reset without the old brand.
    await store.applySyncResponse(baseResponse({ cursor: 81, brands: [] }))

    const items = await store.listOutboxItems()
    expect(items).toHaveLength(1)
    expect(items[0].clientMutationId).toBe('mut-keep')
  })

  it('user switch clears prior catalogue, personal state and outbox', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 90,
        brands: [brand('b-old', 'Old Brand')],
        myFinds: [find('e-old')],
        wishlist: [{ editionId: 'e-old' }],
      }),
    )
    await store.putOutboxItem({
      clientMutationId: 'mut-old-user',
      type: 'CREATE_BRAND',
      payload: { name: 'Old User Pending' },
      status: 'pending',
      createdAt: '2026-12-30T18:30:00Z',
    })

    // Different user, delta (fullReset false): must behave like full reset.
    await store.applySyncResponse(
      baseResponse({
        cursor: 91,
        fullReset: false,
        currentUser: { id: 'u2', role: 'MEMBER' },
        brands: [brand('b-new', 'New Brand')],
        myFinds: [find('e-new')],
      }),
    )

    const brands = await store.listBrands()
    expect(brands.map((b) => b.id)).toEqual(['b-new'])

    const collection = await store.listCollection()
    expect(collection).toHaveLength(1)
    expect(collection[0].editionId).toBe('e-new')

    const wishlist = await store.listWishlist()
    expect(wishlist).toHaveLength(0)

    const items = await store.listOutboxItems()
    expect(items).toHaveLength(0)

    const meta = await store.getMeta()
    expect(meta.userId).toBe('u2')
  })

  it('user switch clears prior state in memory mode too', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({ cursor: 92, brands: [brand('b-old', 'Old Brand')], myFinds: [find('e-old')] }),
    )
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-old',
      type: 'CREATE_BRAND',
      payload: { name: 'Mem Old Pending' },
      status: 'pending',
      createdAt: '2026-12-30T18:40:00Z',
    })

    await memStore.applySyncResponse(
      baseResponse({
        cursor: 93,
        fullReset: false,
        currentUser: { id: 'u2', role: 'MEMBER' },
        brands: [brand('b-new', 'New Brand')],
      }),
    )

    const brands = await memStore.listBrands()
    expect(brands.map((b) => b.id)).toEqual(['b-new'])
    const collection = await memStore.listCollection()
    expect(collection).toHaveLength(0)
    const items = await memStore.listOutboxItems()
    expect(items).toHaveLength(0)

    memStore.close()
  })

  it('clearAll empties every store including meta and outbox', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 95,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition')],
        myFinds: [find('e1')],
        wishlist: [{ editionId: 'e1' }],
      }),
    )
    await store.putOutboxItem({
      clientMutationId: 'mut-clear',
      type: 'CREATE_BRAND',
      payload: { name: 'Pending' },
      status: 'pending',
      createdAt: '2026-12-30T19:00:00Z',
    })

    await store.clearAll()

    expect(await store.listBrands()).toHaveLength(0)
    expect(await store.listFlavours()).toHaveLength(0)
    expect(await store.listEditions()).toHaveLength(0)
    expect(await store.listCollection()).toHaveLength(0)
    expect(await store.listWishlist()).toHaveLength(0)
    expect(await store.listOutboxItems()).toHaveLength(0)
    const meta = await store.getMeta()
    expect(meta.cursor).toBeNull()
    expect(meta.userId).toBeNull()
  })

  it('clearAll queued after an in-flight apply wins (write serialization)', async () => {
    await store.applySyncResponse(baseResponse({ cursor: 96, brands: [brand('b1', 'Brand')] }))

    // Fire both without awaiting; clearAll was queued second and must run last.
    const applyPromise = store.applySyncResponse(
      baseResponse({ cursor: 97, fullReset: false, brands: [brand('b2', 'Second')] }),
    )
    const clearPromise = store.clearAll()
    await Promise.all([applyPromise, clearPromise])

    expect(await store.listBrands()).toHaveLength(0)
    const meta = await store.getMeta()
    expect(meta.cursor).toBeNull()
  })

  it('clearAll empties every store in memory mode', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({ cursor: 98, brands: [brand('b1', 'Brand')], wishlist: [{ editionId: 'e1' }] }),
    )
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-clear',
      type: 'CREATE_BRAND',
      payload: { name: 'Pending' },
      status: 'pending',
      createdAt: '2026-12-30T19:10:00Z',
    })

    await memStore.clearAll()

    expect(await memStore.listBrands()).toHaveLength(0)
    expect(await memStore.listWishlist()).toHaveLength(0)
    expect(await memStore.listOutboxItems()).toHaveLength(0)
    const meta = await memStore.getMeta()
    expect(meta.cursor).toBeNull()

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // Pending overlay completeness (fix 4)
  // -------------------------------------------------------------------------

  it('resolves pending CREATE_FLAVOUR/EDITION chain names and searchText (IDB)', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-chain-brand',
      type: 'CREATE_BRAND',
      payload: { localId: 'local-b1', name: 'Offline Brand' },
      status: 'pending',
      createdAt: '2026-12-30T20:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-chain-flavour',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f1', brandId: 'local-b1', name: 'Offline Flavour' },
      status: 'pending',
      createdAt: '2026-12-30T20:01:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-chain-edition',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e1', flavourId: 'local-f1', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-12-30T20:02:00Z',
    })

    const result = await store.getEdition('local-e1')
    expect(result).not.toBeNull()
    expect(result?.brandName).toBe('Offline Brand')
    expect(result?.flavourName).toBe('Offline Flavour')
    expect(result?.searchText).toContain('offline brand')
    expect(result?.searchText).toContain('offline flavour')
    expect(result?.searchText).toContain('offline edition')

    const editions = await store.listEditions()
    expect(editions).toHaveLength(1)
    expect(editions[0].brandName).toBe('Offline Brand')
  })

  it('resolves pending chain names in memory mode (parity)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-chain-brand',
      type: 'CREATE_BRAND',
      payload: { localId: 'local-b1', name: 'Offline Brand' },
      status: 'pending',
      createdAt: '2026-12-30T20:10:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-chain-flavour',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f1', brandId: 'local-b1', name: 'Offline Flavour' },
      status: 'pending',
      createdAt: '2026-12-30T20:11:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-chain-edition',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e1', flavourId: 'local-f1', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-12-30T20:12:00Z',
    })

    const result = await memStore.getEdition('local-e1')
    expect(result).not.toBeNull()
    expect(result?.brandName).toBe('Offline Brand')
    expect(result?.flavourName).toBe('Offline Flavour')
    expect(result?.searchText).toContain('offline brand')

    memStore.close()
  })

  it('overlays pending ATTACH_EAN codes onto stored editions', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 100,
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition', { eans: ['1111111111111'] })],
      }),
    )
    await store.putOutboxItem({
      clientMutationId: 'mut-ean',
      type: 'ATTACH_EAN',
      payload: { code: '2222222222222', editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-12-30T20:20:00Z',
    })

    const editions = await store.listEditions()
    expect(editions).toHaveLength(1)
    expect(editions[0].eans).toContain('1111111111111')
    expect(editions[0].eans).toContain('2222222222222')

    const single = await store.getEdition('e1')
    expect(single?.eans).toContain('2222222222222')
  })

  it('overlays pending ATTACH_EAN codes onto pending editions (memory parity)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-ed',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e1', flavourId: 'f-x', name: 'Pending Edition' },
      status: 'pending',
      createdAt: '2026-12-30T20:30:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-ean',
      type: 'ATTACH_EAN',
      payload: { code: '3333333333333', editionId: 'local-e1' },
      status: 'pending',
      createdAt: '2026-12-30T20:31:00Z',
    })

    const result = await memStore.getEdition('local-e1')
    expect(result).not.toBeNull()
    expect(result?.eans).toContain('3333333333333')

    memStore.close()
  })

  it('overlays pending CREATE_FIND on listCollection (IDB)', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 101,
        editions: [edition('e1', 'f1', 'Edition')],
        myFinds: [find('e1')],
      }),
    )
    await store.putOutboxItem({
      clientMutationId: 'mut-find',
      type: 'CREATE_FIND',
      payload: { localId: 'local-find-1', editionId: 'e2' },
      status: 'pending',
      scanTime: '2026-12-30T20:40:00Z',
      createdAt: '2026-12-30T20:40:00Z',
    })

    const collection = await store.listCollection()
    expect(collection).toHaveLength(2)
    const pendingFind = collection.find((f) => f.editionId === 'e2')
    expect(pendingFind).toBeDefined()
    expect(pendingFind?.pending).toBe(true)
  })

  it('overlays pending CREATE_FIND on listCollection (memory parity)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(baseResponse({ cursor: 102, myFinds: [find('e1')] }))
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-find',
      type: 'CREATE_FIND',
      payload: { localId: 'local-find-2', editionId: 'e3' },
      status: 'pending',
      scanTime: '2026-12-30T20:50:00Z',
      createdAt: '2026-12-30T20:50:00Z',
    })

    const collection = await memStore.listCollection()
    expect(collection).toHaveLength(2)
    expect(collection.map((f) => f.editionId).sort()).toEqual(['e1', 'e3'])

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // CREATE_EDITION_FIND overlay (E11-S2)
  // -------------------------------------------------------------------------

  it('overlays pending CREATE_EDITION_FIND as a synthetic edition with resolved names (IDB)', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-atomic-brand',
      type: 'CREATE_BRAND',
      payload: { localId: 'local-b1', name: 'Atomic Brand' },
      status: 'pending',
      createdAt: '2026-12-30T21:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-atomic-flavour',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f1', brandId: 'local-b1', name: 'Atomic Flavour' },
      status: 'pending',
      createdAt: '2026-12-30T21:01:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-atomic-edition-find',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e1',
        flavourId: 'local-f1',
        name: 'Atomic Edition Find',
        source: 'OURS',
        clientFoundAt: '2026-12-30T21:02:00Z',
        placeText: 'Berlin',
        placeCountry: 'Germany',
      },
      status: 'pending',
      scanTime: '2026-12-30T21:02:00Z',
      createdAt: '2026-12-30T21:02:00Z',
    })

    const edition = await store.getEdition('local-e1')
    expect(edition).not.toBeNull()
    expect(edition?.id).toBe('local-e1')
    expect(edition?.name).toBe('Atomic Edition Find')
    expect(edition?.brandName).toBe('Atomic Brand')
    expect(edition?.flavourName).toBe('Atomic Flavour')
    expect(edition?.pending).toBe(true)

    const editions = await store.listEditions()
    expect(editions).toHaveLength(1)
    expect(editions[0].id).toBe('local-e1')
  })

  it('overlays pending CREATE_EDITION_FIND as a synthetic edition with resolved names (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-atomic-brand',
      type: 'CREATE_BRAND',
      payload: { localId: 'local-b1', name: 'Atomic Brand' },
      status: 'pending',
      createdAt: '2026-12-30T21:10:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-atomic-flavour',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f1', brandId: 'local-b1', name: 'Atomic Flavour' },
      status: 'pending',
      createdAt: '2026-12-30T21:11:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-atomic-edition-find',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e1',
        flavourId: 'local-f1',
        name: 'Atomic Edition Find',
        source: 'OURS',
        clientFoundAt: '2026-12-30T21:12:00Z',
        placeText: 'Berlin',
        placeCountry: 'Germany',
      },
      status: 'pending',
      scanTime: '2026-12-30T21:12:00Z',
      createdAt: '2026-12-30T21:12:00Z',
    })

    const edition = await memStore.getEdition('local-e1')
    expect(edition).not.toBeNull()
    expect(edition?.brandName).toBe('Atomic Brand')
    expect(edition?.flavourName).toBe('Atomic Flavour')
    expect(edition?.pending).toBe(true)

    const editions = await memStore.listEditions()
    expect(editions).toHaveLength(1)
    expect(editions[0].id).toBe('local-e1')

    memStore.close()
  })

  it('overlays pending CREATE_EDITION_FIND on listCollection with distinct find id (IDB)', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-atomic-find',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e2',
        flavourId: 'f1',
        name: 'Atomic Find Edition',
        source: 'OURS',
        clientFoundAt: '2026-12-30T21:20:00Z',
        placeText: 'Munich',
        placeCountry: 'Germany',
      },
      status: 'pending',
      scanTime: '2026-12-30T21:20:00Z',
      createdAt: '2026-12-30T21:20:00Z',
    })

    const collection = await store.listCollection()
    expect(collection).toHaveLength(1)
    const pendingFind = collection[0]
    expect(pendingFind.editionId).toBe('local-e2')
    // The find id must be distinct from the edition id.
    expect(pendingFind.id).toBe('find-local-e2')
    expect(pendingFind.pending).toBe(true)
    expect(pendingFind.photoId).toBeNull()
    expect(pendingFind.clientFoundAt).toBe('2026-12-30T21:20:00Z')
    expect(pendingFind.placeText).toBe('Munich')
    expect(pendingFind.placeCountry).toBe('Germany')
  })

  it('overlays pending CREATE_EDITION_FIND on listCollection with distinct find id (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-atomic-find',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e2',
        flavourId: 'f1',
        name: 'Atomic Find Edition',
        source: 'OURS',
        clientFoundAt: '2026-12-30T21:30:00Z',
        placeText: 'Hamburg',
        placeCountry: 'Germany',
      },
      status: 'pending',
      scanTime: '2026-12-30T21:30:00Z',
      createdAt: '2026-12-30T21:30:00Z',
    })

    const collection = await memStore.listCollection()
    expect(collection).toHaveLength(1)
    const pendingFind = collection[0]
    expect(pendingFind.editionId).toBe('local-e2')
    expect(pendingFind.id).toBe('find-local-e2')
    expect(pendingFind.pending).toBe(true)
    expect(pendingFind.photoId).toBeNull()

    memStore.close()
  })

  it('failed CREATE_EDITION_FIND still overlays pending edition and find', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-failed-atomic',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e3',
        flavourId: 'f1',
        name: 'Failed Atomic',
        source: 'OURS',
        clientFoundAt: '2026-12-30T21:40:00Z',
      },
      status: 'failed',
      error: 'VALIDATION_ERROR',
      scanTime: '2026-12-30T21:40:00Z',
      createdAt: '2026-12-30T21:40:00Z',
    })

    // Failed records still overlay (isPendingRecord includes failed).
    const edition = await store.getEdition('local-e3')
    expect(edition).not.toBeNull()
    expect(edition?.pending).toBe(true)

    const collection = await store.listCollection()
    expect(collection).toHaveLength(1)
    expect(collection[0].editionId).toBe('local-e3')
    expect(collection[0].pending).toBe(true)
  })

  it('deleting a CREATE_EDITION_FIND record removes both the edition and find overlay', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-delete-atomic',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e4',
        flavourId: 'f1',
        name: 'Delete Atomic',
        source: 'OURS',
        clientFoundAt: '2026-12-30T21:50:00Z',
      },
      status: 'pending',
      scanTime: '2026-12-30T21:50:00Z',
      createdAt: '2026-12-30T21:50:00Z',
    })

    // Before deletion: both overlays exist.
    const editionBefore = await store.getEdition('local-e4')
    expect(editionBefore).not.toBeNull()
    const collectionBefore = await store.listCollection()
    expect(collectionBefore).toHaveLength(1)

    // Delete the record.
    await store.deleteOutboxItem('mut-delete-atomic')

    // After deletion: both overlays are gone.
    const editionAfter = await store.getEdition('local-e4')
    expect(editionAfter).toBeNull()
    const collectionAfter = await store.listCollection()
    expect(collectionAfter).toHaveLength(0)
  })

  // -------------------------------------------------------------------------
  // Optional synced points (E2-S7)
  // -------------------------------------------------------------------------

  it('accepts a valid optional points field on editions and preserves it', async () => {
    const response = baseResponse({
      cursor: 160,
      brands: [brand('b1', 'Points Brand')],
      flavours: [flavour('f1', 'b1', 'Points Flavour')],
      editions: [
        edition('e-points', 'f1', 'With Points', {
          points: {
            rarity: 3,
            ownerCount: 2,
            activeMembers: 4,
            discovererBonus: 5,
            activeBonus: true,
          },
        }),
        edition('e-no-points', 'f1', 'Without Points'),
      ],
    })
    await store.applySyncResponse(response)

    const withPoints = await store.getEdition('e-points')
    expect(withPoints?.points).toEqual({
      rarity: 3,
      ownerCount: 2,
      activeMembers: 4,
      discovererBonus: 5,
      activeBonus: true,
    })

    const withoutPoints = await store.getEdition('e-no-points')
    expect(withoutPoints?.points).toBeUndefined()

    // listEditions preserves points too.
    const editions = await store.listEditions()
    const listed = editions.find((e) => e.id === 'e-points')
    expect(listed?.points?.rarity).toBe(3)
  })

  it('rejects an edition with a malformed points field', async () => {
    // Apply valid prior data first so the store has cursor=1; the invalid
    // attempts below must leave that state untouched.
    await store.applySyncResponse(baseResponse({ cursor: 1 }))

    const invalidCases: unknown[] = [
      { rarity: 'high', ownerCount: 1, activeMembers: 2, discovererBonus: 0, activeBonus: false },
      { rarity: 3, ownerCount: NaN, activeMembers: 2, discovererBonus: 0, activeBonus: false },
      { rarity: 3, ownerCount: 1, activeMembers: 2, discovererBonus: 0, activeBonus: 'yes' },
      { rarity: 3, ownerCount: 1, activeMembers: 2, discovererBonus: 0 },
      null,
      [1, 2, 3],
    ]

    for (const points of invalidCases) {
      const invalid = {
        ...baseResponse({ cursor: 161 }),
        editions: [{ ...edition('e-bad', 'f1', 'Bad Points'), points }],
      } as unknown as SyncCatalogResponse
      await expect(store.applySyncResponse(invalid)).rejects.toThrow('Invalid sync response')
    }

    // Previous data untouched.
    const meta = await store.getMeta()
    expect(meta.cursor).toBe(1)
  })

  it('preserves points through applySyncResponse in memory mode', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 162,
        editions: [
          edition('e-points-mem', 'f1', 'Memory Points', {
            points: {
              rarity: 5,
              ownerCount: 1,
              activeMembers: 1,
              discovererBonus: 0,
              activeBonus: false,
            },
          }),
        ],
      }),
    )

    // Named storedEdition to avoid shadowing the `edition` helper function.
    const storedEdition = await memStore.getEdition('e-points-mem')
    expect(storedEdition?.points).toEqual({
      rarity: 5,
      ownerCount: 1,
      activeMembers: 1,
      discovererBonus: 0,
      activeBonus: false,
    })

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // lookupEan merged canonical (fix 5)
  // -------------------------------------------------------------------------

  it('lookupEan resolves a merged edition target to the canonical edition', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 110,
        brands: [brand('b1', 'Merge Brand')],
        flavours: [flavour('f1', 'b1', 'Merge Flavour')],
        editions: [
          edition('e-alias', 'f1', 'Alias Edition', {
            mergedIntoId: 'e-canonical',
            canonicalId: 'e-canonical',
          }),
          edition('e-canonical', 'f1', 'Canonical Edition'),
        ],
        eans: [
          {
            code: '4444444444444',
            flavourId: null,
            editionId: 'e-alias',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('4444444444444')
    expect(lookup).not.toBeNull()
    expect(lookup?.editionId).toBe('e-canonical')
    expect(lookup?.edition?.id).toBe('e-canonical')
    expect(lookup?.edition?.name).toBe('Canonical Edition')
    // E11-S3: the canonical edition's type is carried into the lookup.
    expect(lookup?.edition?.editionType).toBe('SPECIAL')
    // Nested flavour summary still works.
    expect(lookup?.flavour).toBeNull() // EAN has no direct flavour target.
  })

  it('lookupEan carries editionType STANDARD for a Standard target (IDB)', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 113,
        brands: [brand('b1', 'T Brand')],
        flavours: [flavour('f1', 'b1', 'T Flavour')],
        editions: [edition('e-standard', 'f1', 'Standard Edition', { editionType: 'STANDARD' })],
        eans: [
          {
            code: '7777777777777',
            flavourId: null,
            editionId: 'e-standard',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('7777777777777')
    expect(lookup?.editionId).toBe('e-standard')
    expect(lookup?.edition?.name).toBe('Standard Edition')
    expect(lookup?.edition?.editionType).toBe('STANDARD')
  })

  it('lookupEan defaults a legacy row without editionType to SPECIAL', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 114,
        brands: [brand('b1', 'L Brand')],
        flavours: [flavour('f1', 'b1', 'L Flavour')],
        editions: [edition('e-legacy', 'f1', 'Legacy Edition')],
        eans: [
          {
            code: '8888888888888',
            flavourId: null,
            editionId: 'e-legacy',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('8888888888888')
    expect(lookup?.editionId).toBe('e-legacy')
    expect(lookup?.edition?.editionType).toBe('SPECIAL')
  })

  it('lookupEan keeps the nested flavour summary for a direct flavour target', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 111,
        brands: [brand('b1', 'F Brand')],
        flavours: [flavour('f1', 'b1', 'F Flavour')],
        eans: [
          {
            code: '5555555555555',
            flavourId: 'f1',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('5555555555555')
    expect(lookup).not.toBeNull()
    expect(lookup?.flavour?.name).toBe('F Flavour')
    expect(lookup?.flavour?.brandName).toBe('F Brand')
    expect(lookup?.edition).toBeNull()
  })

  it('lookupEan resolves merged target to canonical in memory mode', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 112,
        brands: [brand('b1', 'Merge Brand')],
        flavours: [flavour('f1', 'b1', 'Merge Flavour')],
        editions: [
          edition('e-alias', 'f1', 'Alias', {
            mergedIntoId: 'e-canonical',
            canonicalId: 'e-canonical',
          }),
          edition('e-canonical', 'f1', 'Canonical'),
        ],
        eans: [
          {
            code: '6666666666666',
            flavourId: null,
            editionId: 'e-alias',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await memStore.lookupEan('6666666666666')
    expect(lookup?.editionId).toBe('e-canonical')
    expect(lookup?.edition?.name).toBe('Canonical')
    // E11-S3: the canonical edition's type is carried into the memory lookup.
    expect(lookup?.edition?.editionType).toBe('SPECIAL')

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // listUsers (E5-S2)
  // -------------------------------------------------------------------------

  it('listUsers returns synced users with fields and flags (IDB)', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 150,
        users: [
          { id: 'u1', displayName: 'Alice', role: 'ADMIN', active: true, formerMember: false },
          {
            id: 'u2',
            displayName: 'Former member',
            role: 'MEMBER',
            active: false,
            formerMember: true,
          },
        ],
      }),
    )

    const users = await store.listUsers()
    expect(users).toHaveLength(2)
    const byId = new Map(users.map((user) => [user.id, user]))

    const alice = byId.get('u1')
    expect(alice).toBeDefined()
    expect(alice?.displayName).toBe('Alice')
    expect(alice?.role).toBe('ADMIN')
    expect(alice?.active).toBe(true)
    expect(alice?.formerMember).toBe(false)

    const former = byId.get('u2')
    expect(former).toBeDefined()
    expect(former?.displayName).toBe('Former member')
    expect(former?.role).toBe('MEMBER')
    expect(former?.active).toBe(false)
    expect(former?.formerMember).toBe(true)

    // Copy semantics: mutating the returned array and objects must not affect
    // subsequent calls.
    users.length = 0
    const again = await store.listUsers()
    expect(again).toHaveLength(2)
    const storedFormer = again.find((user) => user.id === 'u2')
    expect(storedFormer?.displayName).toBe('Former member')
    storedFormer!.displayName = 'Mutated'
    const fresh = await store.listUsers()
    expect(fresh.find((user) => user.id === 'u2')?.displayName).toBe('Former member')
  })

  it('listUsers returns copies in memory-only mode too', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 151,
        users: [
          { id: 'u1', displayName: 'Alice', role: 'ADMIN', active: true, formerMember: false },
          {
            id: 'u2',
            displayName: 'Former member',
            role: 'MEMBER',
            active: false,
            formerMember: true,
          },
        ],
      }),
    )

    const users = await memStore.listUsers()
    expect(users).toHaveLength(2)
    expect(users.map((user) => user.id).sort()).toEqual(['u1', 'u2'])
    const alice = users.find((user) => user.id === 'u1')
    expect(alice?.displayName).toBe('Alice')
    expect(alice?.role).toBe('ADMIN')
    expect(alice?.active).toBe(true)
    expect(alice?.formerMember).toBe(false)
    const former = users.find((user) => user.id === 'u2')
    expect(former?.displayName).toBe('Former member')
    expect(former?.role).toBe('MEMBER')
    expect(former?.active).toBe(false)
    expect(former?.formerMember).toBe(true)

    // Mutation isolation: mutating the returned array and objects leaves the
    // stored state untouched.
    users.length = 0
    const again = await memStore.listUsers()
    expect(again).toHaveLength(2)
    const storedFormer = again.find((user) => user.id === 'u2')
    expect(storedFormer?.displayName).toBe('Former member')
    storedFormer!.displayName = 'Mutated'
    const fresh = await memStore.listUsers()
    expect(fresh.find((user) => user.id === 'u2')?.displayName).toBe('Former member')

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // Robustness (fix 7)
  // -------------------------------------------------------------------------

  it('read methods return copies so caller mutation cannot corrupt internal state', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 120,
        brands: [brand('b1', 'Copy Brand')],
        flavours: [flavour('f1', 'b1', 'Copy Flavour')],
        editions: [edition('e1', 'f1', 'Copy Edition')],
        myFinds: [find('e1')],
        wishlist: [{ editionId: 'e1' }],
      }),
    )

    const brands = await store.listBrands()
    brands[0].name = 'Mutated'
    expect((await store.listBrands())[0].name).toBe('Copy Brand')

    const editions = await store.listEditions()
    editions[0].eans.push('9999999999999')
    expect((await store.listEditions())[0].eans).toHaveLength(0)

    const collection = await store.listCollection()
    collection[0].editionId = 'hacked'
    expect((await store.listCollection())[0].editionId).toBe('e1')

    const wishlist = await store.listWishlist()
    wishlist[0].editionId = 'hacked'
    expect((await store.listWishlist())[0].editionId).toBe('e1')

    const outboxBefore = await store.listOutboxItems()
    expect(outboxBefore).toHaveLength(0)
  })

  it('persists meta and data across close/reopen of the same database', async () => {
    await store.applySyncResponse(
      baseResponse({ cursor: 130, brands: [brand('b1', 'Persist Brand')] }),
    )
    store.close()

    const reopened = await openCatalogueStore({ name: dbName })
    try {
      const meta = await reopened.getMeta()
      expect(meta.cursor).toBe(130)
      expect(meta.userId).toBe('u1')

      const brands = await reopened.listBrands()
      expect(brands).toHaveLength(1)
      expect(brands[0].name).toBe('Persist Brand')
    } finally {
      reopened.close()
    }
  })

  it('outbox payload source is validated, invalid values default to OURS', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-source',
      type: 'CREATE_BRAND',
      payload: { name: 'Source Brand', source: 'NOT_A_SOURCE' },
      status: 'pending',
      createdAt: '2026-12-30T21:00:00Z',
    })

    const brands = await store.listBrands()
    expect(brands).toHaveLength(1)
    expect(brands[0].source).toBe('OURS')
  })

  // -------------------------------------------------------------------------
  // Outbox Blob serialization (E2-S3 fix)
  // -------------------------------------------------------------------------

  it('round-trips Blobs through IDB serialization', async () => {
    const fullBlob = new Blob(['full photo data'], { type: 'image/jpeg' })
    const previewBlob = new Blob(['preview data'], { type: 'image/webp' })

    await store.putOutboxItem({
      clientMutationId: 'mut-blob',
      type: 'CREATE_FIND',
      payload: { editionId: 'e1' },
      status: 'pending',
      fullBlob,
      previewBlob,
      createdAt: '2026-12-30T22:00:00Z',
    })

    const items = await store.listOutboxItems()
    expect(items).toHaveLength(1)
    expect(items[0].fullBlob).toBeDefined()
    expect(items[0].previewBlob).toBeDefined()

    // Verify the blobs are real Blob instances with correct data.
    expect(items[0].fullBlob instanceof Blob).toBe(true)
    expect(items[0].previewBlob instanceof Blob).toBe(true)
    expect(items[0].fullBlob?.type).toBe('image/jpeg')
    expect(items[0].previewBlob?.type).toBe('image/webp')

    const fullText = await items[0].fullBlob?.text()
    const previewText = await items[0].previewBlob?.text()
    expect(fullText).toBe('full photo data')
    expect(previewText).toBe('preview data')
  })

  it('round-trips Blobs through memory-only mode', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })

    const fullBlob = new Blob(['memory full'], { type: 'image/jpeg' })
    const previewBlob = new Blob(['memory preview'], { type: 'image/webp' })

    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-blob',
      type: 'CREATE_FIND',
      payload: { editionId: 'e1' },
      status: 'pending',
      fullBlob,
      previewBlob,
      createdAt: '2026-12-30T22:10:00Z',
    })

    const items = await memStore.listOutboxItems()
    expect(items).toHaveLength(1)
    expect(items[0].fullBlob instanceof Blob).toBe(true)
    expect(items[0].previewBlob instanceof Blob).toBe(true)

    const fullText = await items[0].fullBlob?.text()
    expect(fullText).toBe('memory full')

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // Data epoch / outbox write guard (E2-S3 review fixes)
  // -------------------------------------------------------------------------

  it('clearAll increments the data epoch and stale puts are ignored', async () => {
    const before = store.getDataEpoch()
    await store.clearAll()
    expect(store.getDataEpoch()).toBe(before + 1)

    const staleEpoch = before
    const currentEpoch = store.getDataEpoch()

    // Stale put after clearAll is silently skipped.
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-stale',
        type: 'CREATE_BRAND',
        payload: { name: 'Stale' },
        status: 'pending',
        createdAt: '2026-12-30T23:00:00Z',
      },
      staleEpoch,
    )
    expect(await store.listOutboxItems()).toHaveLength(0)

    // Current-epoch put works.
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-current',
        type: 'CREATE_BRAND',
        payload: { name: 'Current' },
        status: 'pending',
        createdAt: '2026-12-30T23:01:00Z',
      },
      currentEpoch,
    )
    const items = await store.listOutboxItems()
    expect(items).toHaveLength(1)
    expect(items[0].clientMutationId).toBe('mut-current')
  })

  it('clearAll increments the data epoch and stale puts are ignored (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    const before = memStore.getDataEpoch()
    await memStore.clearAll()
    expect(memStore.getDataEpoch()).toBe(before + 1)

    await memStore.putOutboxItem(
      {
        clientMutationId: 'mut-mem-stale',
        type: 'CREATE_BRAND',
        payload: { name: 'Stale' },
        status: 'pending',
        createdAt: '2026-12-30T23:02:00Z',
      },
      before,
    )
    expect(await memStore.listOutboxItems()).toHaveLength(0)

    await memStore.putOutboxItem(
      {
        clientMutationId: 'mut-mem-current',
        type: 'CREATE_BRAND',
        payload: { name: 'Current' },
        status: 'pending',
        createdAt: '2026-12-30T23:03:00Z',
      },
      memStore.getDataEpoch(),
    )
    expect(await memStore.listOutboxItems()).toHaveLength(1)

    memStore.close()
  })

  it('stale delete after clearAll is ignored (IDB and memory)', async () => {
    // IDB path.
    await store.putOutboxItem({
      clientMutationId: 'mut-del-idb',
      type: 'CREATE_BRAND',
      payload: { name: 'Del' },
      status: 'pending',
      createdAt: '2026-12-30T23:10:00Z',
    })
    const staleEpoch = store.getDataEpoch()
    await store.clearAll()
    // Re-add under the new epoch, then try a stale delete of the old id.
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-del-idb',
        type: 'CREATE_BRAND',
        payload: { name: 'Del again' },
        status: 'pending',
        createdAt: '2026-12-30T23:11:00Z',
      },
      store.getDataEpoch(),
    )
    await store.deleteOutboxItem('mut-del-idb', staleEpoch)
    expect(await store.listOutboxItems()).toHaveLength(1)

    // Memory path.
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-del-mem',
      type: 'CREATE_BRAND',
      payload: { name: 'Del' },
      status: 'pending',
      createdAt: '2026-12-30T23:12:00Z',
    })
    const memStaleEpoch = memStore.getDataEpoch()
    await memStore.clearAll()
    await memStore.deleteOutboxItem('mut-del-mem', memStaleEpoch)
    // Nothing was re-added, so the outbox is empty; a current-epoch delete of
    // a missing id resolves without error.
    await memStore.deleteOutboxItem('mut-del-mem')
    expect(await memStore.listOutboxItems()).toHaveLength(0)

    memStore.close()
  })

  it('old-epoch put queued before clearAll ends with an empty outbox (IDB)', async () => {
    // The put is queued first, clearAll second; the put runs under the old
    // epoch and clearAll then clears it. Final state: empty.
    const staleEpoch = store.getDataEpoch()
    const putPromise = store.putOutboxItem(
      {
        clientMutationId: 'mut-order-1',
        type: 'CREATE_BRAND',
        payload: { name: 'Ordered' },
        status: 'pending',
        createdAt: '2026-12-30T23:20:00Z',
      },
      staleEpoch,
    )
    const clearPromise = store.clearAll()
    await Promise.all([putPromise, clearPromise])

    expect(await store.listOutboxItems()).toHaveLength(0)
  })

  it('old-epoch put queued after clearAll is ignored (IDB)', async () => {
    // clearAll queued first; the put captured the pre-clear epoch and must be
    // skipped when it runs behind the clear.
    const staleEpoch = store.getDataEpoch()
    const clearPromise = store.clearAll()
    await clearPromise

    await store.putOutboxItem(
      {
        clientMutationId: 'mut-order-2',
        type: 'CREATE_BRAND',
        payload: { name: 'After clear' },
        status: 'pending',
        createdAt: '2026-12-30T23:21:00Z',
      },
      staleEpoch,
    )

    expect(await store.listOutboxItems()).toHaveLength(0)
  })

  it('old-epoch put queued before clearAll ends with an empty outbox (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    const staleEpoch = memStore.getDataEpoch()
    const putPromise = memStore.putOutboxItem(
      {
        clientMutationId: 'mut-mem-order',
        type: 'CREATE_BRAND',
        payload: { name: 'Ordered' },
        status: 'pending',
        createdAt: '2026-12-30T23:22:00Z',
      },
      staleEpoch,
    )
    const clearPromise = memStore.clearAll()
    await Promise.all([putPromise, clearPromise])

    expect(await memStore.listOutboxItems()).toHaveLength(0)

    memStore.close()
  })

  it('user switch applySyncResponse clears the outbox and increments the epoch', async () => {
    await store.applySyncResponse(baseResponse({ cursor: 140, brands: [brand('b1', 'Old')] }))
    const epochBefore = store.getDataEpoch()
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-switch',
        type: 'CREATE_BRAND',
        payload: { name: 'Switch pending' },
        status: 'pending',
        createdAt: '2026-12-30T23:30:00Z',
      },
      epochBefore,
    )

    await store.applySyncResponse(
      baseResponse({
        cursor: 141,
        fullReset: false,
        currentUser: { id: 'u2', role: 'MEMBER' },
        brands: [brand('b-new', 'New')],
      }),
    )

    expect(store.getDataEpoch()).toBe(epochBefore + 1)
    expect(await store.listOutboxItems()).toHaveLength(0)
  })

  it('same-user fullReset preserves the outbox and keeps the epoch (IDB)', async () => {
    await store.applySyncResponse(baseResponse({ cursor: 142, brands: [brand('b1', 'Old')] }))
    const epochBefore = store.getDataEpoch()
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-keep-epoch',
        type: 'CREATE_BRAND',
        payload: { name: 'Keeps' },
        status: 'pending',
        createdAt: '2026-12-30T23:31:00Z',
      },
      epochBefore,
    )

    await store.applySyncResponse(baseResponse({ cursor: 143, brands: [] }))

    expect(store.getDataEpoch()).toBe(epochBefore)
    const items = await store.listOutboxItems()
    expect(items).toHaveLength(1)
    expect(items[0].clientMutationId).toBe('mut-keep-epoch')
  })

  it('same-user fullReset preserves the outbox and keeps the epoch (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(baseResponse({ cursor: 144, brands: [brand('b1', 'Old')] }))
    const epochBefore = memStore.getDataEpoch()
    await memStore.putOutboxItem(
      {
        clientMutationId: 'mut-mem-keep-epoch',
        type: 'CREATE_BRAND',
        payload: { name: 'Keeps' },
        status: 'pending',
        createdAt: '2026-12-30T23:32:00Z',
      },
      epochBefore,
    )

    await memStore.applySyncResponse(baseResponse({ cursor: 145, brands: [] }))

    expect(memStore.getDataEpoch()).toBe(epochBefore)
    const items = await memStore.listOutboxItems()
    expect(items).toHaveLength(1)
    expect(items[0].clientMutationId).toBe('mut-mem-keep-epoch')

    memStore.close()
  })

  it('user switch applySyncResponse clears the outbox and increments the epoch (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(baseResponse({ cursor: 146, brands: [brand('b1', 'Old')] }))
    const epochBefore = memStore.getDataEpoch()
    await memStore.putOutboxItem(
      {
        clientMutationId: 'mut-mem-switch',
        type: 'CREATE_BRAND',
        payload: { name: 'Switch pending' },
        status: 'pending',
        createdAt: '2026-12-30T23:33:00Z',
      },
      epochBefore,
    )

    await memStore.applySyncResponse(
      baseResponse({
        cursor: 147,
        fullReset: false,
        currentUser: { id: 'u2', role: 'MEMBER' },
        brands: [brand('b-new', 'New')],
      }),
    )

    expect(memStore.getDataEpoch()).toBe(epochBefore + 1)
    expect(await memStore.listOutboxItems()).toHaveLength(0)

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // Cross-tab persistent epoch (E2-S3 review fix)
  // -------------------------------------------------------------------------

  it('clearAll in one store instance invalidates stale writes from another instance on the same DB', async () => {
    // Two store instances on the SAME database name simulate two tabs. The
    // epoch is persisted in localStorage under a per-database key, so a
    // clearAll in one instance is seen by the other immediately.
    const storeB = await openCatalogueStore({ name: dbName })

    const oldEpoch = store.getDataEpoch()
    // A pending write captured by "tab A" before tab B clears.
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-cross-tab',
        type: 'CREATE_BRAND',
        payload: { name: 'Cross tab' },
        status: 'pending',
        createdAt: '2026-12-30T23:40:00Z',
      },
      oldEpoch,
    )

    // Tab B clears everything (logout in the other tab).
    await storeB.clearAll()

    // Tab A sees the bumped epoch.
    expect(store.getDataEpoch()).toBe(oldEpoch + 1)

    // The stale-epoch write is ignored: outbox stays empty.
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-cross-tab-stale',
        type: 'CREATE_BRAND',
        payload: { name: 'Stale cross tab' },
        status: 'pending',
        createdAt: '2026-12-30T23:41:00Z',
      },
      oldEpoch,
    )
    expect(await store.listOutboxItems()).toHaveLength(0)

    // A write under the new epoch works.
    await store.putOutboxItem(
      {
        clientMutationId: 'mut-cross-tab-current',
        type: 'CREATE_BRAND',
        payload: { name: 'Current cross tab' },
        status: 'pending',
        createdAt: '2026-12-30T23:42:00Z',
      },
      store.getDataEpoch(),
    )
    expect(await store.listOutboxItems()).toHaveLength(1)

    storeB.close()
  })

  it('epoch persists across close/reopen of the same database', async () => {
    const before = store.getDataEpoch()
    await store.clearAll()
    const afterClear = store.getDataEpoch()
    expect(afterClear).toBe(before + 1)
    store.close()

    // The reopened instance reads the persisted epoch, not a fresh 0.
    const reopened = await openCatalogueStore({ name: dbName })
    try {
      expect(reopened.getDataEpoch()).toBe(afterClear)
    } finally {
      reopened.close()
    }
  })

  // -------------------------------------------------------------------------
  // Edition type (E11-S3)
  // -------------------------------------------------------------------------

  it('preserves editionType through applySyncResponse in memory and IDB paths', async () => {
    const response = baseResponse({
      cursor: 200,
      brands: [brand('b1', 'Type Brand')],
      flavours: [flavour('f1', 'b1', 'Type Flavour')],
      editions: [
        edition('e-standard', 'f1', 'Standard Edition', { editionType: 'STANDARD' }),
        edition('e-special', 'f1', 'Special Edition', { editionType: 'SPECIAL' }),
      ],
    })
    await store.applySyncResponse(response)

    const standard = await store.getEdition('e-standard')
    expect(standard?.editionType).toBe('STANDARD')
    const special = await store.getEdition('e-special')
    expect(special?.editionType).toBe('SPECIAL')

    // listEditions preserves editionType too.
    const editions = await store.listEditions()
    const listedStandard = editions.find((e) => e.id === 'e-standard')
    expect(listedStandard?.editionType).toBe('STANDARD')
    const listedSpecial = editions.find((e) => e.id === 'e-special')
    expect(listedSpecial?.editionType).toBe('SPECIAL')

    // Memory-only path.
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(response)
    const memStandard = await memStore.getEdition('e-standard')
    expect(memStandard?.editionType).toBe('STANDARD')
    const memSpecial = await memStore.getEdition('e-special')
    expect(memSpecial?.editionType).toBe('SPECIAL')
    memStore.close()
  })

  it('defaults missing editionType to SPECIAL for backward compatibility', async () => {
    const response = baseResponse({
      cursor: 201,
      editions: [edition('e-legacy', 'f1', 'Legacy Edition')],
    })
    await store.applySyncResponse(response)

    const legacy = await store.getEdition('e-legacy')
    expect(legacy?.editionType).toBe('SPECIAL')

    // Memory-only path.
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(response)
    const memLegacy = await memStore.getEdition('e-legacy')
    expect(memLegacy?.editionType).toBe('SPECIAL')
    memStore.close()
  })

  it('rejects an invalid editionType and leaves previous data unchanged', async () => {
    // Apply valid prior data first so the store has cursor=1.
    await store.applySyncResponse(baseResponse({ cursor: 1 }))

    const invalidCases: unknown[] = ['LIMITED', 'standard', 42, true, {}, []]

    for (const editionType of invalidCases) {
      const invalid = {
        ...baseResponse({ cursor: 2 }),
        editions: [{ ...edition('e-bad', 'f1', 'Bad Type'), editionType }],
      } as unknown as SyncCatalogResponse
      await expect(store.applySyncResponse(invalid)).rejects.toThrow('Invalid sync response')
    }

    // Previous data untouched.
    const meta = await store.getMeta()
    expect(meta.cursor).toBe(1)
  })

  it('overlays pending CREATE_EDITION with payload editionType STANDARD (IDB)', async () => {
    await store.putOutboxItem({
      clientMutationId: 'mut-standard-ed',
      type: 'CREATE_EDITION',
      payload: {
        localId: 'local-e1',
        flavourId: 'f-x',
        name: 'Standard Pending',
        editionType: 'STANDARD',
      },
      status: 'pending',
      createdAt: '2026-12-30T17:00:00Z',
    })

    const result = await store.getEdition('local-e1')
    expect(result).not.toBeNull()
    expect(result?.editionType).toBe('STANDARD')
    expect(result?.pending).toBe(true)

    // A pending edition without an editionType defaults to SPECIAL.
    await store.putOutboxItem({
      clientMutationId: 'mut-special-ed',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e1b', flavourId: 'f-x', name: 'Special Pending' },
      status: 'pending',
      createdAt: '2026-12-30T17:05:00Z',
    })
    const special = await store.getEdition('local-e1b')
    expect(special?.editionType).toBe('SPECIAL')
  })

  it('overlays pending CREATE_EDITION_FIND with payload editionType STANDARD (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-standard-atomic',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e2',
        flavourId: 'f-x',
        name: 'Standard Atomic',
        source: 'OURS',
        editionType: 'STANDARD',
        clientFoundAt: '2026-12-30T17:10:00Z',
      },
      status: 'pending',
      scanTime: '2026-12-30T17:10:00Z',
      createdAt: '2026-12-30T17:10:00Z',
    })

    const result = await memStore.getEdition('local-e2')
    expect(result).not.toBeNull()
    expect(result?.editionType).toBe('STANDARD')
    expect(result?.pending).toBe(true)

    // A pending atomic edition without an editionType defaults to SPECIAL.
    await memStore.putOutboxItem({
      clientMutationId: 'mut-special-atomic',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e2b',
        flavourId: 'f-x',
        name: 'Special Atomic',
        source: 'OURS',
        editionType: 'NOT_A_TYPE',
        clientFoundAt: '2026-12-30T17:15:00Z',
      },
      status: 'pending',
      scanTime: '2026-12-30T17:15:00Z',
      createdAt: '2026-12-30T17:15:00Z',
    })
    const special = await memStore.getEdition('local-e2b')
    expect(special?.editionType).toBe('SPECIAL')

    memStore.close()
  })

  it('searchText for STANDARD edition excludes literal name but matches flavour/brand', async () => {
    const response = baseResponse({
      cursor: 202,
      brands: [brand('b1', 'Search Brand')],
      flavours: [flavour('f1', 'b1', 'Search Flavour')],
      editions: [
        edition('e-standard', 'f1', 'Standard Edition', { editionType: 'STANDARD' }),
        edition('e-special', 'f1', 'Special Edition', { editionType: 'SPECIAL' }),
      ],
    })
    await store.applySyncResponse(response)

    // STANDARD edition's searchText should not contain the literal name.
    const standard = await store.getEdition('e-standard')
    expect(standard?.searchText).not.toContain('standard edition')
    // But it should still match brand and flavour.
    expect(standard?.searchText).toContain('search brand')
    expect(standard?.searchText).toContain('search flavour')

    // SPECIAL edition's searchText includes its name.
    const special = await store.getEdition('e-special')
    expect(special?.searchText).toContain('special edition')

    // Search finds STANDARD by brand/flavour, not by its literal name.
    const byBrand = await store.searchEditions('search brand')
    expect(byBrand.length).toBeGreaterThan(0)
    const foundStandard = byBrand.find((e) => e.id === 'e-standard')
    expect(foundStandard).toBeDefined()

    // Search finds SPECIAL by its name.
    const byName = await store.searchEditions('special edition')
    expect(byName.length).toBeGreaterThan(0)
    const foundSpecial = byName.find((e) => e.id === 'e-special')
    expect(foundSpecial).toBeDefined()
  })

  // -------------------------------------------------------------------------
  // Multi-target EANs (E11-S5)
  // -------------------------------------------------------------------------

  it('stores grouped eans with multiple targets for one code', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 300,
        brands: [brand('b1', 'Multi Brand')],
        flavours: [flavour('f1', 'b1', 'Multi Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
        eans: [
          {
            code: '9999999999999',
            flavourId: null,
            editionId: 'e1',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '9999999999999',
            flavourId: null,
            editionId: 'e2',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('9999999999999')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(2)
    // Legacy top-level fields mirror the first target.
    expect(lookup?.editionId).toBe('e1')
    expect(lookup?.edition?.name).toBe('Edition One')
  })

  it('delta replaces only groups for codes present in response', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 301,
        brands: [brand('b1', 'Delta Brand')],
        flavours: [flavour('f1', 'b1', 'Delta Flavour')],
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2')],
        eans: [
          {
            code: '1111111111111',
            flavourId: null,
            editionId: 'e1',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '2222222222222',
            flavourId: null,
            editionId: 'e2',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    // Delta changes only code 1111111111111; code 2222222222222 must survive.
    await store.applySyncResponse(
      baseResponse({
        cursor: 302,
        fullReset: false,
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2')],
        eans: [
          {
            code: '1111111111111',
            flavourId: null,
            editionId: 'e2',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-03T00:00:00Z',
          },
        ],
      }),
    )

    const lookup1 = await store.lookupEan('1111111111111')
    expect(lookup1?.editionId).toBe('e2')

    const lookup2 = await store.lookupEan('2222222222222')
    expect(lookup2).not.toBeNull()
    expect(lookup2?.editionId).toBe('e2')
  })

  it('memory and IDB paths produce identical grouped lookups', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    const response = baseResponse({
      cursor: 303,
      brands: [brand('b1', 'Identical Brand')],
      flavours: [flavour('f1', 'b1', 'Identical Flavour')],
      editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2')],
      eans: [
        {
          code: '3333333333333',
          flavourId: null,
          editionId: 'e1',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          code: '3333333333333',
          flavourId: null,
          editionId: 'e2',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-02T00:00:00Z',
        },
      ],
    })

    await store.applySyncResponse(response)
    await memStore.applySyncResponse(response)

    const idbLookup = await store.lookupEan('3333333333333')
    const memLookup = await memStore.lookupEan('3333333333333')

    expect(idbLookup?.targets).toHaveLength(2)
    expect(memLookup?.targets).toHaveLength(2)
    expect(idbLookup?.editionId).toBe(memLookup?.editionId)
    expect(idbLookup?.edition?.name).toBe(memLookup?.edition?.name)

    memStore.close()
  })

  it('lookupEan returns all visible targets with legacy fields from first', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 304,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour'), flavour('f2', 'b1', 'Flavour Two')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f2', 'Edition Two')],
        eans: [
          {
            code: '4444444444444',
            flavourId: null,
            editionId: 'e1',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '4444444444444',
            flavourId: null,
            editionId: 'e2',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
          {
            code: '4444444444444',
            flavourId: 'f1',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-03T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('4444444444444')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(3)
    // Deterministic order (backend parity): created_at ASC first, so the earliest
    // edition target wins even though a flavour target exists.
    expect(lookup?.targets[0].editionId).toBe('e1')
    expect(lookup?.targets[1].editionId).toBe('e2')
    expect(lookup?.targets[2].flavourId).toBe('f1')
    // Legacy fields mirror the first target.
    expect(lookup?.editionId).toBe('e1')
  })

  it('sorts targets by createdAt before target kind (backend parity)', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 313,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e-late', 'f1', 'Edition Late')],
        eans: [
          // Flavour target created earlier than the edition target.
          {
            code: '9111111111111',
            flavourId: 'f1',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '9111111111111',
            flavourId: null,
            editionId: 'e-late',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('9111111111111')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(2)
    // createdAt ASC decides first: the flavour target is first despite being a flavour.
    expect(lookup?.targets[0].flavourId).toBe('f1')
    expect(lookup?.targets[1].editionId).toBe('e-late')
    // Legacy fields mirror the first target (from targets[0]).
    expect(lookup?.flavourId).toBe('f1')
    expect(lookup?.editionId).toBeNull()
  })

  it('sorts same-createdAt flavour target before edition target', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 314,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour One'), flavour('f-z', 'b1', 'Flavour Z')],
        editions: [edition('e-a', 'f1', 'Edition A')],
        eans: [
          // Same createdAt: flavour target before edition target regardless of ids.
          {
            code: '9222222222222',
            flavourId: null,
            editionId: 'e-a',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-05T00:00:00Z',
          },
          {
            code: '9222222222222',
            flavourId: 'f-z',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-05T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('9222222222222')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(2)
    // Same createdAt: flavour target first even though 'f-z' > 'e-a'.
    expect(lookup?.targets[0].flavourId).toBe('f-z')
    expect(lookup?.targets[1].editionId).toBe('e-a')
    // Legacy fields mirror the first target.
    expect(lookup?.flavourId).toBe('f-z')
  })

  it('pending ATTACH_EAN adds a target to lookupEan', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 305,
        brands: [brand('b1', 'Attach Brand')],
        flavours: [flavour('f1', 'b1', 'Attach Flavour')],
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2')],
        eans: [
          {
            code: '5555555555555',
            flavourId: null,
            editionId: 'e1',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-attach',
      type: 'ATTACH_EAN',
      payload: { code: '5555555555555', editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })

    const lookup = await store.lookupEan('5555555555555')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(2)
    // createdAt ASC decides first: the stored target (01-01) precedes the pending one (01-04).
    expect(lookup?.targets[0].editionId).toBe('e1')
    expect(lookup?.targets[1].editionId).toBe('e2')
  })

  it('pending REASSIGN_EAN replaces all targets with single target', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 306,
        brands: [brand('b1', 'Reassign Brand')],
        flavours: [flavour('f1', 'b1', 'Reassign Flavour')],
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2')],
        eans: [
          {
            code: '6666666666666',
            flavourId: null,
            editionId: 'e1',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '6666666666666',
            flavourId: null,
            editionId: 'e2',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
        ],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-reassign',
      type: 'REASSIGN_EAN',
      payload: { code: '6666666666666', editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-03T00:00:00Z',
    })

    const lookup = await store.lookupEan('6666666666666')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.editionId).toBe('e1')
  })

  it('pending ATTACH_EAN adds code to edition eans overlay', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 307,
        editions: [edition('e1', 'f1', 'E1', { eans: ['1111111111111'] })],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-overlay-add',
      type: 'ATTACH_EAN',
      payload: { code: '2222222222222', editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })

    const loadedEdition = await store.getEdition('e1')
    expect(loadedEdition?.eans).toContain('1111111111111')
    expect(loadedEdition?.eans).toContain('2222222222222')
  })

  it('pending REASSIGN_EAN removes code from other editions eans overlay', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 308,
        editions: [
          edition('e1', 'f1', 'E1', { eans: ['3333333333333'] }),
          edition('e2', 'f1', 'E2', { eans: [] }),
        ],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-overlay-reassign',
      type: 'REASSIGN_EAN',
      payload: { code: '3333333333333', editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-05T00:00:00Z',
    })

    const e1 = await store.getEdition('e1')
    expect(e1?.eans).not.toContain('3333333333333')

    const e2 = await store.getEdition('e2')
    expect(e2?.eans).toContain('3333333333333')
  })

  it('lookupEan canonicalizes merged edition targets and dedupes', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 309,
        brands: [brand('b1', 'Dedupe Brand')],
        flavours: [flavour('f1', 'b1', 'Dedupe Flavour')],
        editions: [
          edition('e-alias', 'f1', 'Alias', { mergedIntoId: 'e-canonical' }),
          edition('e-canonical', 'f1', 'Canonical'),
        ],
        eans: [
          {
            code: '7777777777777',
            flavourId: null,
            editionId: 'e-alias',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '7777777777777',
            flavourId: null,
            editionId: 'e-canonical',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('7777777777777')
    expect(lookup).not.toBeNull()
    // Both targets canonicalize to e-canonical and dedupe to one.
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.editionId).toBe('e-canonical')
  })

  it('lookupEan filters targets whose edition is deleted', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 310,
        brands: [brand('b1', 'Deleted Edition Brand')],
        flavours: [flavour('f1', 'b1', 'Deleted Edition Flavour')],
        editions: [
          edition('e-active', 'f1', 'Active'),
          edition('e-deleted', 'f1', 'Deleted', { deleted: true }),
        ],
        eans: [
          {
            code: '8888888888888',
            flavourId: null,
            editionId: 'e-active',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '8888888888888',
            flavourId: null,
            editionId: 'e-deleted',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('8888888888888')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.editionId).toBe('e-active')
  })

  it('lookupEan filters targets with deleted brand/flavour ancestors (IDB)', async () => {
    // Mirrors backend CatalogIntegrationTest.eanLookupFiltersTargetsWithDeletedAncestors:
    // one valid flavour target plus a flavour target under a deleted brand, an
    // edition target under a deleted flavour, and an edition target under a
    // deleted brand. Only the valid target survives.
    await store.applySyncResponse(
      baseResponse({
        cursor: 315,
        brands: [
          brand('b-valid', 'Valid Brand'),
          {
            ...brand('b-deleted-brand', 'Deleted Brand'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          brand('b-flavour', 'Flavour Brand'),
          {
            ...brand('b-edition', 'Edition Brand'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
        ],
        flavours: [
          flavour('f-valid', 'b-valid', 'Original'),
          flavour('f-deleted-brand', 'b-deleted-brand', 'Original'),
          {
            ...flavour('f-deleted', 'b-flavour', 'Original'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          flavour('f-edition', 'b-edition', 'Original'),
        ],
        editions: [
          edition('e-deleted-flavour', 'f-deleted', '250ml'),
          edition('e-deleted-brand', 'f-edition', '250ml'),
        ],
        eans: [
          {
            code: '4006381333931',
            flavourId: 'f-valid',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '4006381333931',
            flavourId: 'f-deleted-brand',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
          {
            code: '4006381333931',
            flavourId: null,
            editionId: 'e-deleted-flavour',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-03T00:00:00Z',
          },
          {
            code: '4006381333931',
            flavourId: null,
            editionId: 'e-deleted-brand',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-04T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await store.lookupEan('4006381333931')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.flavourId).toBe('f-valid')
    expect(lookup?.targets[0].flavourId).toBe('f-valid')
  })

  it('lookupEan returns null when every target has a deleted ancestor (IDB)', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 316,
        brands: [
          {
            ...brand('b-deleted', 'Deleted Brand'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          brand('b-active', 'Active Brand'),
        ],
        flavours: [
          flavour('f-deleted-brand', 'b-deleted', 'Original'),
          {
            ...flavour('f-deleted', 'b-active', 'Original'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          flavour('f-edition', 'b-deleted', 'Original'),
        ],
        editions: [
          edition('e-deleted-flavour', 'f-deleted', '250ml'),
          edition('e-deleted-brand', 'f-edition', '250ml'),
        ],
        eans: [
          {
            code: '1000000000001',
            flavourId: 'f-deleted-brand',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '1000000000002',
            flavourId: null,
            editionId: 'e-deleted-flavour',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '1000000000003',
            flavourId: null,
            editionId: 'e-deleted-brand',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    // Each code has exactly one target, and every target's ancestor is deleted.
    expect(await store.lookupEan('1000000000001')).toBeNull()
    expect(await store.lookupEan('1000000000002')).toBeNull()
    expect(await store.lookupEan('1000000000003')).toBeNull()
  })

  it('lookupEan filters targets with deleted brand/flavour ancestors (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 317,
        brands: [
          brand('b-valid', 'Valid Brand'),
          {
            ...brand('b-deleted-brand', 'Deleted Brand'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          brand('b-flavour', 'Flavour Brand'),
          {
            ...brand('b-edition', 'Edition Brand'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
        ],
        flavours: [
          flavour('f-valid', 'b-valid', 'Original'),
          flavour('f-deleted-brand', 'b-deleted-brand', 'Original'),
          {
            ...flavour('f-deleted', 'b-flavour', 'Original'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          flavour('f-edition', 'b-edition', 'Original'),
        ],
        editions: [
          edition('e-deleted-flavour', 'f-deleted', '250ml'),
          edition('e-deleted-brand', 'f-edition', '250ml'),
        ],
        eans: [
          {
            code: '4006381333931',
            flavourId: 'f-valid',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '4006381333931',
            flavourId: 'f-deleted-brand',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-02T00:00:00Z',
          },
          {
            code: '4006381333931',
            flavourId: null,
            editionId: 'e-deleted-flavour',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-03T00:00:00Z',
          },
          {
            code: '4006381333931',
            flavourId: null,
            editionId: 'e-deleted-brand',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-04T00:00:00Z',
          },
        ],
      }),
    )

    const lookup = await memStore.lookupEan('4006381333931')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.flavourId).toBe('f-valid')

    memStore.close()
  })

  it('lookupEan returns null when every target has a deleted ancestor (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 318,
        brands: [
          {
            ...brand('b-deleted', 'Deleted Brand'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          brand('b-active', 'Active Brand'),
        ],
        flavours: [
          flavour('f-deleted-brand', 'b-deleted', 'Original'),
          {
            ...flavour('f-deleted', 'b-active', 'Original'),
            deleted: true,
            deletedAt: '2026-01-02T00:00:00Z',
          },
          flavour('f-edition', 'b-deleted', 'Original'),
        ],
        editions: [
          edition('e-deleted-flavour', 'f-deleted', '250ml'),
          edition('e-deleted-brand', 'f-edition', '250ml'),
        ],
        eans: [
          {
            code: '1000000000001',
            flavourId: 'f-deleted-brand',
            editionId: null,
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '1000000000002',
            flavourId: null,
            editionId: 'e-deleted-flavour',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
          {
            code: '1000000000003',
            flavourId: null,
            editionId: 'e-deleted-brand',
            source: 'OURS',
            createdBy: 'u1',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    )

    expect(await memStore.lookupEan('1000000000001')).toBeNull()
    expect(await memStore.lookupEan('1000000000002')).toBeNull()
    expect(await memStore.lookupEan('1000000000003')).toBeNull()

    memStore.close()
  })

  it('pending CREATE_BRAND + CREATE_FLAVOUR chain stays visible in memory lookupEan', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })

    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-brand',
      type: 'CREATE_BRAND',
      payload: { localId: 'local-b-mem', name: 'Pending Memory Brand' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-flavour-chain',
      type: 'CREATE_FLAVOUR',
      payload: {
        localId: 'local-f-mem-chain',
        name: 'Chained Memory Flavour',
        brandId: 'local-b-mem',
      },
      status: 'pending',
      createdAt: '2026-01-05T00:00:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-attach-chain',
      type: 'ATTACH_EAN',
      payload: { code: '5555555555557', flavourId: 'local-f-mem-chain' },
      status: 'pending',
      createdAt: '2026-01-06T00:00:00Z',
    })

    const lookup = await memStore.lookupEan('5555555555557')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.flavourId).toBe('local-f-mem-chain')
    expect(lookup?.flavour?.name).toBe('Chained Memory Flavour')
    expect(lookup?.flavour?.brandName).toBe('Pending Memory Brand')

    memStore.close()
  })

  it('pending ADD_EDITION_PHOTO does not affect eans overlay', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 311,
        editions: [edition('e1', 'f1', 'E1', { eans: ['9999999999999'] })],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-photo',
      type: 'ADD_EDITION_PHOTO',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-03T00:00:00Z',
    })

    const loadedEdition = await store.getEdition('e1')
    expect(loadedEdition?.eans).toEqual(['9999999999999'])
  })

  it('synthetic pending-only EAN with targets works', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 312,
        brands: [brand('b1', 'Synthetic Brand')],
        flavours: [flavour('f1', 'b1', 'Synthetic Flavour')],
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2')],
      }),
    )

    // No stored eans; only pending ATTACH_EAN records.
    await store.putOutboxItem({
      clientMutationId: 'mut-synthetic-1',
      type: 'ATTACH_EAN',
      payload: { code: '0000000000000', editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-synthetic-2',
      type: 'ATTACH_EAN',
      payload: { code: '0000000000000', editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-05T00:00:00Z',
    })

    const lookup = await store.lookupEan('0000000000000')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(2)
    expect(lookup?.editionId).toBe('e1')
  })

  it('pending CREATE_FLAVOUR and CREATE_EDITION_FIND targets are kept in lookupEan', async () => {
    // Seed a brand so the pending flavour can reference it.
    await store.applySyncResponse(
      baseResponse({
        cursor: 320,
        brands: [brand('b1', 'Brand One')],
      }),
    )

    // Pending CREATE_FLAVOUR under existing brand b1.
    await store.putOutboxItem({
      clientMutationId: 'mut-flavour',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f', name: 'Pending Flavour', brandId: 'b1' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })

    // Pending CREATE_EDITION_FIND with STANDARD edition type.
    await store.putOutboxItem({
      clientMutationId: 'mut-edition-find',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e',
        flavourId: 'local-f',
        name: '',
        editionType: 'STANDARD',
      },
      status: 'pending',
      createdAt: '2026-01-05T00:00:00Z',
    })

    // Pending ATTACH_EAN for both the flavour and the edition.
    await store.putOutboxItem({
      clientMutationId: 'mut-attach-flavour',
      type: 'ATTACH_EAN',
      payload: { code: '4444444444444', flavourId: 'local-f' },
      status: 'pending',
      createdAt: '2026-01-06T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-attach-edition',
      type: 'ATTACH_EAN',
      payload: { code: '4444444444444', editionId: 'local-e' },
      status: 'pending',
      createdAt: '2026-01-07T00:00:00Z',
    })

    const lookup = await store.lookupEan('4444444444444')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(2)

    // Flavour target (createdAt 01-06 comes before edition target 01-07).
    const flavourTarget = lookup?.targets.find((t) => t.flavourId === 'local-f')
    expect(flavourTarget).toBeDefined()
    expect(flavourTarget?.flavour).not.toBeNull()
    expect(flavourTarget?.flavour?.name).toBe('Pending Flavour')
    expect(flavourTarget?.flavour?.brandName).toBe('Brand One')

    // Edition target.
    const editionTarget = lookup?.targets.find((t) => t.editionId === 'local-e')
    expect(editionTarget).toBeDefined()
    expect(editionTarget?.edition).not.toBeNull()
    expect(editionTarget?.edition?.flavourId).toBe('local-f')
    expect(editionTarget?.edition?.name).toBe('')
    expect(editionTarget?.edition?.brandName).toBe('Brand One')
    expect(editionTarget?.edition?.flavourName).toBe('Pending Flavour')
  })

  it('pending CREATE_BRAND + CREATE_FLAVOUR chain works in lookupEan', async () => {
    // Pending CREATE_BRAND.
    await store.putOutboxItem({
      clientMutationId: 'mut-brand',
      type: 'CREATE_BRAND',
      payload: { localId: 'local-b', name: 'Pending Brand' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })

    // Pending CREATE_FLAVOUR under pending brand.
    await store.putOutboxItem({
      clientMutationId: 'mut-flavour-chain',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f-chain', name: 'Chained Flavour', brandId: 'local-b' },
      status: 'pending',
      createdAt: '2026-01-05T00:00:00Z',
    })

    // Pending ATTACH_EAN for the flavour.
    await store.putOutboxItem({
      clientMutationId: 'mut-attach-chain',
      type: 'ATTACH_EAN',
      payload: { code: '5555555555556', flavourId: 'local-f-chain' },
      status: 'pending',
      createdAt: '2026-01-06T00:00:00Z',
    })

    const lookup = await store.lookupEan('5555555555556')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.flavourId).toBe('local-f-chain')
    expect(lookup?.flavour).not.toBeNull()
    expect(lookup?.flavour?.name).toBe('Chained Flavour')
    expect(lookup?.flavour?.brandName).toBe('Pending Brand')
  })

  it('memory-only store keeps pending targets in lookupEan', async () => {
    // Create a memory-only store (indexedDBFactory: null).
    const memStore = await openCatalogueStore({ indexedDBFactory: null })

    // Seed a brand.
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 321,
        brands: [brand('b1', 'Memory Brand')],
      }),
    )

    // Pending CREATE_FLAVOUR.
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-flavour',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f-mem', name: 'Memory Flavour', brandId: 'b1' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })

    // Pending ATTACH_EAN.
    await memStore.putOutboxItem({
      clientMutationId: 'mut-mem-attach',
      type: 'ATTACH_EAN',
      payload: { code: '6666666666667', flavourId: 'local-f-mem' },
      status: 'pending',
      createdAt: '2026-01-05T00:00:00Z',
    })

    const lookup = await memStore.lookupEan('6666666666667')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(1)
    expect(lookup?.flavourId).toBe('local-f-mem')
    expect(lookup?.flavour).not.toBeNull()
    expect(lookup?.flavour?.name).toBe('Memory Flavour')

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // Pending EAN overlay order: sequence beats clientMutationId key order
  // -------------------------------------------------------------------------

  it('lookupEan applies pending EAN records in sequence order, not key order (IDB)', async () => {
    await store.applySyncResponse(
      baseResponse({
        cursor: 400,
        brands: [brand('b1', 'Order Brand')],
        flavours: [flavour('f1', 'b1', 'Order Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    // Insert the lexicographically-first id first, so both IDB key order and
    // insertion order put the attach before the reassign. Sequence order is
    // the only correct order: reassign (seq 1) first, then attach (seq 2).
    // createdAt is also reversed, so it cannot rescue a wrong comparator.
    await store.putOutboxItem({
      clientMutationId: 'aaa',
      type: 'ATTACH_EAN',
      payload: { code: '1234567890123', editionId: 'e2' },
      status: 'pending',
      sequence: 2,
      createdAt: '2026-01-01T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'zzz',
      type: 'REASSIGN_EAN',
      payload: { code: '1234567890123', editionId: 'e1' },
      status: 'pending',
      sequence: 1,
      createdAt: '2026-01-02T00:00:00Z',
    })

    const lookup = await store.lookupEan('1234567890123')
    expect(lookup).not.toBeNull()
    // Key order would apply attach then reassign, dropping e2 and leaving
    // only e1. Sequence order keeps both targets.
    expect(lookup?.targets).toHaveLength(2)
    expect(lookup?.targets.map((t) => t.editionId).sort()).toEqual(['e1', 'e2'])
  })

  it('lookupEan applies pending EAN records in sequence order, not insertion order (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 401,
        brands: [brand('b1', 'Order Brand')],
        flavours: [flavour('f1', 'b1', 'Order Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    // Same trap as the IDB test: the seq-2 attach is inserted (and keyed)
    // first, so insertion/key order would drop e2.
    await memStore.putOutboxItem({
      clientMutationId: 'aaa',
      type: 'ATTACH_EAN',
      payload: { code: '1234567890123', editionId: 'e2' },
      status: 'pending',
      sequence: 2,
      createdAt: '2026-01-01T00:00:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'zzz',
      type: 'REASSIGN_EAN',
      payload: { code: '1234567890123', editionId: 'e1' },
      status: 'pending',
      sequence: 1,
      createdAt: '2026-01-02T00:00:00Z',
    })

    const lookup = await memStore.lookupEan('1234567890123')
    expect(lookup).not.toBeNull()
    expect(lookup?.targets).toHaveLength(2)
    expect(lookup?.targets.map((t) => t.editionId).sort()).toEqual(['e1', 'e2'])

    memStore.close()
  })

  it('edition eans overlay applies pending records in sequence order, not key order (IDB)', async () => {
    // e1 already carries stored code B; code A is only pending. The seq-1
    // reassign moves A to e2, then the seq-2 attach adds A to e1, so in
    // sequence order e1 ends with both A and B and e2 with A. In key order
    // the attach would run first and the reassign would then remove A from
    // e1 (its target is e2), dropping A.
    await store.applySyncResponse(
      baseResponse({
        cursor: 402,
        brands: [brand('b1', 'Overlay Brand')],
        flavours: [flavour('f1', 'b1', 'Overlay Flavour')],
        editions: [
          edition('e1', 'f1', 'Edition One', { eans: ['4000000000002'] }),
          edition('e2', 'f1', 'Edition Two', { eans: [] }),
        ],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'aaa',
      type: 'ATTACH_EAN',
      payload: { code: '4000000000001', editionId: 'e1' },
      status: 'pending',
      sequence: 2,
      createdAt: '2026-01-01T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'zzz',
      type: 'REASSIGN_EAN',
      payload: { code: '4000000000001', editionId: 'e2' },
      status: 'pending',
      sequence: 1,
      createdAt: '2026-01-02T00:00:00Z',
    })

    const e1 = await store.getEdition('e1')
    expect(e1?.eans).toContain('4000000000001')
    expect(e1?.eans).toContain('4000000000002')

    const e2 = await store.getEdition('e2')
    expect(e2?.eans).toContain('4000000000001')

    const listed = await store.listEditions()
    expect(listed.find((e) => e.id === 'e1')?.eans).toContain('4000000000001')
    expect(listed.find((e) => e.id === 'e1')?.eans).toContain('4000000000002')
    expect(listed.find((e) => e.id === 'e2')?.eans).toContain('4000000000001')
  })

  it('edition eans overlay applies pending records in sequence order, not insertion order (memory)', async () => {
    const memStore = await openCatalogueStore({ indexedDBFactory: null })
    await memStore.applySyncResponse(
      baseResponse({
        cursor: 403,
        brands: [brand('b1', 'Overlay Brand')],
        flavours: [flavour('f1', 'b1', 'Overlay Flavour')],
        editions: [
          edition('e1', 'f1', 'Edition One', { eans: ['4000000000002'] }),
          edition('e2', 'f1', 'Edition Two', { eans: [] }),
        ],
      }),
    )

    await memStore.putOutboxItem({
      clientMutationId: 'aaa',
      type: 'ATTACH_EAN',
      payload: { code: '4000000000001', editionId: 'e1' },
      status: 'pending',
      sequence: 2,
      createdAt: '2026-01-01T00:00:00Z',
    })
    await memStore.putOutboxItem({
      clientMutationId: 'zzz',
      type: 'REASSIGN_EAN',
      payload: { code: '4000000000001', editionId: 'e2' },
      status: 'pending',
      sequence: 1,
      createdAt: '2026-01-02T00:00:00Z',
    })

    const e1 = await memStore.getEdition('e1')
    expect(e1?.eans).toContain('4000000000001')
    expect(e1?.eans).toContain('4000000000002')

    const e2 = await memStore.getEdition('e2')
    expect(e2?.eans).toContain('4000000000001')

    const listed = await memStore.listEditions()
    expect(listed.find((e) => e.id === 'e1')?.eans).toContain('4000000000001')
    expect(listed.find((e) => e.id === 'e1')?.eans).toContain('4000000000002')
    expect(listed.find((e) => e.id === 'e2')?.eans).toContain('4000000000001')

    memStore.close()
  })

  // -------------------------------------------------------------------------
  // DB v1 -> v2 migration (E11-S5)
  // -------------------------------------------------------------------------

  it('migrates flat v1 eans records into grouped form and resets the cursor', async () => {
    const dbName = uniqueDbName('migration-eans')

    // Build a v1 database with the old flat eans shape.
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
        if (!db.objectStoreNames.contains('brands'))
          db.createObjectStore('brands', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('flavours'))
          db.createObjectStore('flavours', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('editions'))
          db.createObjectStore('editions', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('collection'))
          db.createObjectStore('collection', { keyPath: 'editionId' })
        // v1 flat eans store.
        db.createObjectStore('eans', { keyPath: 'code' })
        if (!db.objectStoreNames.contains('outbox'))
          db.createObjectStore('outbox', { keyPath: 'clientMutationId' })
      }
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['eans', 'meta', 'outbox'], 'readwrite')
        // Flat v1 records (one row per code; the store's keyPath is `code`).
        tx.objectStore('eans').put({
          code: '1234567890123',
          flavourId: null,
          editionId: 'e1',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00Z',
        })
        tx.objectStore('meta').put({
          key: 'sync',
          cursor: 77,
          serverTime: '2026-01-03T00:00:00Z',
          lastSyncedAt: '2026-01-03T00:00:00Z',
          userId: 'u1',
          schemaVersion: 1,
        })
        tx.objectStore('outbox').put({
          clientMutationId: 'mut-keep-me',
          type: 'ATTACH_EAN',
          payload: { code: '1234567890123', editionId: 'e1' },
          status: 'pending',
          createdAt: '2026-01-04T00:00:00Z',
        })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error ?? new Error('v1 setup failed'))
      }
      request.onerror = () => reject(request.error ?? new Error('open v1 failed'))
    })

    // Reopen through the store: version 2 triggers the migration.
    const migrated = await openCatalogueStore({ name: dbName })

    // Cursor reset to null; userId and lastSyncedAt preserved.
    const meta = await migrated.getMeta()
    expect(meta.cursor).toBeNull()
    expect(meta.userId).toBe('u1')
    expect(meta.lastSyncedAt).toBe('2026-01-03T00:00:00Z')

    // The outbox record survived the migration.
    const outbox = await migrated.listOutboxItems()
    expect(outbox).toHaveLength(1)
    expect(outbox[0].clientMutationId).toBe('mut-keep-me')

    // Verify the raw stored records: `lookupEan` filters targets whose
    // flavour/edition catalogue rows are missing (none seeded here), so the
    // migration itself must be checked by reading the eans and meta stores.
    const raw = await new Promise<{ eans: unknown[]; metaCursor: unknown }>((resolve, reject) => {
      const openReq = indexedDB.open(dbName)
      openReq.onerror = () => reject(openReq.error ?? new Error('open for verify failed'))
      openReq.onsuccess = () => {
        const db = openReq.result
        const tx = db.transaction(['eans', 'meta'], 'readonly')
        const eansReq = tx.objectStore('eans').getAll()
        const metaReq = tx.objectStore('meta').get('sync')
        let eansResult: unknown[] = []
        let metaResult: unknown = undefined
        eansReq.onsuccess = () => {
          eansResult = eansReq.result as unknown[]
        }
        metaReq.onsuccess = () => {
          metaResult = metaReq.result
        }
        tx.oncomplete = () => {
          db.close()
          resolve({ eans: eansResult, metaCursor: (metaResult as { cursor?: unknown })?.cursor })
        }
        tx.onerror = () => reject(tx.error ?? new Error('verify transaction failed'))
      }
    })

    // The flat row was rewritten into exactly one grouped record preserving values.
    expect(raw.eans).toHaveLength(1)
    const group = raw.eans[0] as { code: string; targets?: unknown[] }
    expect(group.code).toBe('1234567890123')
    expect(Array.isArray(group.targets)).toBe(true)
    expect(group.targets).toHaveLength(1)
    expect(group.targets?.[0]).toEqual({
      code: '1234567890123',
      flavourId: null,
      editionId: 'e1',
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
    })

    // The stored meta record has the cursor reset to null.
    expect(raw.metaCursor).toBeNull()

    migrated.close()
    await deleteDatabase(dbName)
  })

  it('migration keeps already-grouped records intact', async () => {
    const dbName = uniqueDbName('migration-grouped')

    // Build a database at version 1 whose eans store already holds grouped
    // values (defensive read path must not double-wrap them).
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
        db.createObjectStore('eans', { keyPath: 'code' })
      }
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['eans'], 'readwrite')
        tx.objectStore('eans').put({
          code: '5555555555555',
          targets: [
            {
              code: '5555555555555',
              flavourId: null,
              editionId: 'e1',
              source: 'OURS',
              createdBy: 'u1',
              createdAt: '2026-01-01T00:00:00Z',
            },
          ],
        })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error ?? new Error('grouped setup failed'))
      }
      request.onerror = () => reject(request.error ?? new Error('open v1 grouped failed'))
    })

    const migrated = await openCatalogueStore({ name: dbName })

    // Verify the raw stored record stays grouped exactly as written: no
    // double-wrapping and no field loss. `lookupEan` cannot be used here
    // because it filters targets whose edition catalogue row is missing.
    const raw = await new Promise<unknown[]>((resolve, reject) => {
      const openReq = indexedDB.open(dbName)
      openReq.onerror = () => reject(openReq.error ?? new Error('open for verify failed'))
      openReq.onsuccess = () => {
        const db = openReq.result
        const tx = db.transaction(['eans'], 'readonly')
        const eansReq = tx.objectStore('eans').getAll()
        let result: unknown[] = []
        eansReq.onsuccess = () => {
          result = eansReq.result as unknown[]
        }
        tx.oncomplete = () => {
          db.close()
          resolve(result)
        }
        tx.onerror = () => reject(tx.error ?? new Error('verify transaction failed'))
      }
    })

    expect(raw).toHaveLength(1)
    expect(raw[0]).toEqual({
      code: '5555555555555',
      targets: [
        {
          code: '5555555555555',
          flavourId: null,
          editionId: 'e1',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
    })

    migrated.close()
    await deleteDatabase(dbName)
  })

  it('retries the v1 -> v2 eans migration after the first migration transaction aborts', async () => {
    const dbName = uniqueDbName('migration-retry')

    // Build a v1 database with a flat eans record and a non-null cursor.
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        db.createObjectStore('brands', { keyPath: 'id' })
        db.createObjectStore('flavours', { keyPath: 'id' })
        db.createObjectStore('editions', { keyPath: 'id' })
        db.createObjectStore('eans', { keyPath: 'code' })
        db.createObjectStore('users', { keyPath: 'id' })
        db.createObjectStore('collection', { keyPath: 'editionId' })
        db.createObjectStore('wishlist', { keyPath: 'editionId' })
        db.createObjectStore('meta', { keyPath: 'key' })
        db.createObjectStore('outbox', { keyPath: 'clientMutationId' })
      }
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['brands', 'flavours', 'editions', 'eans', 'meta'], 'readwrite')
        tx.objectStore('brands').put(brand('b1', 'Retry Brand'))
        tx.objectStore('flavours').put(flavour('f1', 'b1', 'Retry Flavour'))
        tx.objectStore('editions').put({
          ...edition('e1', 'f1', 'Retry Edition'),
          brandName: 'Retry Brand',
          flavourName: 'Retry Flavour',
          searchText: 'retry brand retry flavour retry edition',
        })
        tx.objectStore('eans').put({
          code: '1234567890123',
          flavourId: null,
          editionId: 'e1',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00Z',
        })
        tx.objectStore('meta').put({
          key: 'sync',
          cursor: 77,
          serverTime: '2026-01-03T00:00:00Z',
          lastSyncedAt: '2026-01-03T00:00:00Z',
          userId: 'u1',
          schemaVersion: 1,
        })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error ?? new Error('v1 retry setup failed'))
      }
      request.onerror = () => reject(request.error ?? new Error('open v1 retry failed'))
    })

    // Force the first post-open migration transaction (readwrite on
    // ['eans', 'meta']) to abort, simulating a failed migration after the
    // database version has already committed to 2. The open must fall back
    // to a memory-only store and leave the flat records and cursor untouched.
    const proto = IDBDatabase.prototype as unknown as {
      transaction: (...args: never[]) => IDBTransaction
    }
    const originalTransaction = proto.transaction
    let abortArmed = true
    proto.transaction = function (this: IDBDatabase, ...args: never[]): IDBTransaction {
      const tx = originalTransaction.apply(this, args)
      const storeNames: unknown = args[0]
      if (
        abortArmed &&
        args[1] === 'readwrite' &&
        Array.isArray(storeNames) &&
        storeNames.includes('eans') &&
        storeNames.includes('meta')
      ) {
        abortArmed = false
        queueMicrotask(() => {
          try {
            tx.abort()
          } catch {
            // Transaction may already be done.
          }
        })
      }
      return tx
    }
    let first: CatalogueStore
    try {
      first = await openCatalogueStore({ name: dbName })
    } finally {
      proto.transaction = originalTransaction
    }
    expect(first.memoryOnly).toBe(true)
    first.close()

    // The aborted migration left the flat record and the cursor in place.
    const before = await new Promise<{ eans: unknown[]; meta: unknown[] }>((resolve, reject) => {
      const openReq = indexedDB.open(dbName)
      openReq.onerror = () => reject(openReq.error ?? new Error('open for retry verify failed'))
      openReq.onsuccess = () => {
        const db = openReq.result
        const tx = db.transaction(['eans', 'meta'], 'readonly')
        const eansReq = tx.objectStore('eans').getAll()
        const metaReq = tx.objectStore('meta').getAll()
        let eansResult: unknown[] = []
        let metaResult: unknown[] = []
        eansReq.onsuccess = () => {
          eansResult = eansReq.result as unknown[]
        }
        metaReq.onsuccess = () => {
          metaResult = metaReq.result as unknown[]
        }
        tx.oncomplete = () => {
          db.close()
          resolve({ eans: eansResult, meta: metaResult })
        }
        tx.onerror = () => reject(tx.error ?? new Error('retry verify transaction failed'))
      }
    })
    expect(before.eans).toHaveLength(1)
    expect((before.eans[0] as { targets?: unknown }).targets).toBeUndefined()
    expect(
      (before.meta.find((m) => (m as { key?: string }).key === 'sync') as { cursor?: unknown })
        ?.cursor,
    ).toBe(77)
    expect(before.meta.some((m) => (m as { key?: string }).key === 'eansMigrated')).toBe(false)

    // Reopen: the database is already version 2, but the legacy flat record
    // (and missing marker) must trigger the migration again.
    const migrated = await openCatalogueStore({ name: dbName })
    expect(migrated.memoryOnly).toBe(false)

    const meta = await migrated.getMeta()
    expect(meta.cursor).toBeNull()
    expect(meta.userId).toBe('u1')

    // The migrated group is usable through lookupEan.
    const lookup = await migrated.lookupEan('1234567890123')
    expect(lookup).not.toBeNull()
    expect(lookup?.editionId).toBe('e1')
    expect(lookup?.edition?.name).toBe('Retry Edition')

    // The marker was written by the successful retry.
    const after = await new Promise<{ eans: unknown[]; meta: unknown[] }>((resolve, reject) => {
      const openReq = indexedDB.open(dbName)
      openReq.onerror = () => reject(openReq.error ?? new Error('open for retry verify failed'))
      openReq.onsuccess = () => {
        const db = openReq.result
        const tx = db.transaction(['eans', 'meta'], 'readonly')
        const eansReq = tx.objectStore('eans').getAll()
        const metaReq = tx.objectStore('meta').getAll()
        let eansResult: unknown[] = []
        let metaResult: unknown[] = []
        eansReq.onsuccess = () => {
          eansResult = eansReq.result as unknown[]
        }
        metaReq.onsuccess = () => {
          metaResult = metaReq.result as unknown[]
        }
        tx.oncomplete = () => {
          db.close()
          resolve({ eans: eansResult, meta: metaResult })
        }
        tx.onerror = () => reject(tx.error ?? new Error('retry verify transaction failed'))
      }
    })
    expect(after.eans).toHaveLength(1)
    expect(after.eans[0]).toEqual({
      code: '1234567890123',
      targets: [
        {
          code: '1234567890123',
          flavourId: null,
          editionId: 'e1',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
    })
    expect(after.meta.some((m) => (m as { key?: string }).key === 'eansMigrated')).toBe(true)

    migrated.close()
    await deleteDatabase(dbName)
  })
})
