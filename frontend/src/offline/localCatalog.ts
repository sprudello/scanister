/**
 * Local catalogue read adapters (E2-S7): map the offline CatalogueStore into
 * the same DTO shapes the API returns, so screens can render identically online
 * and offline. All reads come from the local store; nothing is invented.
 */

import type {
  BrandDetail,
  BrandWithCounts,
  EditionDetail,
  EditionSummary,
  FlavourDetail,
  FlavourWithCounts,
} from '../api/catalog'
import type { CollectionItem } from '../api/collection'
import { localRarity } from '../search/SearchEngine'
import type { CatalogueStore } from './CatalogueStore'
import { getCatalogueStore } from './CatalogueStore'
import type { CatalogueMeta, StoredEdition, StoredFind } from './schema'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** A collection item as read locally; `pending` marks an unsent find overlay. */
export type LocalCollectionItem = CollectionItem & { pending?: boolean }

/** A brand with counts as read locally; `pending` marks an unsent outbox overlay. */
export type LocalBrandWithCounts = BrandWithCounts & { pending?: boolean }

/** A flavour (with counts) as read locally; `pending` marks an unsent outbox overlay. */
export type LocalFlavourSummary = FlavourWithCounts & { pending?: boolean }

/** An edition summary as read locally; `pending` marks an unsent outbox overlay. */
export type LocalEditionSummary = EditionSummary & { pending?: boolean }

/** A brand detail as read locally with offline-only flags on its flavours. */
export type LocalBrandDetail = Omit<BrandDetail, 'flavours'> & {
  flavours: LocalFlavourSummary[]
}

/** A flavour detail as read locally with offline-only flags on its editions. */
export type LocalFlavourDetail = Omit<FlavourDetail, 'editions'> & {
  editions: LocalEditionSummary[]
}

/** An edition detail as read locally with offline-only flags. */
export type LocalEditionDetail = EditionDetail & {
  /** True when the current user's find is a not-yet-sent outbox overlay. */
  myFindPending?: boolean
  /** True when owners exist but their list could not be synced (privacy). */
  ownersUnavailable?: boolean
  /** True when the edition itself is a not-yet-sent outbox overlay. */
  editionPending?: boolean
}

// ---------------------------------------------------------------------------
// Store resolution
// ---------------------------------------------------------------------------

const resolveStore = async (store?: CatalogueStore): Promise<CatalogueStore> =>
  store ?? (await getCatalogueStore())

// ---------------------------------------------------------------------------
// Sync state
// ---------------------------------------------------------------------------

/** True when the meta record shows a completed sync. */
export function isCatalogueSynced(meta: CatalogueMeta): boolean {
  return meta.lastSyncedAt !== null
}

/** True when the local catalogue has been synced at least once. */
export async function isLocalCatalogueSynced(store?: CatalogueStore): Promise<boolean> {
  const s = await resolveStore(store)
  const meta = await s.getMeta()
  return isCatalogueSynced(meta)
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Distinct set of edition ids the current user owns (from collection finds). */
function ownedEditionIds(finds: StoredFind[]): Set<string> {
  const ids = new Set<string>()
  for (const find of finds) {
    ids.add(find.editionId)
  }
  return ids
}

/** Count editions per flavour id from an edition list. */
function countByFlavour(editions: StoredEdition[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const edition of editions) {
    counts.set(edition.flavourId, (counts.get(edition.flavourId) ?? 0) + 1)
  }
  return counts
}

/** Count editions per brand id from an edition list and a flavour index. */
function countByBrand(
  editions: StoredEdition[],
  flavourIndex: Map<string, string>,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const edition of editions) {
    const brandId = flavourIndex.get(edition.flavourId)
    if (brandId !== undefined) {
      counts.set(brandId, (counts.get(brandId) ?? 0) + 1)
    }
  }
  return counts
}

