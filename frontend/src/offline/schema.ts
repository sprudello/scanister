/**
 * Offline catalogue schema (E2-S2): IndexedDB database layout and the record
 * types shared by the sync API client, {@link CatalogueStore} and the outbox.
 *
 * The database holds one copy of the friend-group catalogue plus the current
 * user's personal state so scanning, browsing and search work fully offline.
 */

import type { EditionType } from '../api/catalog'

/** Name of the IndexedDB catalogue database. */
export const CATALOGUE_DB_NAME = 'scanister-catalogue'

/**
 * Schema version; bump only together with an onupgradeneeded migration.
 * v3 (E12-S4): once-only migration resets outbox photo items that failed with
 * the removed server error PHOTO_METADATA_REJECTED back to pending so they
 * retry automatically after the server started sanitising photo metadata.
 */
export const CATALOGUE_DB_VERSION = 3

/** All object stores created by the catalogue schema, in creation order. */
export const CATALOGUE_STORE_NAMES = [
  'brands',
  'flavours',
  'editions',
  'eans',
  'users',
  'collection',
  'wishlist',
  'meta',
  'outbox',
] as const

/** Where a catalogue row originated (own entry vs. Open Food Facts import). */
export type Source = 'OURS' | 'OPEN_FOOD_FACTS'

/** A member of the friend group, synced for attribution and Former member display. */
export type SyncUser = {
  id: string
  displayName: string
  role: 'ADMIN' | 'MEMBER'
  active: boolean
  formerMember: boolean
}

/** A brand row as delivered by `GET /api/sync/catalog`. */
export type SyncBrand = {
  id: string
  name: string
  normalizedName: string
  source: Source
  createdBy: string
  createdAt: string
  updatedAt: string
  deleted: boolean
  deletedAt: string | null
}

/** A flavour row as delivered by `GET /api/sync/catalog`. */
export type SyncFlavour = {
  id: string
  brandId: string
  name: string
  normalizedName: string
  source: Source
  createdBy: string
  createdAt: string
  updatedAt: string
  deleted: boolean
  deletedAt: string | null
}

/** One place entry attached to an edition (who found it where, when). */
export type SyncPlace = {
  userId: string
  displayName: string
  placeText: string | null
  placeCountry: string | null
  foundAt: string
}

/** Points breakdown for an edition as delivered by the sync response. */
export type SyncEditionPoints = {
  rarity: number
  ownerCount: number
  activeMembers: number
  discovererBonus: number
  activeBonus: boolean
}

/** An edition row as delivered by `GET /api/sync/catalog`. */
export type SyncEdition = {
  id: string
  flavourId: string
  name: string
  normalizedName: string
  source: Source
  createdBy: string
  createdAt: string
  updatedAt: string
  mergedIntoId: string | null
  deleted: boolean
  deletedAt: string | null
  canonicalId: string
  eans: string[]
  ownerCount: number
  discovererId: string | null
  discovererName: string | null
  titlePhotoId: string | null
  places: SyncPlace[]
  points?: SyncEditionPoints
  /**
   * Edition type (E11-S3). Optional for backward compatibility with sync
   * responses sent before this field existed; a missing/null value is treated
   * as 'SPECIAL' and normalized on storage.
   */
  editionType?: EditionType
}

/** An EAN mapping row as delivered by `GET /api/sync/catalog`. */
export type SyncEan = {
  code: string
  flavourId: string | null
  editionId: string | null
  source: Source
  createdBy: string
  createdAt: string
}

/** One of the current user's finds as delivered by `GET /api/sync/catalog`. */
export type SyncFind = {
  id: string
  editionId: string
  photoId: string | null
  clientFoundAt: string | null
  effectiveFoundAt: string
  receivedAt: string
  placeText: string | null
  placeCountry: string | null
  discoveryBonus: number
  isDiscoverer: boolean
  createdAt: string
}

/** The full `GET /api/sync/catalog` response (snapshot or delta page). */
export type SyncCatalogResponse = {
  cursor: number
  serverTime: string
  fullReset: boolean
  hasMore: boolean
  currentUser: { id: string; role: string }
  users: SyncUser[]
  brands: SyncBrand[]
  flavours: SyncFlavour[]
  editions: SyncEdition[]
  eans: SyncEan[]
  myFinds: SyncFind[]
  wishlist: unknown[]
}

/** A brand as stored locally; `pending` marks a not-yet-sent outbox overlay. */
export type StoredBrand = SyncBrand & { pending?: boolean }

/** A flavour as stored locally; `pending` marks a not-yet-sent outbox overlay. */
export type StoredFlavour = SyncFlavour & { pending?: boolean }

/** An edition as stored locally with denormalized names and searchable text. */
export type StoredEdition = SyncEdition & {
  brandName: string
  flavourName: string
  searchText: string
  /**
   * Edition type (E11-S3). Optional for backwards compatibility with cached
   * rows written before this field existed; a missing value is treated as
   * 'SPECIAL'. `applySyncResponse` normalizes it to always be present on newly
   * stored editions.
   */
  editionType?: EditionType
  pending?: boolean
}

/** A user as stored locally. */
export type StoredUser = SyncUser

/** A find as stored locally; `pending` marks a not-yet-sent outbox overlay. */
export type StoredFind = SyncFind & { pending?: boolean }

/** An EAN mapping as stored locally; `pending` marks a not-yet-sent overlay. */
export type StoredEan = SyncEan & { pending?: boolean }

/**
 * One barcode's complete target set as stored in the grouped `eans` object
 * store (keyPath `code`, E11-S5). A code can link to several editions or
 * flavours, so every response row for a code is collected into one group.
 */
export type StoredEanGroup = {
  code: string
  targets: SyncEan[]
}

/**
 * A wishlist item as stored locally and delivered by the sync response. The
 * `wishlist` object store uses inline keyPath `editionId`, so every item must
 * carry a string `editionId`; the sync response types it loosely (`unknown[]`)
 * and {@link CatalogueStore} validates each item before writing.
 */
export type StoredWishlistItem = { editionId: string } & Record<string, unknown>

/** Mutation types the local outbox can queue (E2-S3 writes these records). */
export type PendingMutationType =
  | 'CREATE_BRAND'
  | 'CREATE_FLAVOUR'
  | 'CREATE_EDITION'
  | 'ATTACH_EAN'
  /** Replace every target of one code with a single target (E11-S5). */
  | 'REASSIGN_EAN'
  | 'CREATE_FIND'
  /** Atomic edition + photo + find (E11-S2); carries `fullBlob`/`previewBlob`. */
  | 'CREATE_EDITION_FIND'
  | 'WISHLIST_ADD'
  | 'WISHLIST_REMOVE'
  /** Edition photo upload queued for an existing edition (E11-S5). */
  | 'ADD_EDITION_PHOTO'

/** Outbox lifecycle status; every non-sent status still overlays local reads. */
export type OutboxStatus = 'pending' | 'sending' | 'failed'

/** One queued mutation in the outbox store (written by E2-S3). */
export type OutboxRecord = {
  clientMutationId: string
  type: PendingMutationType
  payload?: Record<string, unknown>
  status: OutboxStatus
  error?: string | null
  name?: string
  scanTime?: string
  createdAt?: string
  fullBlob?: Blob
  previewBlob?: Blob
  sequence?: number
  attempts?: number
  nextRetryAt?: string | null
}

/** The single `meta` record tracking sync state. */
export type CatalogueMeta = {
  key: 'sync'
  cursor: number | null
  serverTime: string | null
  lastSyncedAt: string | null
  userId: string | null
  schemaVersion: number
}
