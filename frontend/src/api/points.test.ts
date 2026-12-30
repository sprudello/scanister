import { getMyPoints, getRanking } from './points'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const myPointsDto = {
  score: 42,
  rank: 3,
  discoveries: 5,
  activeMembers: 8,
  raritySum: 30,
  bonusSum: 12,
  breakdown: [
    {
      editionId: 'e1',
      editionName: '330ml',
      brandId: 'b1',
      brandName: 'Red Bull',
      flavourId: 'fl1',
      flavourName: 'Original',
      rarity: 4,
      owners: 2,
      activeMembers: 8,
      bonus: 10,
    },
  ],
  rarityExplanation: 'Rarity is based on how many friends own the edition.',
}

const rankingDto = [
  {
    rank: 1,
    userId: 'u1',
    displayName: 'Alice',
    role: 'MEMBER',
    user: { id: 'u1', displayName: 'Alice', role: 'MEMBER' },
    points: 100,
    ownedCount: 10,
    discoveries: 8,
    isCurrentUser: false,
  },
]

describe('getMyPoints', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/points/me with credentials include and returns MyPoints', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(myPointsDto))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getMyPoints()

    expect(result).toEqual(myPointsDto)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/points/me')
    const init = call[1] as RequestInit
    expect(init.credentials).toBe('include')
  })

  it('throws ApiError with code ERROR on non-ok response', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({}, 500))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getMyPoints()).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      code: 'ERROR',
    })
  })
})

describe('getRanking', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/ranking with credentials include and returns RankingEntry[]', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(rankingDto))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getRanking()

    expect(result).toHaveLength(1)
    expect(result[0]).toEqual(rankingDto[0])
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/ranking')
    const init = call[1] as RequestInit
    expect(init.credentials).toBe('include')
  })

  it('throws ApiError with code ERROR on non-ok response', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({}, 500))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getRanking()).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      code: 'ERROR',
    })
  })
})