/** Count owned editions per brand id from an owned-id set and a flavour index. */
function countOwnedByBrand(
  ownedIds: Set<string>,
  editions: StoredEdition[],
  flavourIndex: Map<string, string>,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const edition of editions) {
    if (!ownedIds.has(edition.id)) continue
    const brandId = flavourIndex.get(edition.flavourId)
    if (brandId !== undefined) {
      counts.set(brandId, (counts.get(brandId) ?? 0) + 1)
    }
  }
  return counts
}

/** Build a map from flavour id to brand id. */
function buildFlavourBrandIndex(
  flavours: Array<{ id: string; brandId: string }>,
): Map<string, string> {
  const index = new Map<string, string>()
  for (const flavour of flavours) {
    index.set(flavour.id, flavour.brandId)
  }
  return index
}

// ---------------------------------------------------------------------------
// Read adapters
// ---------------------------------------------------------------------------

/** Read all brands with counts (flavours, editions, owned editions). */
export async function readLocalBrands(store?: CatalogueStore): Promise<LocalBrandWithCounts[]> {
  const s = await resolveStore(store)
  const [brands, flavours, editions, collection] = await Promise.all([
    s.listBrands(),
    s.listFlavours(),
    s.listEditions(),
    s.listCollection(),
  ])

  const flavourIndex = buildFlavourBrandIndex(flavours)
  const ownedIds = ownedEditionIds(collection)

  const editionsPerBrand = countByBrand(editions, flavourIndex)
  const flavoursPerBrand = new Map<string, number>()
  for (const flavour of flavours) {
    flavoursPerBrand.set(flavour.brandId, (flavoursPerBrand.get(flavour.brandId) ?? 0) + 1)
  }
  const ownedPerBrand = countOwnedByBrand(ownedIds, editions, flavourIndex)

  return brands.map((brand) => ({
    ...brand,
    flavourCount: flavoursPerBrand.get(brand.id) ?? 0,
    editionCount: editionsPerBrand.get(brand.id) ?? 0,
    ownedEditionCount: ownedPerBrand.get(brand.id) ?? 0,
    // Preserve the pending overlay marker so online merges only re-add
    // not-yet-sent local rows (never server-deleted ghosts).
    pending: brand.pending === true,
  }))
}

/** Read one brand with its flavours and counts; null when the brand is absent. */
export async function readLocalBrand(
  brandId: string,
  store?: CatalogueStore,
): Promise<LocalBrandDetail | null> {
  const s = await resolveStore(store)
  const [brands, flavours, editions, collection] = await Promise.all([
    s.listBrands(),
    s.listFlavours(brandId),
    s.listEditions(),
    s.listCollection(),
  ])

  const brand = brands.find((b) => b.id === brandId)
  if (!brand) return null

  // Filter editions to those under this brand's flavours.
  const flavourIds = new Set(flavours.map((f) => f.id))
  const brandEditions = editions.filter((e) => flavourIds.has(e.flavourId))

  const ownedIds = ownedEditionIds(collection)
  const editionsPerFlavour = countByFlavour(brandEditions)
  const ownedPerFlavour = new Map<string, number>()
  for (const edition of brandEditions) {
    if (ownedIds.has(edition.id)) {
      ownedPerFlavour.set(edition.flavourId, (ownedPerFlavour.get(edition.flavourId) ?? 0) + 1)
    }
  }

  const totalOwned = brandEditions.filter((e) => ownedIds.has(e.id)).length

  return {
    ...brand,
    flavours: flavours.map((flavour) => ({
      ...flavour,
      editionCount: editionsPerFlavour.get(flavour.id) ?? 0,
      ownedEditionCount: ownedPerFlavour.get(flavour.id) ?? 0,
      // Preserve the pending overlay marker so online merges only re-add
      // not-yet-sent local rows (never server-deleted ghosts).
      pending: flavour.pending === true,
    })),
    ownedEditionCount: totalOwned,
  }
}

