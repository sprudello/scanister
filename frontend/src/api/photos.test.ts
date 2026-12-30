import { uploadPhoto, photoUrl } from './photos'
import { ApiError } from './client'
import { NetworkError } from '../lib/errors'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('uploadPhoto', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs multipart FormData to /api/photos and returns PhotoDto', async () => {
    const dto = {
      id: 'p1',
      editionId: 'e1',
      userId: 'u1',
      bytes: 1024,
      previewBytes: 512,
      width: 800,
      height: 600,
      isTitle: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    }

    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(dto))
    vi.stubGlobal('fetch', mockFetch)

    const fileBlob = new Blob(['fake-jpeg'], { type: 'image/jpeg' })
    const previewBlob = new Blob(['fake-preview'], { type: 'image/jpeg' })

    const result = await uploadPhoto({
      editionId: 'e1',
      file: fileBlob,
      preview: previewBlob,
    })

    expect(result).toEqual(dto)
    expect(mockFetch).toHaveBeenCalledTimes(1)

    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/photos')

    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')

    // Should NOT set Content-Type manually (browser sets multipart boundary)
    expect(init.headers['Content-Type']).toBeUndefined()

    const formData = init.body as FormData
    expect(formData.get('editionId')).toBe('e1')
    expect(formData.get('file')).toBeInstanceOf(Blob)
    expect(formData.get('preview')).toBeInstanceOf(Blob)
  })

  it('uses provided filename when given', async () => {
    const dto = {
      id: 'p2',
      editionId: 'e1',
      userId: 'u1',
      bytes: 2048,
      previewBytes: 1024,
      width: 1024,
      height: 768,
      isTitle: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    }

    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(dto))
    vi.stubGlobal('fetch', mockFetch)

    // Create File objects with specific names to verify they are passed through.
    const file = new File(['fake-jpeg'], 'custom.jpg', { type: 'image/jpeg' })
    const previewBlob = new Blob(['fake-preview'], { type: 'image/jpeg' })

    await uploadPhoto({
      editionId: 'e1',
      file,
      preview: previewBlob,
      filename: 'custom.jpg',
    })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    const formData = init.body as FormData
    // The file entry should be present with the correct filename.
    const filePart = formData.get('file') as File
    expect(filePart).toBeInstanceOf(File)
    expect(filePart.name).toBe('custom.jpg')
    // Preview part should also be present.
    expect(formData.get('preview')).toBeInstanceOf(Blob)
  })

  it('propagates ApiError from apiFetch on failure', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: 'VALIDATION_ERROR', message: 'Invalid file' } }, 400),
      )
    vi.stubGlobal('fetch', mockFetch)

    const fileBlob = new Blob(['fake-jpeg'], { type: 'image/jpeg' })
    const previewBlob = new Blob(['fake-preview'], { type: 'image/jpeg' })

    await expect(
      uploadPhoto({
        editionId: 'e1',
        file: fileBlob,
        preview: previewBlob,
      }),
    ).rejects.toThrow(ApiError)
  })

  it('network rejection throws NetworkError', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', mockFetch)

    const fileBlob = new Blob(['fake-jpeg'], { type: 'image/jpeg' })
    const previewBlob = new Blob(['fake-preview'], { type: 'image/jpeg' })

    await expect(
      uploadPhoto({
        editionId: 'e1',
        file: fileBlob,
        preview: previewBlob,
      }),
    ).rejects.toThrow(NetworkError)
  })
})

describe('photoUrl', () => {
  it('builds URL for full photo', () => {
    expect(photoUrl('p1')).toBe('/api/photos/p1')
  })

  it('builds URL for preview when flag is true', () => {
    expect(photoUrl('p1', true)).toBe('/api/photos/p1/preview')
  })

  it('URL-encodes special characters in photoId', () => {
    expect(photoUrl('p/special')).toBe('/api/photos/p%2Fspecial')
    expect(photoUrl('p?query=1', true)).toBe('/api/photos/p%3Fquery%3D1/preview')
  })
})
