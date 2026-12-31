/**
 * Account API functions (E9-S1): member account self-deletion.
 * All calls go through apiFetch from client.ts.
 */

import { apiFetch } from './client'

/** Deletes the current user's account. The server requires an exact display-name confirmation. */
export async function deleteAccount(confirmDisplayName: string): Promise<void> {
  await apiFetch<void>('/api/account', {
    method: 'DELETE',
    body: { confirmDisplayName },
  })
}
