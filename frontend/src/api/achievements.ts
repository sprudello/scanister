/**
 * Achievements API functions (E6-S2): achievement definitions and the
 * current user's achievements. All calls go through apiFetch from client.ts.
 */

import { apiFetch } from './client'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AchievementTier = 'BRONZE' | 'SILVER' | 'GOLD'

export type AchievementProgress = {
  current: number
  target: number
}

export type Achievement = {
  code: string | null
  name: string | null
  description: string | null
  icon: string | null
  /** Null for locked secret placeholders (hidden until earned). */
  tier: AchievementTier | null
  secret: boolean
  ruleType: string | null
  /** Null for locked secret placeholders (hidden until earned). */
  sortOrder: number | null
  earned: boolean
  earnedAt: string | null
  locked: boolean
  progress: AchievementProgress | null
}

export type MyAchievements = {
  earnedCount: number
  totalCount: number
  achievements: Achievement[]
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/** Get all achievement definitions as seen by the current user. */
export async function getAchievements(): Promise<Achievement[]> {
  return apiFetch<Achievement[]>('/api/achievements')
}

/** Get the current user's achievements with earned/total counts. */
export async function getMyAchievements(): Promise<MyAchievements> {
  return apiFetch<MyAchievements>('/api/achievements/me')
}
