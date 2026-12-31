/**
 * Collection API functions (E1-S7): finds and collections.
 * All calls go through apiFetch / apiJson from client.ts.
 */

import { apiFetch, apiJson } from './client'
import type { EditionType } from './catalog'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CreateFindInput = {
  editionId: string
  photoId: string
  clientFoundAt?: string
  placeText?: string
  placeCountry?: string
}

export type FindDto = {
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
}

export type CollectionItem = {
  findId: string
  editionId: string
  editionName: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
  brandId: string
  brandName: string
  flavourId: string
  flavourName: string
  photoId: string | null
  titlePhotoId: string | null
  effectiveFoundAt: string
  placeText: string | null
  placeCountry: string | null
  isDiscoverer: boolean
  deleted: boolean
}

export type MemberCollectionUser = {
  id: string
  displayName: string
  formerMember: boolean
}

export type MemberCollection = {
  user: MemberCollectionUser
  items: CollectionItem[]
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/**
 * Create a find (claim ownership) for an edition with an uploaded photo.
 * Errors: 409 FIND_ALREADY_EXISTS, 403 PHOTO_NOT_OWNED, 400 PHOTO_EDITION_MISMATCH,
 * 409 PHOTO_ALREADY_USED, 404 EDITION_NOT_FOUND.
 */
export function createFind(input: CreateFindInput): Promise<FindDto> {
  return apiJson<FindDto>('/api/finds', { method: 'POST', body: input })
}

/** Get the current user's collection. */
export function getMyCollection(): Promise<CollectionItem[]> {
  return apiFetch<CollectionItem[]>('/api/collections/me')
}

/**
 * Get another member's collection as an envelope: `{ user, items }`.
 * Former members return empty `items` with `displayName` "Former member"
 * and `formerMember: true`.
 */
export function getUserCollection(userId: string): Promise<MemberCollection> {
  return apiFetch<MemberCollection>(`/api/collections/${encodeURIComponent(userId)}`)
}
