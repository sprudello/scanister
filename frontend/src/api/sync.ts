/**
 * Sync API client (E2-S2): fetches the catalogue snapshot/delta from
 * `GET /api/sync/catalog`. A blank/absent cursor requests a full snapshot;
 * a numeric cursor returns only changes recorded after it.
 */

import { apiFetch } from './client'
import type { SyncCatalogResponse } from '../offline/schema'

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
