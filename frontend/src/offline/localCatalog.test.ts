import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import type { WishlistItem } from '../api/wishlist'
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
  readLocalWishlist,
  applyPendingWishlistOverlay,
  isEditionWished,
  editionWishState,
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

/** A wishlist item as delivered by the sync response (loosely typed there). */
function wishlistItem(editionId: string, overrides: Record<string, unknown> = {}): unknown {
  return { editionId, createdAt: '2026-01-01T00:00:00Z', ...overrides }
}

/** A server wishlist item for the online overlay helper. */
function serverWishlistItem(
  editionId: string,
  overrides: Partial<WishlistItem> = {},
): WishlistItem {
  return {
    editionId,
    editionType: 'SPECIAL',
    editionName: `Name ${editionId}`,
    brandId: 'b1',
    brandName: 'Brand',
    flavourId: 'f1',
    flavourName: 'Flavour',
    titlePhotoId: null,
    discovererId: null,
    discovererName: null,
    ownerCount: 0,
    owners: [],
    places: [],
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

    // Each flavour carries its edition summaries (E12-S1), with owned flags
    // matching the flavour counts above.
    expect(flavA?.editions).toHaveLength(1)
    const flavAEdition = flavA?.editions?.find((e) => e.id === 'e1')
    expect(flavAEdition?.flavourId).toBe('f1')
    expect(flavAEdition?.name).toBe('E1')
    expect(flavAEdition?.owned).toBe(true)
    expect(flavAEdition?.discovered).toBe(false)
    expect(flavAEdition?.editionType).toBe('SPECIAL')
    expect(flavAEdition?.pending).toBe(false)

    expect(flavB?.editions).toHaveLength(1)
    const flavBEdition = flavB?.editions?.find((e) => e.id === 'e2')
    expect(flavBEdition?.flavourId).toBe('f2')
    expect(flavBEdition?.owned).toBe(false)
    expect(flavBEdition?.pending).toBe(false)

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
    expect(pendingFlavour?.editions).toEqual([])

    store.close()
  })

  it('readLocalBrand includes per-flavour editions with editionType and pending flags', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 210,
        brands: [brand('b1', 'Test Brand')],
        flavours: [flavour('f1', 'b1', 'Flav A')],
        editions: [
          edition('e-std', 'f1', 'Standard Edition', {
            editionType: 'STANDARD',
            ownerCount: 2,
            discovererId: 'u1',
          }),
          edition('e-special', 'f1', 'Special Edition'),
        ],
        myFinds: [find('e-std')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-edition-brand-pending',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e2', flavourId: 'f1', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-01-11T00:00:00Z',
    })

    const detail = await readLocalBrand('b1', store)
    expect(detail).not.toBeNull()
    const flavA = detail?.flavours.find((f) => f.id === 'f1')
    expect(flavA?.editionCount).toBe(3)
    expect(flavA?.ownedEditionCount).toBe(1)
    expect(flavA?.editions).toHaveLength(3)

    const std = flavA?.editions?.find((e) => e.id === 'e-std')
    expect(std?.editionType).toBe('STANDARD')
    expect(std?.owned).toBe(true)
    expect(std?.discovered).toBe(true)
    expect(std?.pending).toBe(false)

    const special = flavA?.editions?.find((e) => e.id === 'e-special')
    expect(special?.editionType).toBe('SPECIAL')
    expect(special?.owned).toBe(false)
    expect(special?.pending).toBe(false)

    const pendingEdition = flavA?.editions?.find((e) => e.id === 'local-e2')
    expect(pendingEdition?.name).toBe('Offline Edition')
    expect(pendingEdition?.editionType).toBe('SPECIAL')
    expect(pendingEdition?.owned).toBe(false)
    expect(pendingEdition?.pending).toBe(true)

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

  it('pending CREATE_EDITION_FIND yields owned true in readLocalBrand and readLocalFlavour', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 285,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Synced Edition')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-edition-find-owned',
      type: 'CREATE_EDITION_FIND',
      payload: { localId: 'local-e1', flavourId: 'f1', name: 'Offline Edition Find' },
      status: 'pending',
      scanTime: '2026-01-14T00:00:00Z',
      createdAt: '2026-01-14T00:00:00Z',
    })

    const brandDetail = await readLocalBrand('b1', store)
    expect(brandDetail).not.toBeNull()
    expect(brandDetail?.ownedEditionCount).toBe(1)
    const flav = brandDetail?.flavours.find((f) => f.id === 'f1')
    expect(flav?.editionCount).toBe(2)
    expect(flav?.ownedEditionCount).toBe(1)
    expect(flav?.editions?.find((e) => e.id === 'e1')?.owned).toBe(false)
    const pendingInBrand = flav?.editions?.find((e) => e.id === 'local-e1')
    expect(pendingInBrand?.name).toBe('Offline Edition Find')
    expect(pendingInBrand?.pending).toBe(true)
    expect(pendingInBrand?.owned).toBe(true)

    const flavourDetail = await readLocalFlavour('f1', store)
    expect(flavourDetail).not.toBeNull()
    expect(flavourDetail?.editions).toHaveLength(2)
    expect(flavourDetail?.ownedEditionCount).toBe(1)
    expect(flavourDetail?.editions.find((e) => e.id === 'e1')?.owned).toBe(false)
    const pendingInFlavour = flavourDetail?.editions.find((e) => e.id === 'local-e1')
    expect(pendingInFlavour?.pending).toBe(true)
    expect(pendingInFlavour?.owned).toBe(true)

    store.close()
  })

  it('pending CREATE_EDITION plus pending CREATE_FIND yields owned true in readLocalBrand and readLocalFlavour', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 286,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Synced Edition')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-create-edition-owned',
      type: 'CREATE_EDITION',
      payload: { localId: 'local-e2', flavourId: 'f1', name: 'Offline Edition' },
      status: 'pending',
      createdAt: '2026-01-15T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-find-local-e2',
      type: 'CREATE_FIND',
      payload: { localId: 'local-find-e2', editionId: 'local-e2' },
      status: 'pending',
      scanTime: '2026-01-15T00:01:00Z',
      createdAt: '2026-01-15T00:01:00Z',
    })

    const brandDetail = await readLocalBrand('b1', store)
    expect(brandDetail).not.toBeNull()
    expect(brandDetail?.ownedEditionCount).toBe(1)
    const flav = brandDetail?.flavours.find((f) => f.id === 'f1')
    expect(flav?.editionCount).toBe(2)
    expect(flav?.ownedEditionCount).toBe(1)
    expect(flav?.editions?.find((e) => e.id === 'e1')?.owned).toBe(false)
    const pendingInBrand = flav?.editions?.find((e) => e.id === 'local-e2')
    expect(pendingInBrand?.pending).toBe(true)
    expect(pendingInBrand?.owned).toBe(true)

    const flavourDetail = await readLocalFlavour('f1', store)
    expect(flavourDetail).not.toBeNull()
    expect(flavourDetail?.editions).toHaveLength(2)
    expect(flavourDetail?.ownedEditionCount).toBe(1)
    const pendingInFlavour = flavourDetail?.editions.find((e) => e.id === 'local-e2')
    expect(pendingInFlavour?.pending).toBe(true)
    expect(pendingInFlavour?.owned).toBe(true)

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

  // -------------------------------------------------------------------------
  // Wishlist read adapters (E5-S3)
  // -------------------------------------------------------------------------

  it('readLocalWishlist maps stored items to edition data', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 260,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e1', 'f1', 'Edition One', {
            ownerCount: 2,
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
        wishlist: [wishlistItem('e1', { createdAt: '2026-01-05T00:00:00Z' })],
      }),
    )

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(1)
    expect(items[0].editionId).toBe('e1')
    expect(items[0].editionName).toBe('Edition One')
    expect(items[0].brandName).toBe('Brand')
    expect(items[0].flavourName).toBe('Flavour')
    expect(items[0].editionType).toBe('SPECIAL')
    expect(items[0].titlePhotoId).toBe('photo-1')
    expect(items[0].discovererName).toBe('Bob')
    expect(items[0].ownerCount).toBe(2)
    // Offline limitation: owner names are not synced, so owners stays empty.
    expect(items[0].owners).toEqual([])
    expect(items[0].places).toHaveLength(1)
    expect(items[0].places[0].placeText).toBe('Berlin')
    expect(items[0].createdAt).toBe('2026-01-05T00:00:00Z')
    expect(items[0].pending).toBeUndefined()

    store.close()
  })

  it('readLocalWishlist defaults missing editionType to SPECIAL', async () => {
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
        cursor: 261,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-std', 'f1', 'Standard Edition', { editionType: 'STANDARD' }),
          legacyRaw,
        ],
        wishlist: [wishlistItem('e-std'), wishlistItem('e-legacy')],
      }),
    )

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(2)
    expect(items.find((i) => i.editionId === 'e-std')?.editionType).toBe('STANDARD')
    expect(items.find((i) => i.editionId === 'e-legacy')?.editionType).toBe('SPECIAL')

    store.close()
  })

  it('readLocalWishlist hides items whose canonical edition is deleted', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 262,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e-gone', 'f1', 'Gone', { deleted: true })],
        wishlist: [wishlistItem('e-gone')],
      }),
    )

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(0)

    store.close()
  })

  it('readLocalWishlist canonicalizes merged aliases and dedupes to earliest createdAt', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 263,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-alias', 'f1', 'Alias', {
            mergedIntoId: 'e-canonical',
            canonicalId: 'e-canonical',
          }),
          edition('e-canonical', 'f1', 'Canonical'),
        ],
        wishlist: [
          wishlistItem('e-alias', { createdAt: '2026-01-03T00:00:00Z' }),
          wishlistItem('e-canonical', { createdAt: '2026-01-02T00:00:00Z' }),
        ],
      }),
    )

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(1)
    // Canonical id, not the alias; earliest createdAt kept.
    expect(items[0].editionId).toBe('e-canonical')
    expect(items[0].editionName).toBe('Canonical')
    expect(items[0].createdAt).toBe('2026-01-02T00:00:00Z')

    store.close()
  })

  it('readLocalWishlist sorts by createdAt desc then editionId asc', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 264,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2'), edition('e3', 'f1', 'E3')],
        wishlist: [
          wishlistItem('e1', { createdAt: '2026-01-01T00:00:00Z' }),
          wishlistItem('e2', { createdAt: '2026-01-03T00:00:00Z' }),
          wishlistItem('e3', { createdAt: '2026-01-03T00:00:00Z' }),
        ],
      }),
    )

    const items = await readLocalWishlist(store)
    expect(items.map((i) => i.editionId)).toEqual(['e2', 'e3', 'e1'])

    store.close()
  })

  it('readLocalWishlist applies pending WISHLIST_ADD as a pending overlay', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 265,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-add',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-06T00:00:00Z',
    })

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(1)
    expect(items[0].editionId).toBe('e2')
    expect(items[0].editionName).toBe('Edition Two')
    expect(items[0].pending).toBe(true)

    store.close()
  })

  it('readLocalWishlist pending add for an already-wished edition marks pending without duplicate', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 266,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One')],
        wishlist: [wishlistItem('e1', { createdAt: '2026-01-04T00:00:00Z' })],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-add-dup',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-07T00:00:00Z',
    })

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(1)
    expect(items[0].editionId).toBe('e1')
    // Original createdAt kept; the pending marker reflects the queued add.
    expect(items[0].createdAt).toBe('2026-01-04T00:00:00Z')
    expect(items[0].pending).toBe(true)

    store.close()
  })

  it('readLocalWishlist applies pending WISHLIST_REMOVE and removes the entry', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 267,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
        wishlist: [wishlistItem('e1'), wishlistItem('e2')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-remove',
      type: 'WISHLIST_REMOVE',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-08T00:00:00Z',
    })

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(1)
    expect(items[0].editionId).toBe('e2')

    store.close()
  })

  it('readLocalWishlist pending remove also removes a merged alias entry', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 268,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [
          edition('e-alias', 'f1', 'Alias', {
            mergedIntoId: 'e-canonical',
            canonicalId: 'e-canonical',
          }),
          edition('e-canonical', 'f1', 'Canonical'),
        ],
        // Stored under the alias id; resolves to the canonical edition.
        wishlist: [wishlistItem('e-alias')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-remove-canonical',
      type: 'WISHLIST_REMOVE',
      payload: { editionId: 'e-canonical' },
      status: 'pending',
      createdAt: '2026-01-09T00:00:00Z',
    })

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(0)

    store.close()
  })

  it('readLocalWishlist applies pending mutations in sequence order (add then remove)', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 269,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    // Add e1 first, then remove it again: the later mutation wins.
    await store.putOutboxItem({
      clientMutationId: 'mut-wish-add-then-remove',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e1' },
      status: 'pending',
      sequence: 1,
      createdAt: '2026-01-10T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-wish-remove-then-add',
      type: 'WISHLIST_REMOVE',
      payload: { editionId: 'e1' },
      status: 'pending',
      sequence: 2,
      createdAt: '2026-01-10T00:01:00Z',
    })

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(0)

    store.close()
  })

  it('readLocalWishlist overlays failed and sending records too', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 270,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-sending',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e1' },
      status: 'sending',
      createdAt: '2026-01-11T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-wish-failed',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e2' },
      status: 'failed',
      createdAt: '2026-01-12T00:00:00Z',
    })

    const items = await readLocalWishlist(store)
    expect(items.map((i) => i.editionId).sort()).toEqual(['e1', 'e2'])
    expect(items.every((i) => i.pending === true)).toBe(true)

    store.close()
  })

  it('readLocalWishlist ignores pending adds for editions not in the local catalogue', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 271,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-add-unknown',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e-not-local' },
      status: 'pending',
      createdAt: '2026-01-13T00:00:00Z',
    })

    const items = await readLocalWishlist(store)
    expect(items).toHaveLength(0)

    store.close()
  })

  it('applyPendingWishlistOverlay overlays server items with pending mutations', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 272,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-overlay-remove',
      type: 'WISHLIST_REMOVE',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-14T00:00:00Z',
    })
    await store.putOutboxItem({
      clientMutationId: 'mut-overlay-add',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-15T00:00:00Z',
    })

    const serverItems = [
      serverWishlistItem('e1', { createdAt: '2026-01-02T00:00:00Z' }),
      serverWishlistItem('e3', { editionName: 'Server Only', createdAt: '2026-01-01T00:00:00Z' }),
    ]

    const items = await applyPendingWishlistOverlay(serverItems, store)
    // e1 removed by the pending mutation; e3 kept from the server list even
    // though its edition is not in the local catalogue (server is authoritative);
    // e2 added as a pending overlay.
    expect(items).toHaveLength(2)
    const ids = items.map((i) => i.editionId)
    expect(ids).toContain('e3')
    expect(ids).toContain('e2')
    expect(ids).not.toContain('e1')

    const e2 = items.find((i) => i.editionId === 'e2')
    expect(e2?.pending).toBe(true)
    expect(e2?.editionName).toBe('Edition Two')

    // Server items carry no pending marker.
    const e3 = items.find((i) => i.editionId === 'e3')
    expect(e3?.pending).toBeUndefined()
    expect(e3?.editionName).toBe('Server Only')

    store.close()
  })

  it('applyPendingWishlistOverlay keeps a server item when a pending add duplicates it', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 273,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-overlay-dup-add',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-16T00:00:00Z',
    })

    const serverItems = [
      serverWishlistItem('e1', { editionName: 'Server Name', createdAt: '2026-01-05T00:00:00Z' }),
    ]

    const items = await applyPendingWishlistOverlay(serverItems, store)
    expect(items).toHaveLength(1)
    // The server item wins; no duplicate, but marked pending so the next toggle
    // queues through outbox instead of calling the API directly.
    expect(items[0].editionName).toBe('Server Name')
    expect(items[0].pending).toBe(true)

    store.close()
  })

  it('isEditionWished checks the server list online', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 274,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    const serverItems = [serverWishlistItem('e1')]
    await expect(isEditionWished('e1', serverItems, store)).resolves.toBe(true)
    await expect(isEditionWished('e2', serverItems, store)).resolves.toBe(false)

    store.close()
  })

  it('isEditionWished resolves merge aliases against the server list', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 275,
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

    // Server list carries the alias id; asking for the canonical id matches.
    const serverItems = [serverWishlistItem('e-alias')]
    await expect(isEditionWished('e-canonical', serverItems, store)).resolves.toBe(true)
    // And vice versa: asking for the alias matches the canonical entry.
    await expect(isEditionWished('e-alias', serverItems, store)).resolves.toBe(true)

    store.close()
  })

  it('isEditionWished falls back to the local store with pending overlays', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 276,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    // Not wished yet.
    await expect(isEditionWished('e1', null, store)).resolves.toBe(false)

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-check-add',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-17T00:00:00Z',
    })

    // The pending overlay counts as wished.
    await expect(isEditionWished('e2', null, store)).resolves.toBe(true)
    await expect(isEditionWished('e1', null, store)).resolves.toBe(false)

    store.close()
  })

  it('readLocalWishlist works in IDB mode', async () => {
    const dbName = uniqueDbName('test-local-wishlist')
    localStorage.removeItem(`scanister.dataEpoch:${dbName}`)
    const store = await openCatalogueStore({ name: dbName })

    try {
      await store.applySyncResponse(
        baseResponse({
          cursor: 277,
          brands: [brand('b1', 'IDB Brand')],
          flavours: [flavour('f1', 'b1', 'Flavour')],
          editions: [edition('e1', 'f1', 'Edition')],
          wishlist: [wishlistItem('e1', { createdAt: '2026-01-18T00:00:00Z' })],
        }),
      )

      const items = await readLocalWishlist(store)
      expect(items).toHaveLength(1)
      expect(items[0].editionId).toBe('e1')
      expect(items[0].editionName).toBe('Edition')
      expect(items[0].createdAt).toBe('2026-01-18T00:00:00Z')

      await store.putOutboxItem({
        clientMutationId: 'mut-wish-idb-remove',
        type: 'WISHLIST_REMOVE',
        payload: { editionId: 'e1' },
        status: 'pending',
        createdAt: '2026-01-19T00:00:00Z',
      })

      const afterRemove = await readLocalWishlist(store)
      expect(afterRemove).toHaveLength(0)
    } finally {
      store.close()
      await deleteDatabase(dbName)
      localStorage.removeItem(`scanister.dataEpoch:${dbName}`)
    }
  })

  it('editionWishState returns wished and pending flags from local store', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 278,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
        wishlist: [wishlistItem('e1', { createdAt: '2026-01-20T00:00:00Z' })],
      }),
    )

    // e1 is wished, not pending.
    const state1 = await editionWishState('e1', null, store)
    expect(state1).toEqual({ wished: true, pending: false })

    // e2 is not wished.
    const state2 = await editionWishState('e2', null, store)
    expect(state2).toEqual({ wished: false, pending: false })

    store.close()
  })

  it('editionWishState returns pending flag when outbox has pending add', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 279,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-state-add',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-21T00:00:00Z',
    })

    // e2 is wished and pending (from outbox overlay).
    const state = await editionWishState('e2', null, store)
    expect(state).toEqual({ wished: true, pending: true })

    store.close()
  })

  it('editionWishState applies pending overlay when serverItems provided', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 280,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One'), edition('e2', 'f1', 'Edition Two')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-state-remove',
      type: 'WISHLIST_REMOVE',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-22T00:00:00Z',
    })

    // Server says e1 is wished, but pending remove overlay hides it. The
    // pending mutation still counts so the next toggle queues through outbox.
    const serverItems = [serverWishlistItem('e1', { createdAt: '2026-01-19T00:00:00Z' })]
    const state = await editionWishState('e1', serverItems, store)
    expect(state).toEqual({ wished: false, pending: true })

    store.close()
  })

  it('editionWishState resolves merge aliases for pending adds', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 281,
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

    // Pending add for the alias id.
    await store.putOutboxItem({
      clientMutationId: 'mut-wish-state-alias-add',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e-alias' },
      status: 'pending',
      createdAt: '2026-01-23T00:00:00Z',
    })

    // Asking for the canonical id should find the pending add via alias resolution.
    const state = await editionWishState('e-canonical', null, store)
    expect(state).toEqual({ wished: true, pending: true })

    store.close()
  })

  it('readLocalWishlist sorts pending adds by record createdAt (newest first)', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 282,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'E1'), edition('e2', 'f1', 'E2'), edition('e3', 'f1', 'E3')],
        wishlist: [wishlistItem('e1', { createdAt: '2026-01-01T00:00:00Z' })],
      }),
    )

    // Pending add for e2 with a newer createdAt than the stored e1.
    await store.putOutboxItem({
      clientMutationId: 'mut-wish-sort-e2',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e2' },
      status: 'pending',
      createdAt: '2026-01-03T00:00:00Z',
    })

    // Pending add for e3 with an even newer createdAt.
    await store.putOutboxItem({
      clientMutationId: 'mut-wish-sort-e3',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e3' },
      status: 'pending',
      createdAt: '2026-01-04T00:00:00Z',
    })

    const items = await readLocalWishlist(store)
    // Newest first: e3 (Jan 4), e2 (Jan 3), e1 (Jan 1).
    expect(items.map((i) => i.editionId)).toEqual(['e3', 'e2', 'e1'])

    store.close()
  })

  it('editionWishState returns pending true for a pending remove (online path)', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 283,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-state-pending-remove',
      type: 'WISHLIST_REMOVE',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-24T00:00:00Z',
    })

    // Server says e1 is wished; pending remove hides it but still counts as pending.
    const serverItems = [serverWishlistItem('e1', { createdAt: '2026-01-20T00:00:00Z' })]
    const state = await editionWishState('e1', serverItems, store)
    expect(state).toEqual({ wished: false, pending: true })

    store.close()
  })

  it('editionWishState returns pending true for a duplicate add on already-wished item (online path)', async () => {
    const store = await openCatalogueStore({ indexedDBFactory: null })
    await store.applySyncResponse(
      baseResponse({
        cursor: 284,
        brands: [brand('b1', 'Brand')],
        flavours: [flavour('f1', 'b1', 'Flavour')],
        editions: [edition('e1', 'f1', 'Edition One')],
      }),
    )

    await store.putOutboxItem({
      clientMutationId: 'mut-wish-state-dup-add',
      type: 'WISHLIST_ADD',
      payload: { editionId: 'e1' },
      status: 'pending',
      createdAt: '2026-01-25T00:00:00Z',
    })

    // Server says e1 is wished; duplicate add marks it pending.
    const serverItems = [serverWishlistItem('e1', { createdAt: '2026-01-21T00:00:00Z' })]
    const state = await editionWishState('e1', serverItems, store)
    expect(state).toEqual({ wished: true, pending: true })

    store.close()
  })
})
