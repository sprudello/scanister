/**
 * Admin API functions (E9-S3): wipe all catalogue/content/activity data
 * while keeping user accounts and sign-in data.
 */

import { apiJson } from './client'

/** Exact confirmation phrase the server requires for a wipe (case-sensitive, no trim). */
export const WIPE_CONFIRMATION_PHRASE = 'WIPE ALL DATA'

export type WipeAllDataResult = { ok: boolean }

/** Wipe all data except user data. The server enforces the admin role and the exact phrase. */
export async function wipeAllData(confirmPhrase: string): Promise<WipeAllDataResult> {
  return apiJson<WipeAllDataResult>('/api/admin/wipe', {
    method: 'POST',
    body: { confirmPhrase },
  })
}
