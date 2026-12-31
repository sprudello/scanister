import { getFeed } from './feed'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const pageDto = {
  events: [
    {
      id: 'e1',
      type: 'DISCOVERY',
      actorUserId: 'u1',
      actorName: 'Alice',
      editionId: 'ed1',
      editionName: 'Original',
      editionAvailable: true,
      meta: {},
      createdAt: '2026-12-30T12:00:00Z',
    },
  ],
  nextCursor: 'cursor-1',
}

describe('getFeed', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/feed with credentials include and returns the page', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(pageDto))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getFeed()

    expect(result).toEqual(pageDto)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/feed')
    expect((call[1] as RequestInit).credentials).toBe('include')
  })

  it('includes before and limit query params when given', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ events: [], nextCursor: null }))
    vi.stubGlobal('fetch', mockFetch)

    await getFeed({ before: 'abc-123', limit: 10 })

    expect(mockFetch.mock.calls[0][0]).toBe('/api/feed?before=abc-123&limit=10')
  })

  it('omits before when null and includes limit only', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ events: [], nextCursor: null }))
    vi.stubGlobal('fetch', mockFetch)

    await getFeed({ before: null, limit: 5 })

    expect(mockFetch.mock.calls[0][0]).toBe('/api/feed?limit=5')
  })

  it('omits limit when not given and URL-encodes before', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ events: [], nextCursor: null }))
    vi.stubGlobal('fetch', mockFetch)

    await getFeed({ before: 'a+b/c=' })

    expect(mockFetch.mock.calls[0][0]).toBe('/api/feed?before=a%2Bb%2Fc%3D')
  })

  it('throws ApiError on non-ok response', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({}, 500))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getFeed()).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      code: 'ERROR',
    })
  })
})
