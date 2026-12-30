import { addToWishlist, getWishlist, removeFromWishlist } from './wishlist'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const wishlistItem = {
  editionId: 'e1',
  editionType: 'SPECIAL',
  editionName: '330ml',
  brandId: 'b1',
  brandName: 'Red Bull',
  flavourId: 'f1',
  flavourName: 'Original',
  titlePhotoId: 'p1',
  discovererId: 'u1',
  discovererName: 'Alice',
  ownerCount: 2,
  owners: [{ userId: 'u1', displayName: 'Alice', isDiscoverer: true }],
  places: [
    {
      userId: 'u1',
      displayName: 'Alice',
      placeText: 'Berlin, Germany',
      placeCountry: 'DE',
      foundAt: '2026-01-01T10:00:00.000Z',
    },
  ],
  createdAt: '2026-01-01T10:00:01.000Z',
}

describe('getWishlist', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/wishlist and returns WishlistItem[]', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([wishlistItem]))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getWishlist()

    expect(result).toHaveLength(1)
    expect(result[0]).toEqual(wishlistItem)
    expect(mockFetch).toHaveBeenCalledWith('/api/wishlist', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('addToWishlist', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PUTs /api/wishlist/{editionId} and returns the resulting item', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(wishlistItem))
    vi.stubGlobal('fetch', mockFetch)

    const result = await addToWishlist('e1')

    expect(result).toEqual(wishlistItem)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/wishlist/e1')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('PUT')
    expect(init.credentials).toBe('include')
    expect(init.body).toBeUndefined()
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('URL-encodes special characters in the editionId', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(wishlistItem))
    vi.stubGlobal('fetch', mockFetch)

    await addToWishlist('e/special id')

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/wishlist/e%2Fspecial%20id',
      expect.objectContaining({ method: 'PUT' }),
    )
  })

  it('throws ApiError with code EDITION_NOT_FOUND on 404', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: 'EDITION_NOT_FOUND', message: 'Edition not found' } }, 404),
      )
    vi.stubGlobal('fetch', mockFetch)

    await expect(addToWishlist('missing')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      code: 'EDITION_NOT_FOUND',
    })
  })
})

describe('removeFromWishlist', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('DELETEs /api/wishlist/{editionId} and returns the removal result', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ editionId: 'e1', removed: true }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await removeFromWishlist('e1')

    expect(result).toEqual({ editionId: 'e1', removed: true })
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/wishlist/e1')
    const init = call[1] as RequestInit
    expect(init.method).toBe('DELETE')
    expect(init.credentials).toBe('include')
  })

  it('URL-encodes special characters in the editionId', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ editionId: 'x', removed: false }))
    vi.stubGlobal('fetch', mockFetch)

    await removeFromWishlist('e/special id')

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/wishlist/e%2Fspecial%20id',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('returns removed false for an unknown edition (always HTTP 200)', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ editionId: 'e1', removed: false }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await removeFromWishlist('e1')

    expect(result).toEqual({ editionId: 'e1', removed: false })
  })
})
