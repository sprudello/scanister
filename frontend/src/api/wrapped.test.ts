import { getWrapped, getWrappedYears } from './wrapped'
import { ApiError } from './client'
import { NetworkError } from '../lib/errors'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const snapshot = {
  userId: 'u1',
  year: 2025,
  cansOwned: 3,
  discoveries: 1,
  rarestCan: null,
  favouriteBrand: null,
  bestPlace: null,
  achievementsEarned: [],
  rankInGroup: null,
  activeMembers: 2,
}

describe('getWrappedYears', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/wrapped/years with credentials and returns the years', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse([2025, 2024]))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getWrappedYears()).resolves.toEqual([2025, 2024])

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0][0]).toBe('/api/wrapped/years')
    expect((mockFetch.mock.calls[0][1] as RequestInit).credentials).toBe('include')
  })

  it('returns an empty array when no years are available', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse([])))
    await expect(getWrappedYears()).resolves.toEqual([])
  })

  it('propagates ApiError on a 401 response', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(
            jsonResponse({ error: { code: 'UNAUTHENTICATED', message: 'Sign in required' } }, 401),
          ),
        ),
    )
    let caught: unknown
    try {
      await getWrappedYears()
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Sign in required',
    })
  })

  it('throws NetworkError when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(getWrappedYears()).rejects.toBeInstanceOf(NetworkError)
  })
})

describe('getWrapped', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/wrapped/{year} with credentials and returns the snapshot', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(snapshot))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getWrapped(2025)).resolves.toEqual(snapshot)

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0][0]).toBe('/api/wrapped/2025')
    expect((mockFetch.mock.calls[0][1] as RequestInit).credentials).toBe('include')
  })

  it('propagates ApiError with status and code for a rejected year', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Wrapped is only available for completed years',
            },
          },
          400,
        ),
      ),
    )
    await expect(getWrapped(2026)).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      code: 'VALIDATION_ERROR',
    })
  })

  it('throws NetworkError when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(getWrapped(2025)).rejects.toBeInstanceOf(NetworkError)
  })
})
