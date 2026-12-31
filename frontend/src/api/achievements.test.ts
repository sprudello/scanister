import { getAchievements, getMyAchievements } from './achievements'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const achievementDto = {
  code: 'FIRST_FIND',
  name: 'First Find',
  description: 'Find your first can.',
  icon: 'can',
  tier: 'BRONZE',
  secret: false,
  ruleType: 'FIRST_FIND',
  sortOrder: 1,
  earned: true,
  earnedAt: '2026-01-02T10:00:00Z',
  locked: false,
  progress: null,
}

const myAchievementsDto = {
  earnedCount: 1,
  totalCount: 50,
  achievements: [achievementDto],
}

describe('getAchievements', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/achievements with credentials include and returns Achievement[]', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([achievementDto]))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getAchievements()

    expect(result).toEqual([achievementDto])
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/achievements')
    const init = call[1] as RequestInit
    expect(init.credentials).toBe('include')
  })

  it('throws ApiError with code ERROR on non-ok response', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({}, 500))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getAchievements()).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      code: 'ERROR',
    })
  })
})

describe('getMyAchievements', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/achievements/me with credentials include and returns MyAchievements', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(myAchievementsDto))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getMyAchievements()

    expect(result).toEqual(myAchievementsDto)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/achievements/me')
    const init = call[1] as RequestInit
    expect(init.credentials).toBe('include')
  })

  it('throws ApiError with code ERROR on non-ok response', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({}, 500))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getMyAchievements()).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      code: 'ERROR',
    })
  })
})