/** Read one flavour with its brand name and edition summaries; null when absent. */
export async function readLocalFlavour(
  flavourId: string,
  store?: CatalogueStore,
): Promise<LocalFlavourDetail | null> {
  const s = await resolveStore(store)
  const [flavour, brands, editions, collection] = await Promise.all([
    s.getFlavour(flavourId),
    s.listBrands(),
    s.listEditions(flavourId),
    s.listCollection(),
  ])

  if (!flavour || flavour.deleted) return null

  const brand = brands.find((b) => b.id === flavour.brandId)
  const ownedIds = ownedEditionIds(collection)

  const editionSummaries: LocalEditionSummary[] = editions.map((edition) => ({
    id: edition.id,
    flavourId: edition.flavourId,
    name: edition.name,
    normalizedName: edition.normalizedName,
    source: edition.source,
    createdBy: edition.createdBy,
    createdAt: edition.createdAt,
    updatedAt: edition.updatedAt,
    // E11-S3: old cached rows may lack the field; default to SPECIAL and
    // preserve STANDARD (pending overlays carry it on StoredEdition).
    editionType: edition.editionType ?? 'SPECIAL',
    titlePhotoId: edition.titlePhotoId,
    ownerCount: edition.ownerCount,
    discovererId: edition.discovererId,
    discovererName: edition.discovererName,
    discovered: Boolean(edition.discovererId || edition.ownerCount > 0),
    owned: ownedIds.has(edition.id),
    // Preserve the pending overlay marker so online merges only re-add
    // not-yet-sent local rows (never server-deleted ghosts).
    pending: edition.pending === true,
  }))

  const ownedEditionCount = editions.filter((e) => ownedIds.has(e.id)).length

  return {
    ...flavour,
    brandName: brand?.name ?? '',
    editions: editionSummaries,
    ownedEditionCount,
  }
}

/** Read one edition with full detail; null when absent, deleted or merged. */
export async function readLocalEdition(
  editionId: string,
  store?: CatalogueStore,
): Promise<LocalEditionDetail | null> {
  const s = await resolveStore(store)
  const canonicalId = await s.resolveCanonicalEditionId(editionId)

  // Read the edition first; bail out early when it is gone.
  const edition = await s.getEdition(canonicalId)
  if (!edition || edition.deleted || edition.mergedIntoId !== null) return null

  // Read everything else needed for the detail in parallel.
  const [flavours, brands, users, collection, meta] = await Promise.all([
    s.listFlavours(),
    s.listBrands(),
    s.listUsers(),
    s.listCollection(),
    s.getMeta(),
  ])

  const flavour = flavours.find((f) => f.id === edition.flavourId) ?? null
  const brand = flavour ? (brands.find((b) => b.id === flavour.brandId) ?? null) : null

  const activeMembers = users.filter((u) => u.active).length
  const ownerCount = edition.ownerCount
  const find = collection.find((f) => f.editionId === canonicalId) ?? null

  // Use synced points when present; otherwise derive rarity from local data.
  const localPoints =
    edition.points !== undefined
      ? edition.points
      : {
          rarity: localRarity(ownerCount, activeMembers),
          ownerCount,
          activeMembers,
          discovererBonus: find?.isDiscoverer ? find.discoveryBonus : 0,
          activeBonus: Boolean(find?.isDiscoverer && find.discoveryBonus > 0),
        }

  const places = edition.places.map((place) => ({
    userId: place.userId,
    displayName: place.displayName,
    placeText: place.placeText,
    placeCountry: place.placeCountry,
    foundAt: place.foundAt,
  }))

  const myFind = find
    ? {
        id: find.id,
        editionId: canonicalId,
        userId: meta.userId ?? '',
        displayName: users.find((u) => u.id === meta.userId)?.displayName ?? '',
        photoId: find.photoId,
        clientFoundAt: find.clientFoundAt ?? find.effectiveFoundAt,
        effectiveFoundAt: find.effectiveFoundAt,
        receivedAt: find.receivedAt,
        placeText: find.placeText,
        placeCountry: find.placeCountry,
        discoveryBonus: find.discoveryBonus,
        isDiscoverer: find.isDiscoverer,
        createdAt: find.createdAt,
      }
    : null

  return {
    id: canonicalId,
    flavourId: edition.flavourId,
    name: edition.name,
    normalizedName: edition.normalizedName,
    source: edition.source,
    createdBy: edition.createdBy,
    createdAt: edition.createdAt,
    updatedAt: edition.updatedAt,
    // E11-S3: old cached rows may lack the field; default to SPECIAL and
    // preserve STANDARD (pending overlays carry it on StoredEdition).
    editionType: edition.editionType ?? 'SPECIAL',
    flavourName: flavour?.name ?? edition.flavourName,
    brandId: brand?.id ?? '',
    brandName: edition.brandName || brand?.name || '',
    titlePhotoId: edition.titlePhotoId,
    discovererId: edition.discovererId,
    discovererName: edition.discovererName,
    ownerCount,
    owners: [],
    places,
    myFind,
    myFindPending: find?.pending === true,
    // Stored and synthetic stored editions carry an optional `pending` flag;
    // only a pending outbox overlay counts as pending.
    editionPending: edition.pending === true,
    ownersUnavailable: ownerCount > 0,
    points: localPoints,
    eans: edition.eans,
  }
}

