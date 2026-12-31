/**
 * Feed API functions (E7-S2): paginated feed events. All calls go through
 * apiFetch from client.ts (credentials: 'include').
 */

import { apiFetch } from './client'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type FeedEventType = 'DISCOVERY' | 'FIND' | 'ACHIEVEMENT' | 'FIRST_PLACE_TAKEOVER'

export type FeedEvent = {
  id: string
  type: FeedEventType
  /** Null for a former member (account deleted). */
  actorUserId: string | null
  /** Snapshot of the actor's display name at event time. */
  actorName: string
  editionId: string | null
  editionName: string | null
  editionAvailable: boolean
  /** JSON object; for ACHIEVEMENT normally {code, name, tier, icon}, masked
   * to {secret: true} per viewer when not revealable. Treat defensively. */
  meta: Record<string, unknown>
  createdAt: string
}

export type FeedPage = {
  events: FeedEvent[]
  nextCursor: string | null
}

export type GetFeedParams = {
  before?: string | null
  limit?: number
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/** Get one page of feed events, newest first. */
export async function getFeed(params?: GetFeedParams): Promise<FeedPage> {
  const search = new URLSearchParams()
  if (params?.before != null) {
    search.set('before', params.before)
  }
  if (params?.limit !== undefined) {
    search.set('limit', String(params.limit))
  }
  const query = search.toString()
  return apiFetch<FeedPage>(query ? `/api/feed?${query}` : '/api/feed')
}
