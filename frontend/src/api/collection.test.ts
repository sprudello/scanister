import { createFind, getMyCollection, getUserCollection } from './collection'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const findDto = {
  id: 'fnd1',
  editionId: 'e1',
  userId: 'u1',
  displayName: 'Alice',
  photoId: 'p1',
  clientFoundAt: '2026-01-01T10:00:00.000Z',
  effectiveFoundAt: '2026-01-01T10:00:00.000Z',
  receivedAt: '2026-01-01T10:00:01.000Z',
  placeText: 'Berlin, Germany',
  placeCountry: 'DE',
  discoveryBonus: 10,
  isDiscoverer: true,
  createdAt: '2026-01-01T10:00:01.000Z',
}

const collectionItem = {
  findId: 'fnd1',
  editionId: 'e1',
  editionName: '330ml',
  brandId: 'b1',
  brandName: 'Red Bull',
  flavourId: 'fl1',
  flavourName: 'Original',
  photoId: 'p1',
  titlePhotoId: 'p1',
  effectiveFoundAt: '2026-01-01T10:00:00.000Z',
  placeText: 'Berlin, Germany',
  placeCountry: 'DE',
  isDiscoverer: true,
  deleted: false,
}

describe('createFind', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs to /api/finds with the JSON body and returns FindDto', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(findDto))
    vi.stubGlobal('fetch', mockFetch)

    const result = await createFind({
      editionId: 'e1',
      photoId: 'p1',
      clientFoundAt: '2026-01-01T10:00:00.000Z',
      placeText: 'Berlin, Germany',
      placeCountry: 'DE',
    })

    expect(result).toEqual(findDto)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/finds')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({
      editionId: 'e1',
      photoId: 'p1',
      clientFoundAt: '2026-01-01T10:00:00.000Z',
      placeText: 'Berlin, Germany',
      placeCountry: 'DE',
    })
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('sends only editionId and photoId when optional fields are omitted', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(findDto))
    vi.stubGlobal('fetch', mockFetch)

    await createFind({ editionId: 'e1', photoId: 'p1' })

    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/finds')
    const init = call[1] as RequestInit
    expect(JSON.parse(String(init.body))).toEqual({ editionId: 'e1', photoId: 'p1' })
  })

  it('throws ApiError with code FIND_ALREADY_EXISTS on 409', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: 'FIND_ALREADY_EXISTS', message: 'You already have this edition' } },
          409,
        ),
      )
    vi.stubGlobal('fetch', mockFetch)

    await expect(createFind({ editionId: 'e1', photoId: 'p1' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'FIND_ALREADY_EXISTS',
    })
  })
})

describe('getMyCollection', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/collections/me and returns CollectionItem[]', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([collectionItem]))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getMyCollection()

    expect(result).toHaveLength(1)
    expect(result[0]).toEqual(collectionItem)
    expect(mockFetch).toHaveBeenCalledWith('/api/collections/me', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})

describe('getUserCollection', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/collections/{userId} with URL-encoded id', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([collectionItem]))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getUserCollection('u2')

    expect(result).toHaveLength(1)
    expect(mockFetch).toHaveBeenCalledWith('/api/collections/u2', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })

  it('URL-encodes special characters in the userId', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', mockFetch)

    await getUserCollection('u/special')

    expect(mockFetch).toHaveBeenCalledWith('/api/collections/u%2Fspecial', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })
})
