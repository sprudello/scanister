/**
 * Wrapped API functions (E8-S2): completed-year availability and yearly
 * snapshots. All calls go through apiFetch from client.ts.
 */

import { apiFetch } from './client'

// ---------------------------------------------------------------------------
// Types (matching the backend snapshot payload keys from E8-S1)
// ---------------------------------------------------------------------------

export type WrappedRarestCan = {
  editionId: string
  editionName: string
  brandId: string
  brandName: string
  flavourId: string
  flavourName: string
  editionType: string
  ownerCount: number
  rarity: number
  titlePhotoId: string | null
}

export type WrappedFavouriteBrand = {
  brandId: string
  brandName: string
  editionCount: number
}

export type WrappedBestPlace = {
  placeText: string | null
  placeCountry: string | null
  count: number
}

export type WrappedAchievement = {
  code: string
  name: string
  tier: string
  icon: string | null
  earnedAt: string
}

export type WrappedSnapshot = {
  userId: string
  year: number
  cansOwned: number
  discoveries: number
  rarestCan: WrappedRarestCan | null
  favouriteBrand: WrappedFavouriteBrand | null
  bestPlace: WrappedBestPlace | null
  achievementsEarned: WrappedAchievement[]
  rankInGroup: number | null
  activeMembers: number
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/** Get the completed years available for the current user, newest first. */
export async function getWrappedYears(): Promise<number[]> {
  return apiFetch<number[]>('/api/wrapped/years')
}

/** Get the (immutable) Wrapped snapshot for a completed year. */
export async function getWrapped(year: number): Promise<WrappedSnapshot> {
  return apiFetch<WrappedSnapshot>(`/api/wrapped/${year}`)
}
