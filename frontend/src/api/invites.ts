import { apiFetch } from './client'

export type CreatedInvite = {
  id: string
  token: string
  url: string
  expiresAt: string
}

export function createInvite(): Promise<CreatedInvite> {
  return apiFetch<CreatedInvite>('/api/invites', { method: 'POST' })
}
