/**
 * Open Food Facts contribution API functions (E10-S1, ADR-016).
 * Opt-in only: the server decides eligibility and builds the whitelisted payload.
 * All calls go through apiFetch from client.ts.
 */

import { apiFetch } from './client'

export type OffContributionStatus = {
  enabled: boolean
  eligible: boolean
  reason: 'disabled' | 'already-exists' | 'no-ean' | 'ok' | string
}

export type OffContributionResultStatus = 'sent' | 'already-exists' | 'failed' | 'disabled'

export type OffContributionResult = {
  status: OffContributionResultStatus
  message?: string
}

export type ContributeToOffInput = {
  size: string
  includePhoto: boolean
  photoId?: string
  photoConsent?: boolean
}

export function getOffContribution(editionId: string): Promise<OffContributionStatus> {
  return apiFetch<OffContributionStatus>(
    `/api/catalog/editions/${encodeURIComponent(editionId)}/off-contribution`,
  )
}

export function contributeToOff(
  editionId: string,
  input: ContributeToOffInput,
): Promise<OffContributionResult> {
  return apiFetch<OffContributionResult>(
    `/api/catalog/editions/${encodeURIComponent(editionId)}/off-contribution`,
    { method: 'POST', body: input },
  )
}
