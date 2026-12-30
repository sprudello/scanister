/**
 * Points API functions (E4-S3): my points breakdown and ranking.
 * All calls go through apiFetch from client.ts.
 */

import { apiFetch } from './client'
import type { EditionType } from './catalog'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PointsBreakdownEdition = {
  editionId: string
  editionName: string
  brandId: string
  brandName: string
  flavourId: string
  flavourName: string
  /** Edition type; missing/unknown values are treated as SPECIAL (E11-S3). */
  editionType?: EditionType
  rarity: number
  owners: number
  activeMembers: number
  bonus: number
}

export type MyPoints = {
  score: number
  rank: number | null
  discoveries: number
  activeMembers: number
  raritySum: number
  bonusSum: number
  breakdown: PointsBreakdownEdition[]
  rarityExplanation: string
}

export type RankingUser = { id: string; displayName: string; role: string }

export type RankingEntry = {
  rank: number
  userId: string
  displayName: string
  role: string
  user: RankingUser
  points: number
  ownedCount: number
  discoveries: number
  isCurrentUser: boolean
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/** Get the current user's points breakdown. */
export async function getMyPoints(): Promise<MyPoints> {
  return apiFetch<MyPoints>('/api/points/me')
}

/** Get the member ranking (ordered by points, ties sequential). */
export async function getRanking(): Promise<RankingEntry[]> {
  return apiFetch<RankingEntry[]>('/api/ranking')
}
