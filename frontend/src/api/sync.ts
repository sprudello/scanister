/**
 * Sync API client (E2-S2): fetches the catalogue snapshot/delta from
 * `GET /api/sync/catalog`. A blank/absent cursor requests a full snapshot;
 * a numeric cursor returns only changes recorded after it.
 *
 * E2-S3 adds `POST /api/sync/mutations` for idempotent outbox flush.
 */

import { apiFetch } from './client'
import type { PendingMutationType, SyncCatalogResponse } from '../offline/schema'

/**
 * Fetch the catalogue sync response. When `cursor` is a non-empty number or
 * string it is sent as `?cursor=<encoded>`; absent, null or blank cursors omit
 * the parameter so the server returns a full snapshot.
 */
export function fetchSyncCatalog(
  cursor?: string | number | null,
  signal?: AbortSignal,
): Promise<SyncCatalogResponse> {
  let path = '/api/sync/catalog'

  if (cursor !== undefined && cursor !== null) {
    const raw = String(cursor).trim()
    if (raw.length > 0) {
      path += `?cursor=${encodeURIComponent(raw)}`
    }
  }

  return apiFetch<SyncCatalogResponse>(path, { signal })
}

// ---------------------------------------------------------------------------
// Outbox mutation submission (E2-S3)
// ---------------------------------------------------------------------------

/** Request body for `POST /api/sync/mutations`. */
export type MutationRequest = {
  clientMutationId: string
  type: PendingMutationType
  payload: Record<string, unknown>
  photo?: { fullBase64: string; previewBase64: string }
}

/** Response from `POST /api/sync/mutations`. */
export type MutationResponse = {
  status: 'applied' | 'replayed'
  clientMutationId: string
  type: string
  result: Record<string, unknown>
}

/**
 * Submit one queued mutation to the server. The request is idempotent: replaying
 * the same `clientMutationId` returns the original result with `status: 'replayed'`.
 */
export function submitSyncMutation(
  body: MutationRequest,
  signal?: AbortSignal,
): Promise<MutationResponse> {
  return apiFetch<MutationResponse>('/api/sync/mutations', { method: 'POST', body, signal })
}
