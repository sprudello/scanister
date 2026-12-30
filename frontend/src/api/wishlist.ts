/**
 * Wishlist API functions (E5-S3): the current user's personal wish list.
 * All calls go through apiFetch / apiJson from client.ts.
 */

import { apiFetch, apiJson } from './client'
import type { EditionType } from './catalog'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One owner of a wished edition (attribution shown on the wish list page). */
export type WishlistOwner = {
  userId: string
  displayName: string
  isDiscoverer: boolean
}

/** One place entry attached to a wished edition. */
export type WishlistPlace = {
  userId: string
  displayName: string
  placeText: string | null
  placeCountry: string | null
  foundAt: string
}

/** One wishlist item as returned by the API and stored by CatalogueStore. */
export type WishlistItem = {
  editionId: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
  editionName: string
  brandId: string
  brandName: string
  flavourId: string
  flavourName: string
  titlePhotoId: string | null
  discovererId: string | null
  discovererName: string | null
  ownerCount: number
  owners: WishlistOwner[]
  places: WishlistPlace[]
  createdAt: string
}

/** Result of removing an edition from the wish list (always HTTP 200). */
export type WishlistRemoveResult = {
  editionId: string
  removed: boolean
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/** Get the current user's wishlist. */
export function getWishlist(): Promise<WishlistItem[]> {
  return apiFetch<WishlistItem[]>('/api/wishlist')
}

/**
 * Add an edition to the wish list (idempotent). Returns the resulting item.
 * Errors: 404 EDITION_NOT_FOUND.
 */
export function addToWishlist(editionId: string): Promise<WishlistItem> {
  return apiJson<WishlistItem>(`/api/wishlist/${encodeURIComponent(editionId)}`, {
    method: 'PUT',
  })
}

/**
 * Remove an edition from the wish list. Always HTTP 200; `removed` says whether
 * the item existed. Errors: none for unknown editions (removed: false).
 */
export function removeFromWishlist(editionId: string): Promise<WishlistRemoveResult> {
  return apiFetch<WishlistRemoveResult>(`/api/wishlist/${encodeURIComponent(editionId)}`, {
    method: 'DELETE',
  })
}
