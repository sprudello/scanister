/**
 * Catalogue API functions: brands, flavours, editions and EANs.
 * All calls go through apiFetch / apiJson from client.ts.
 */

import { apiFetch, apiJson } from './client'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Source = 'OURS' | 'OPEN_FOOD_FACTS'

/**
 * Edition type (E11-S3). A Standard edition is the default edition of a
 * flavour and is displayed with the flavour's name; every other edition is
 * Special and keeps its own name. Missing/unknown values are treated as
 * SPECIAL everywhere.
 */
export type EditionType = 'STANDARD' | 'SPECIAL'

export type Brand = {
  id: string
  name: string
  normalizedName: string
  source: Source
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type BrandWithCounts = Brand & {
  flavourCount: number
  editionCount: number
  /** Distinct editions owned by the current user (E1-S8). */
  ownedEditionCount?: number
}

export type Flavour = {
  id: string
  brandId: string
  name: string
  normalizedName: string
  source: Source
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type FlavourWithCounts = Flavour & {
  editionCount: number
  /** Distinct editions owned by the current user (E1-S8). */
  ownedEditionCount?: number
  /**
   * Active cluster-aware edition summaries for this flavour, included in
   * brand detail responses (E12-S1).
   */
  editions?: EditionSummary[]
}

export type BrandDetail = Brand & {
  flavours: FlavourWithCounts[]
  /** Distinct editions owned by the current user, aggregated across flavours (E1-S8). */
  ownedEditionCount?: number
}

export type EditionSummary = {
  id: string
  flavourId: string
  name: string
  normalizedName: string
  source: Source
  createdBy: string
  createdAt: string
  updatedAt: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
  // Fields added in E1-S7 (optional so they can be extended without breaking):
  titlePhotoId?: string | null
  ownerCount?: number
  discovererId?: string | null
  discovererName?: string | null
  discovered?: boolean
  owned?: boolean
}

export type EditionDetail = {
  id: string
  flavourId: string
  name: string
  normalizedName: string
  source: Source
  createdBy: string
  createdAt: string
  updatedAt: string
  flavourName: string
  brandId: string
  brandName: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
  // Fields added in later stories (optional so they can be extended without breaking):
  titlePhotoId?: string | null
  discovererId?: string | null
  discovererName?: string | null
  ownerCount?: number
  owners?: Array<{ userId: string; displayName: string; isDiscoverer: boolean }>
  places?: Array<{
    userId: string
    displayName: string
    placeText: string | null
    placeCountry: string | null
    foundAt: string
  }>
  myFind?: {
    id: string
    editionId: string
    userId: string
    displayName: string
    photoId: string | null
    clientFoundAt: string
    effectiveFoundAt: string
    receivedAt: string
    placeText: string | null
    placeCountry: string | null
    discoveryBonus: number
    isDiscoverer: boolean
    createdAt: string
  } | null
  points?: {
    rarity: number
    ownerCount: number
    activeMembers: number
    discovererBonus: number
    activeBonus: boolean
  }
  /** Set when this edition was merged into another; the merge target's id. */
  mergedIntoId?: string | null
  /** Soft-delete timestamp; set when the edition has been deleted. */
  deletedAt?: string | null
  /** EAN codes attached to this edition (E3-S3). */
  eans?: string[]
  /** Total photo count across all finds for this edition (E3-S3). */
  photoCount?: number
  /** Effective found-at timestamp of the discoverer's find, used in merge preview (E3-S3). */
  discovererEffectiveFoundAt?: string | null
}

/** A recorded edition merge (E3-S3). */
export type MergeRecord = {
  id: string
  sourceEditionId: string
  sourceEditionName: string
  /** Edition type of the source edition; missing/unknown is treated as SPECIAL (E11-S3). */
  sourceEditionType?: EditionType
  targetEditionId: string
  targetEditionName: string
  /** Edition type of the target edition; missing/unknown is treated as SPECIAL (E11-S3). */
  targetEditionType?: EditionType
  canonicalEditionId: string
  mergedBy: string
  mergedByName: string
  mergedAt: string
  undoneAt: string | null
  /** True when this merge is the latest active one and can be undone (E3-S4). */
  undoable?: boolean
}

/** Result of an admin soft-delete or restore action on an edition (E3-S5). */
export type AdminEditionActionResult = {
  id: string
  name: string
  flavourId: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
  deleted: boolean
  deletedAt: string | null
  deletedBy: string | null
}

/** An edition that is currently soft-deleted, as listed for admins (E3-S5). */
export type DeletedEdition = {
  id: string
  name: string
  flavourId: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
  flavourName: string
  brandId: string
  brandName: string
  deleted: true
  deletedAt: string
  deletedBy: string | null
  /** Display name of the admin who deleted it; may be "Former member". */
  deletedByName: string | null
}

export type FlavourDetail = Flavour & {
  brandName: string
  editions: EditionSummary[]
  /** Distinct editions owned by the current user (E1-S8). */
  ownedEditionCount?: number
}

export type EanTargetFlavour = {
  id: string
  brandId: string
  brandName: string
  name: string
  normalizedName: string
}

export type EanTargetEdition = {
  id: string
  flavourId: string
  brandId: string
  brandName: string
  flavourName: string
  name: string
  normalizedName: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
}

/**
 * One target of a barcode (E11-S5). A code can be linked to several editions,
 * so the server returns one entry per link. The nested summaries reuse the
 * existing EanLookup shapes.
 */
export type EanTarget = {
  flavourId: string | null
  editionId: string | null
  source: Source
  createdBy: string
  createdAt: string
  flavour: EanTargetFlavour | null
  edition: EanTargetEdition | null
}

export type EanLookup = {
  code: string
  /** All links for this code (E11-S5); the new UI uses targets only. */
  targets: EanTarget[]
  // Legacy single-target fields kept for existing callers; the new UI ignores them.
  flavourId: string | null
  editionId: string | null
  source: Source
  createdBy: string
  createdAt: string
  existing: boolean
  flavour: EanTargetFlavour | null
  edition: EanTargetEdition | null
}

export type RevisionEntityType = 'BRAND' | 'FLAVOUR' | 'EDITION'

export type ContentRevision = {
  id: string
  entityType: RevisionEntityType
  entityId: string
  fieldName: string
  oldValue: string
  newValue: string
  changedBy: string
  changedByName: string
  changedAt: string
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/** List all brands with flavour and edition counts. */
export function listBrands(): Promise<BrandWithCounts[]> {
  return apiFetch<BrandWithCounts[]>('/api/catalog/brands')
}

/** Get a single brand with its flavours (ordered by name, then id). */
export function getBrand(id: string): Promise<BrandDetail> {
  return apiFetch<BrandDetail>(`/api/catalog/brands/${encodeURIComponent(id)}`)
}

/** Create a new brand. Returns the created Brand. */
export function createBrand(input: { name: string; source?: Source }): Promise<Brand> {
  return apiJson<Brand>('/api/catalog/brands', { method: 'POST', body: input })
}

/** Get a single flavour with its brand name and editions. */
export function getFlavour(id: string): Promise<FlavourDetail> {
  return apiFetch<FlavourDetail>(`/api/catalog/flavours/${encodeURIComponent(id)}`)
}

/** Create a new flavour under a brand. Returns the created Flavour. */
export function createFlavour(input: {
  brandId: string
  name: string
  source?: Source
}): Promise<Flavour> {
  return apiJson<Flavour>('/api/catalog/flavours', { method: 'POST', body: input })
}

/** Get a single edition with full detail. */
export function getEdition(id: string): Promise<EditionDetail> {
  return apiFetch<EditionDetail>(`/api/catalog/editions/${encodeURIComponent(id)}`)
}

/**
 * Create a new edition under a flavour. Returns the Edition summary. The name
 * is optional for Standard editions (the server derives it from the flavour);
 * Special editions require it.
 */
export function createEdition(input: {
  flavourId: string
  editionType?: EditionType
  name?: string
  source?: Source
}): Promise<EditionSummary> {
  return apiJson<EditionSummary>('/api/catalog/editions', { method: 'POST', body: input })
}

/** Update a brand's name. Returns the updated Brand. */
export function updateBrandName(id: string, name: string): Promise<Brand> {
  return apiJson<Brand>(`/api/catalog/brands/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { name },
  })
}

/** Update a flavour's name. Returns the updated Flavour. */
export function updateFlavourName(id: string, name: string): Promise<Flavour> {
  return apiJson<Flavour>(`/api/catalog/flavours/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { name },
  })
}

/** Update an edition's name. Returns the updated EditionSummary. */
export function updateEditionName(id: string, name: string): Promise<EditionSummary> {
  return apiJson<EditionSummary>(`/api/catalog/editions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { name },
  })
}

/** Get revision history for a brand (newest first). */
export function getBrandRevisions(id: string): Promise<ContentRevision[]> {
  return apiFetch<ContentRevision[]>(`/api/catalog/brands/${encodeURIComponent(id)}/revisions`)
}

/** Get revision history for a flavour (newest first). */
export function getFlavourRevisions(id: string): Promise<ContentRevision[]> {
  return apiFetch<ContentRevision[]>(`/api/catalog/flavours/${encodeURIComponent(id)}/revisions`)
}

/** Get revision history for an edition (newest first). */
export function getEditionRevisions(id: string): Promise<ContentRevision[]> {
  return apiFetch<ContentRevision[]>(`/api/catalog/editions/${encodeURIComponent(id)}/revisions`)
}

/** Look up an EAN code. Returns the mapping with target details. */
export function lookupEan(code: string): Promise<EanLookup> {
  return apiFetch<EanLookup>(`/api/eans/${encodeURIComponent(code)}`)
}

/**
 * Reassign a barcode to another flavour or edition (E11-S5). Only the fields
 * provided in `target` are sent; the server returns the updated lookup with
 * all targets for the code.
 */
export function reassignEan(
  code: string,
  target: { flavourId?: string | null; editionId?: string | null; source?: Source },
): Promise<EanLookup> {
  const body: Record<string, unknown> = {}
  if (target.flavourId !== undefined) body.flavourId = target.flavourId
  if (target.editionId !== undefined) body.editionId = target.editionId
  if (target.source !== undefined) body.source = target.source
  return apiJson<EanLookup>(`/api/eans/${encodeURIComponent(code)}/reassign`, {
    method: 'POST',
    body,
  })
}

/** Merge a source edition into a target edition (E3-S3). Returns the merge record. */
export function mergeEditions(
  sourceEditionId: string,
  targetEditionId: string,
): Promise<MergeRecord> {
  return apiJson<MergeRecord>(
    `/api/catalog/editions/${encodeURIComponent(sourceEditionId)}/merge`,
    {
      method: 'POST',
      body: { targetEditionId },
    },
  )
}

/** List all recorded merges, newest first (E3-S3). */
export function getMerges(): Promise<MergeRecord[]> {
  return apiFetch<MergeRecord[]>('/api/catalog/merges')
}

/** Undo a merge by splitting the editions again; keeps all data (E3-S4). Returns the updated record. */
export function undoMerge(mergeId: string): Promise<MergeRecord> {
  return apiJson<MergeRecord>(`/api/catalog/merges/${encodeURIComponent(mergeId)}/undo`, {
    method: 'POST',
  })
}

/**
 * Attach an EAN code to a flavour or edition.
 * If the code already exists, returns the existing mapping (existing: true).
 */
export function createEan(input: {
  code: string
  flavourId?: string
  editionId?: string
  source?: Source
}): Promise<EanLookup> {
  return apiJson<EanLookup>('/api/eans', { method: 'POST', body: input })
}

/** Soft-delete an edition as admin (E3-S5). Returns the deleted-edition state. */
export function deleteEditionAdmin(editionId: string): Promise<AdminEditionActionResult> {
  return apiJson<AdminEditionActionResult>(
    `/api/admin/editions/${encodeURIComponent(editionId)}/delete`,
    { method: 'POST' },
  )
}

/** Restore a soft-deleted edition as admin (E3-S5). Returns the restored-edition state. */
export function restoreEditionAdmin(editionId: string): Promise<AdminEditionActionResult> {
  return apiJson<AdminEditionActionResult>(
    `/api/admin/editions/${encodeURIComponent(editionId)}/restore`,
    { method: 'POST' },
  )
}

/** List soft-deleted editions as admin, newest first (E3-S5). */
export function getDeletedEditionsAdmin(): Promise<DeletedEdition[]> {
  return apiFetch<DeletedEdition[]>('/api/admin/editions/deleted')
}
