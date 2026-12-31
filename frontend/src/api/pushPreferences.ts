/**
 * Push notification preferences API (E7-S4): the current user's category
 * choices for bundled push notifications. All calls go through the shared
 * API client (credentials: 'include').
 */

import { apiFetch, apiJson } from './client'

export type PushPreferences = {
  discoveries: boolean
  finds: boolean
  achievements: boolean
  ranking: boolean
}

/** Get the current user's push preferences (all false by default). */
export function getPushPreferences(): Promise<PushPreferences> {
  return apiFetch<PushPreferences>('/api/push/preferences')
}

/** Update a subset of push preferences; returns the full updated preferences. */
export function updatePushPreferences(patch: Partial<PushPreferences>): Promise<PushPreferences> {
  return apiJson<PushPreferences>('/api/push/preferences', {
    method: 'PATCH',
    body: patch,
  })
}
