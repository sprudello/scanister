/**
 * Photos API functions (E1-S2): upload and URL building.
 * All calls go through apiFetch from client.ts.
 */

import { apiFetch } from './client'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PhotoDto = {
  id: string
  editionId: string
  userId: string
  bytes: number
  previewBytes: number
  width: number
  height: number
  isTitle: boolean
  createdAt: string
}

export type PhotoUploadInput = {
  editionId: string
  file: Blob
  preview: Blob
  filename?: string
}

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/**
 * Upload a photo (full JPEG + preview JPEG) for an edition.
 * Builds a multipart FormData; the browser sets the Content-Type header with
 * the multipart boundary, so we must not set it manually.
 */
export async function uploadPhoto(input: PhotoUploadInput): Promise<PhotoDto> {
  const formData = new FormData()
  formData.append('editionId', input.editionId)
  // Fixed file names are fine: the server ignores client filenames (never trusted).
  formData.append('file', input.file, input.filename ?? 'photo.jpg')
  formData.append('preview', input.preview, 'preview.jpg')

  return apiFetch<PhotoDto>('/api/photos', {
    method: 'POST',
    body: formData,
  })
}

/**
 * Build the URL for a photo (full image or preview).
 */
export function photoUrl(photoId: string, preview = false): string {
  return `/api/photos/${encodeURIComponent(photoId)}${preview ? '/preview' : ''}`
}
