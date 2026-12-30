import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import { openCatalogueStore } from './CatalogueStore'
import type { SyncCatalogResponse } from './schema'
import {
  isCatalogueSynced,
  isLocalCatalogueSynced,
  readLocalBrands,
  readLocalBrand,
  readLocalFlavour,
  readLocalEdition,
  readLocalCollection,
} from './localCatalog'

// ---------------------------------------------------------------------------
// Test helpers (same as CatalogueStore.test.ts)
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('localCatalog adapters', () => {
  it('isCatalogueSynced returns false before sync and true after apply', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })

    await expect(isLocalCatalogueSynced(store)).resolves.toBe(false)
    const metaBefore = await store.getMeta()
    expect(isCatalogueSynced(metaBefore)).toBe(false)

    await store.applySyncResponse(baseResponse({ cursor: 1 }))

    await expect(isLocalCatalogueSynced(store)).resolves.toBe(true)
    const metaAfter = await store.getMeta()
    expect(isCatalogueSynced(metaAfter)).toBe(true)

    store.close()
  })

  it('readLocalBrands returns brands with correct counts', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 10,
        brands: [brand('b1', 'Brand One'), brand('b2', 'Brand Two')],
        flavours: [flavour('f1', 'b1', 'Flav 1'), flavour('f2', 'b1', 'Flav 2')],
        editions: [
          edition('e1', 'f1', 'Edition 1'),
          edition('e2', 'f1', 'Edition 2'),
          edition('e3', 'f2', 'Edition 3'),
        ],
        myFinds: [find('e1'), find('e2')],
      }),
    )

    const brands = await readLocalBrands(store)
    expect(brands).toHaveLength(2)

    const b1 = brands.find((b) => b.id === 'b1')
    expect(b1?.flavourCount).toBe(2)
    expect(b1?.editionCount).toBe(3)
    expect(b1?.ownedEditionCount).toBe(2)

    const b2 = brands.find((b) => b.id === 'b2')
    expect(b2?.flavourCount).toBe(0)
    expect(b2?.editionCount).toBe(0)
    expect(b2?.ownedEditionCount).toBe(0)

    // Synced rows carry no pending marker; the adapter normalizes it to false.
    expect(b1?.pending).toBe(false)
    expect(b2?.pending).toBe(false)

    store.close()
  })

  it('readLocalBrands preserves pending true for a pending brand overlay', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 180,
        brands: [brand('b1', 'Brand One')],
        flavours: [flavour('f1', 'b1', 'Flav 1')],
        editions: [edition('e1', 'f1', 'Edition 1')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-brand-pending',
      type: 'CREATE_BRAND',
      payload: { localId: 'local-b2', name: 'Offline Brand' },
      status: 'pending',
      createdAt: '2026-01-09T00:00:00Z',
    })

    const brands = await readLocalBrands(store)
    expect(brands).toHaveLength(2)

    const synced = brands.find((b) => b.id === 'b1')
    expect(synced?.pending).toBe(false)

    const pendingBrand = brands.find((b) => b.id === 'local-b2')
    expect(pendingBrand?.name).toBe('Offline Brand')
    expect(pendingBrand?.pending).toBe(true)

    store.close()
  })

  it('readLocalBrand returns detail with flavours and counts', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 20,
        brands: [brand('b1', 'Test Brand')],
        flavours: [flavour('f1', 'b1', 'Flav A'), flavour('f2', 'b1', 'Flav B')],
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f2', 'E2')],
        myFinds: [find('e1')],
      }),
    )

    const detail = await readLocalBrand('b1', store)
    expect(detail).not.toBeNull()
    expect(detail?.name).toBe('Test Brand')
    expect(detail?.flavours).toHaveLength(2)

    const flavA = detail?.flavours.find((f) => f.id === 'f1')
    expect(flavA?.editionCount).toBe(1)
    expect(flavA?.ownedEditionCount).toBe(1)

    const flavB = detail?.flavours.find((f) => f.id === 'f2')
    expect(flavB?.editionCount).toBe(1)
    expect(flavB?.ownedEditionCount).toBe(0)

    expect(detail?.ownedEditionCount).toBe(1)

    const missing = await readLocalBrand('nonexistent', store)
    expect(missing).toBeNull()

    // Synced rows carry no pending marker; the adapter normalizes it to false.
    expect(flavA?.pending).toBe(false)
    expect(flavB?.pending).toBe(false)

    store.close()
  })

  it('readLocalBrand preserves pending true for a pending flavour overlay', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 190,
        brands: [brand('b1', 'Test Brand')],
        flavours: [flavour('f1', 'b1', 'Flav A')],
        editions: [edition('e1', 'f1', 'E1')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-flavour-pending',
      type: 'CREATE_FLAVOUR',
      payload: { localId: 'local-f2', brandId: 'b1', name: 'Offline Flavour' },
      status: 'pending',
      createdAt: '2026-01-10T00:00:00Z',
    })

    const detail = await readLocalBrand('b1', store)
    expect(detail).not.toBeNull()
    expect(detail?.flavours).toHaveLength(2)

    const synced = detail?.flavours.find((f) => f.id === 'f1')
    expect(synced?.pending).toBe(false)

    const pendingFlavour = detail?.flavours.find((f) => f.id === 'local-f2')
    expect(pendingFlavour?.name).toBe('Offline Flavour')
    expect(pendingFlavour?.pending).toBe(true)

    store.close()
  })

  it('readLocalFlavour returns detail with editions and owned flags', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 30,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e1', 'f1', 'Edition 1', { ownerCount: 2, discovererId: 'u1' }),
          edition('e2', 'f1', 'Edition 2'),
        ],
        myFinds: [find('e1')],
      }),
    )

    const detail = await readLocalFlavour('f1', store)
    expect(detail).not.toBeNull()
    expect(detail?.name).toBe('Flavour')
    expect(detail?.brandName).toBe('Brand')
    expect(detail?.editions).toHaveLength(2)
    expect(detail?.ownedEditionCount).toBe(1)

    const e1 = detail?.editions.find((e) => e.id === 'e1')
    expect(e1?.discovered).toBe(true)
    expect(e1?.owned).toBe(true)

    const e2 = detail?.editions.find((e) => e.id === 'e2')
    expect(e2?.discovered).toBe(false)
    expect(e2?.owned).toBe(false)

    const missing = await readLocalFlavour('nonexistent', store)
    expect(missing).toBeNull()

    // Synced rows carry no pending marker; the adapter normalizes it to false.
    expect(e1?.pending).toBe(false)
    expect(e2?.pending).toBe(false)

    store.close()
  })

  it('readLocalFlavour preserves pending true for a pending edition overlay', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 200,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition 1')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-edition-overlay',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e2', flavourId: 'f1', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-01-11T00:00:00Z',
    })

    const detail = await readLocalFlavour('f1', store)
    expect(detail).not.toBeNull()
    expect(detail?.editions).toHaveLength(2)

    const synced = detail?.editions.find((e) => e.id === 'e1')
    expect(synced?.pending).toBe(false)

    const pendingEdition = detail?.editions.find((e) => e.id === 'local-e2')
    expect(pendingEdition?.name).toBe('Offline Edition')
    expect(pendingEdition?.pending).toBe(true)

    store.close()
  })

  it('readLocalEdition returns full detail with derived points and myFind', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 40,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e1', 'f1', 'Edition', {
            ownerCount: 3,
            discovererId: 'u2',
            discovererName: 'Bob',
            titlePhotoId: 'photo-1',
            places: [
              {
                userId: 'u2',
                displayName: 'Bob',
                placeText: 'Berlin',
                placeCountry: 'Germany',
                foundAt: '2026-01-01T00:00:00Z',
              },
            ],
          }),
        ],
        users: [
          { id: 'u1', displayName: 'Alice', role: 'MEMBER', active: true, formerMember: false },
          { id: 'u2', displayName: 'Bob', role: 'MEMBER', active: true, formerMember: false },
        ],
        myFinds: [
          find('e1', {
            photoId: 'my-photo',
            discoveryBonus: 5,
            isDiscoverer: false,
            placeText: 'Munich',
            placeCountry: 'Germany',
          }),
        ],
      }),
    )

    const detail = await readLocalEdition('e1', store)
    expect(detail).not.toBeNull()
    expect(detail?.id).toBe('e1')
    expect(detail?.name).toBe('Edition')
    expect(detail?.brandName).toBe('Brand')
    expect(detail?.flavourName).toBe('Flavour')
    expect(detail?.ownerCount).toBe(3)
    expect(detail?.discovererId).toBe('u2')
    expect(detail?.discovererName).toBe('Bob')
    expect(detail?.titlePhotoId).toBe('photo-1')

    // Derived rarity: 3 owners, 2 active members -> localRarity(3, 2) = 1 + floor(4*(2-3)/(2-1)) = clamp to 1.
    expect(detail?.points?.rarity).toBe(1)
    expect(detail?.points?.ownerCount).toBe(3)
    expect(detail?.points?.activeMembers).toBe(2)
    expect(detail?.points?.discovererBonus).toBe(0)
    expect(detail?.points?.activeBonus).toBe(false)

    expect(detail?.myFind).not.toBeNull()
    expect(detail?.myFind?.id).toBe('find-e1')
    expect(detail?.myFind?.userId).toBe('u1')
    expect(detail?.myFind?.displayName).toBe('Alice')
    expect(detail?.myFind?.photoId).toBe('my-photo')
    expect(detail?.myFind?.placeText).toBe('Munich')

    expect(detail?.places ?? []).toHaveLength(1)
    expect(detail?.places?.[0]?.placeText).toBe('Berlin')

    expect(detail?.ownersUnavailable).toBe(true)
    expect(detail?.owners).toEqual([])

    store.close()
  })

  it('readLocalEdition uses synced points when present', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 50,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e1', 'f1', 'Edition', {
            ownerCount: 2,
            points: {
              rarity: 4,
              ownerCount: 2,
              activeMembers: 5,
              discovererBonus: 10,
              activeBonus: true,
            },
          }),
        ],
        users: [
          { id: 'u1', displayName: 'Alice', role: 'MEMBER', active: true, formerMember: false },
        ],
      }),
    )

    const detail = await readLocalEdition('e1', store)
    expect(detail?.points?.rarity).toBe(4)
    expect(detail?.points?.discovererBonus).toBe(10)
    expect(detail?.points?.activeBonus).toBe(true)

    store.close()
  })

  it('readLocalEdition resolves merged edition to canonical', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 60,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-alias', 'f1', 'Alias', {
            mergedIntoId: 'e-canonical',
            canonicalId: 'e-canonical',
          }),
          edition('e-canonical', 'f1', 'Canonical'),
        ],
      }),
    )

    const detail = await readLocalEdition('e-alias', store)
    expect(detail).not.toBeNull()
    expect(detail?.id).toBe('e-canonical')
    expect(detail?.name).toBe('Canonical')

    store.close()
  })

  it('readLocalEdition returns null for deleted edition', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 70,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e1', 'f1', 'Deleted', { deleted: true, deletedAt: '2026-01-02T00:00:00Z' }),
        ],
      }),
    )

    const detail = await readLocalEdition('e1', store)
    expect(detail).toBeNull()

    store.close()
  })

  it('readLocalCollection returns items with pending and deleted flags', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 80,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Active')],
        myFinds: [find('e1', { effectiveFoundAt: '2026-01-03T00:00:00Z' })],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-find-pending',
      type: 'CREATE_FIND',
      payload: { localId: 'local-find-1', editionId: 'e3' },
      status: 'pending',
      scanTime: '2026-01-04T00:00:00Z',
      createdAt: '2026-01-04T00:00:00Z',
    })

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(1)

    // Sorted by effectiveFoundAt desc.
    expect(items[0].editionId).toBe('e1')
    expect(items[0].pending).toBe(false)
    expect(items[0].deleted).toBe(false)

    store.close()
  })

  it('readLocalCollection includes pending CREATE_EDITION synthetic edition', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 90,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-ed',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e1', flavourId: 'f1', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-01-05T00:00:00Z',
    })

    await store.putOutboxItem({
      clientMutationId: 'mut-find-local',
      type: 'CREATE_FIND',
      payload: { localId: 'local-find-1', editionId: 'local-e1' },
      status: 'pending',
      scanTime: '2026-01-05T00:01:00Z',
      createdAt: '2026-01-05T00:01:00Z',
    })

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(1)
    expect(items[0].editionId).toBe('local-e1')
    expect(items[0].editionName).toBe('Offline Edition')
    expect(items[0].pending).toBe(true)
    expect(items[0].deleted).toBe(false) // Synthetic edition is not deleted.

    store.close()
  })

  it('readLocalCollection canonicalizes alias finds and dedupes to earliest', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 120,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-alias', 'f1', 'Alias', {
            mergedIntoId: 'e-canonical',
            canonicalId: 'e-canonical',
          }),
          edition('e-canonical', 'f1', 'Canonical'),
        ],
        myFinds: [
          find('e-alias', { effectiveFoundAt: '2026-01-02T00:00:00Z' }),
          find('e-canonical', { effectiveFoundAt: '2026-01-01T00:00:00Z' }),
        ],
      }),
    )

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(1)
    // Canonical edition id, not the alias.
    expect(items[0].editionId).toBe('e-canonical')
    expect(items[0].editionName).toBe('Canonical')
    // Earliest find kept (2026-01-01 from e-canonical, not 2026-01-02 from alias).
    expect(items[0].effectiveFoundAt).toBe('2026-01-01T00:00:00Z')

    store.close()
  })

  it('readLocalCollection skips finds whose canonical edition is deleted', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 130,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e-canonical', 'f1', 'Canonical', { deleted: true })],
        myFinds: [find('e-canonical')],
      }),
    )

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(0)

    store.close()
  })

  it('readLocalCollection keeps pending find with pending true', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 140,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Active')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-find-pending-e1',
      type: 'CREATE_FIND',
      payload: { localId: 'local-find-1', editionId: 'e1' },
      status: 'pending',
      scanTime: '2026-01-07T00:00:00Z',
      createdAt: '2026-01-07T00:00:00Z',
    })

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(1)
    expect(items[0].editionId).toBe('e1')
    expect(items[0].pending).toBe(true)
    expect(items[0].deleted).toBe(false)

    store.close()
  })

  it('readLocalCollection preserves sort order by effectiveFoundAt desc', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 150,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e1', 'f1', 'Edition 1'),
          edition('e2', 'f1', 'Edition 2'),
          edition('e3', 'f1', 'Edition 3'),
        ],
        myFinds: [
          find('e1', { effectiveFoundAt: '2026-01-01T00:00:00Z' }),
          find('e2', { effectiveFoundAt: '2026-01-03T00:00:00Z' }),
          find('e3', { effectiveFoundAt: '2026-01-02T00:00:00Z' }),
        ],
      }),
    )

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(3)
    // Newest first: e2 (Jan 3), e3 (Jan 2), e1 (Jan 1).
    expect(items[0].editionId).toBe('e2')
    expect(items[1].editionId).toBe('e3')
    expect(items[2].editionId).toBe('e1')

    store.close()
  })

  it('readLocalEdition returns myFindPending true for pending find', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 100,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-find-pending-ed',
      type: 'CREATE_FIND',
      payload: { localId: 'local-find-1', editionId: 'e1' },
      status: 'pending',
      scanTime: '2026-01-06T00:00:00Z',
      createdAt: '2026-01-06T00:00:00Z',
    })

    const detail = await readLocalEdition('e1', store)
    expect(detail).not.toBeNull()
    expect(detail?.myFind).not.toBeNull()
    expect(detail?.myFindPending).toBe(true)

    store.close()
  })

  it('readLocalEdition returns editionPending true for a pending CREATE_EDITION overlay', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 160,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-edition-pending',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e1', flavourId: 'f1', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-01-08T00:00:00Z',
    })

    const detail = await readLocalEdition('local-e1', store)
    expect(detail).not.toBeNull()
    expect(detail?.id).toBe('local-e1')
    expect(detail?.editionPending).toBe(true)

    store.close()
  })

  it('readLocalEdition returns editionPending false for a synced edition', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 170,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition')],
      }),
    )

    const detail = await readLocalEdition('e1', store)
    expect(detail).not.toBeNull()
    // Synced rows have no pending flag; the adapter normalizes it to false.
    expect(detail?.editionPending).toBe(false)

    store.close()
  })

  it('readLocalEdition maps editionType STANDARD and defaults missing to SPECIAL', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    // Legacy row without the field (simulates old cached rows written before E11-S3).
    const legacyRaw = {
      id: 'e-legacy',
      flavourId: 'f1',
      name: 'Legacy Edition',
      normalizedName: 'legacy edition',
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      mergedIntoId: null,
      deleted: false,
      deletedAt: null,
      canonicalId: 'e-legacy',
      eans: [],
      ownerCount: 0,
      discovererId: null,
      discovererName: null,
      titlePhotoId: null,
      places: [],
    } as unknown as SyncCatalogResponse['editions'][number]

    await store.applySyncResponse(
      baseResponse({
        cursor: 210,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-std', 'f1', 'Standard Edition', { editionType: 'STANDARD' }),
          legacyRaw,
        ],
      }),
    )

    const std = await readLocalEdition('e-std', store)
    expect(std?.editionType).toBe('STANDARD')

    const legacy = await readLocalEdition('e-legacy', store)
    expect(legacy?.editionType).toBe('SPECIAL')

    store.close()
  })

  it('readLocalFlavour maps editionType STANDARD and defaults missing to SPECIAL', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    const legacyRaw = {
      id: 'e-legacy',
      flavourId: 'f1',
      name: 'Legacy Edition',
      normalizedName: 'legacy edition',
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      mergedIntoId: null,
      deleted: false,
      deletedAt: null,
      canonicalId: 'e-legacy',
      eans: [],
      ownerCount: 0,
      discovererId: null,
      discovererName: null,
      titlePhotoId: null,
      places: [],
    } as unknown as SyncCatalogResponse['editions'][number]

    await store.applySyncResponse(
      baseResponse({
        cursor: 220,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-std', 'f1', 'Standard Edition', { editionType: 'STANDARD' }),
          legacyRaw,
        ],
      }),
    )

    const detail = await readLocalFlavour('f1', store)
    expect(detail).not.toBeNull()

    const std = detail?.editions.find((e) => e.id === 'e-std')
    expect(std?.editionType).toBe('STANDARD')

    const legacy = detail?.editions.find((e) => e.id === 'e-legacy')
    expect(legacy?.editionType).toBe('SPECIAL')

    store.close()
  })

  it('readLocalCollection maps editionType STANDARD and defaults missing to SPECIAL', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    const legacyRaw = {
      id: 'e-legacy',
      flavourId: 'f1',
      name: 'Legacy Edition',
      normalizedName: 'legacy edition',
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      mergedIntoId: null,
      deleted: false,
      deletedAt: null,
      canonicalId: 'e-legacy',
      eans: [],
      ownerCount: 0,
      discovererId: null,
      discovererName: null,
      titlePhotoId: null,
      places: [],
    } as unknown as SyncCatalogResponse['editions'][number]

    await store.applySyncResponse(
      baseResponse({
        cursor: 230,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-std', 'f1', 'Standard Edition', { editionType: 'STANDARD' }),
          legacyRaw,
        ],
        myFinds: [find('e-std'), find('e-legacy')],
      }),
    )

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(2)

    const std = items.find((i) => i.editionId === 'e-std')
    expect(std?.editionType).toBe('STANDARD')

    const legacy = items.find((i) => i.editionId === 'e-legacy')
    expect(legacy?.editionType).toBe('SPECIAL')

    store.close()
  })

  it('readLocalCollection maps pending CREATE_EDITION_FIND editionType STANDARD', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(baseResponse({ cursor: 240 }))

    await store.putOutboxItem({
      clientMutationId: 'mut-create-edition-find-std',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e1',
        flavourId: 'f1',
        name: 'Offline Standard',
        editionType: 'STANDARD',
      },
      status: 'pending',
      scanTime: '2026-01-12T00:00:00Z',
      createdAt: '2026-01-12T00:00:00Z',
    })

    const items = await readLocalCollection(store)
    expect(items).toHaveLength(1)
    expect(items[0].editionId).toBe('local-e1')
    expect(items[0].pending).toBe(true)
    expect(items[0].editionType).toBe('STANDARD')

    store.close()
  })

  it('readLocalFlavour maps pending CREATE_EDITION_FIND editionType STANDARD', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 250,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-edition-find-std-flavour',
      type: 'CREATE_EDITION_FIND',
      payload: {
        localId: 'local-e1',
        flavourId: 'f1',
        name: 'Offline Standard',
        editionType: 'STANDARD',
      },
      status: 'pending',
      scanTime: '2026-01-13T00:00:00Z',
      createdAt: '2026-01-13T00:00:00Z',
    })

    const detail = await readLocalFlavour('f1', store)
    expect(detail).not.toBeNull()

    const pendingEdition = detail?.editions.find((e) => e.id === 'local-e1')
    expect(pendingEdition?.pending).toBe(true)
    expect(pendingEdition?.editionType).toBe('STANDARD')

    store.close()
  })

  it('readLocalBrands works in IDB mode', async () => {
    const dbName = uniqueDbName('test-local-brands')
    localStorage.removeItem(`scanister.dataEpoch:${dbName}`)
    const store = await openCatalogueStore({ name: dbName })

    try {
      await store.applySyncResponse(
        baseResponse({
          cursor: 110,
          brands: [brand('b1', 'IDB Brand')],
          flavours: [flavour('f1', 'b1', 'Flavour')],
          editions: [edition('e1', 'f1', 'Edition')],
          myFinds: [find('e1')],
        }),
      )

      const brands = await readLocalBrands(store)
      expect(brands).toHaveLength(1)
      expect(brands[0].name).toBe('IDB Brand')
      expect(brands[0].editionCount).toBe(1)
      expect(brands[0].ownedEditionCount).toBe(1)
    } finally {
      store.close()
      await deleteDatabase(dbName)
      localStorage.removeItem(`scanister.dataEpoch:${dbName}`)
    }
  })
})