/** Read the current user's collection with edition details. */
export async function readLocalCollection(store?: CatalogueStore): Promise<LocalCollectionItem[]> {
  const s = await resolveStore(store)
  const [collection, editions, flavours] = await Promise.all([
    s.listCollection(),
    s.listEditions(),
    s.listFlavours(),
  ])

  // Active edition list (never contains deleted/merged rows); used as a fallback
  // when getEdition cannot resolve an id (e.g. pending overlay edge cases).
  const activeMap = new Map<string, StoredEdition>()
  for (const edition of editions) {
    activeMap.set(edition.id, edition)
  }

  // Build a flavour index for best-effort brand resolution.
  const flavourIndex = buildFlavourBrandIndex(flavours)

  // Resolve each find to its canonical edition and keep only the earliest find
  // per canonical id (server CollectionService rule: effectiveFoundAt asc, then
  // receivedAt asc, then id asc). Finds whose canonical edition is missing,
  // deleted or still merged are skipped entirely.
  const kept = new Map<string, { find: StoredFind; edition: StoredEdition }>()
  for (const find of collection) {
    const canonicalId = await s.resolveCanonicalEditionId(find.editionId)

    let edition = await s.getEdition(canonicalId)
    if (!edition) {
      // Fallback for pending overlays getEdition could not resolve.
      edition = activeMap.get(canonicalId) ?? null
    }
    if (!edition || edition.deleted || edition.mergedIntoId !== null) continue

    const existing = kept.get(canonicalId)
    if (existing) {
      const cmp =
        existing.find.effectiveFoundAt.localeCompare(find.effectiveFoundAt) ||
        existing.find.receivedAt.localeCompare(find.receivedAt) ||
        existing.find.id.localeCompare(find.id)
      if (cmp <= 0) continue // Existing find is earlier; keep it.
    }
    kept.set(canonicalId, { find, edition })
  }

  const items: LocalCollectionItem[] = []
  for (const [canonicalId, { find, edition }] of kept) {
    const flavourId = edition.flavourId
    const brandId = flavourIndex.get(flavourId) ?? ''

    items.push({
      findId: find.id,
      editionId: canonicalId,
      editionName: edition.name,
      // E11-S3: old cached rows may lack the field; default to SPECIAL and
      // preserve STANDARD (pending overlays carry it on StoredEdition).
      editionType: edition.editionType ?? 'SPECIAL',
      brandId,
      brandName: edition.brandName,
      flavourId,
      flavourName: edition.flavourName,
      photoId: find.photoId,
      titlePhotoId: edition.titlePhotoId ?? null,
      effectiveFoundAt: find.effectiveFoundAt,
      placeText: find.placeText,
      placeCountry: find.placeCountry,
      isDiscoverer: find.isDiscoverer,
      deleted: false,
      pending: find.pending === true,
    })
  }

  // Sort: newest effectiveFoundAt first, then editionId ascending for determinism.
  items.sort((a, b) => {
    const timeCompare = b.effectiveFoundAt.localeCompare(a.effectiveFoundAt)
    if (timeCompare !== 0) return timeCompare
    return a.editionId.localeCompare(b.editionId)
  })

  return items
}
