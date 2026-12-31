import { getPushPreferences, updatePushPreferences } from './pushPreferences'
import { ApiError } from './client'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const prefs = { discoveries: true, finds: false, achievements: true, ranking: false }

describe('getPushPreferences', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs /api/push/preferences with credentials include', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(prefs))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getPushPreferences()).resolves.toEqual(prefs)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/push/preferences')
    expect((call[1] as RequestInit).credentials).toBe('include')
  })

  it('throws ApiError 401 on unauthenticated response', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(async () =>
          jsonResponse(
            { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } },
            401,
          ),
        ),
    )

    let caught: unknown
    try {
      await getPushPreferences()
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).status).toBe(401)
    expect((caught as ApiError).code).toBe('UNAUTHENTICATED')
    expect((caught as ApiError).name).toBe('ApiError')
  })
})

describe('updatePushPreferences', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PATCHes a partial body and returns the updated preferences', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(prefs))
    vi.stubGlobal('fetch', mockFetch)

    await expect(updatePushPreferences({ finds: true })).resolves.toEqual(prefs)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/push/preferences')
    const init = call[1] as RequestInit
    expect(init.method).toBe('PATCH')
    expect(init.credentials).toBe('include')
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' })
    expect(JSON.parse(String(init.body))).toEqual({ finds: true })
  })

  it('PATCHes all four keys when given a full patch', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(prefs))
    vi.stubGlobal('fetch', mockFetch)

    await updatePushPreferences({
      discoveries: true,
      finds: true,
      achievements: true,
      ranking: true,
    })

    expect(JSON.parse(String((mockFetch.mock.calls[0][1] as RequestInit).body))).toEqual({
      discoveries: true,
      finds: true,
      achievements: true,
      ranking: true,
    })
  })

  it('throws ApiError on 400 validation error', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(async () =>
          jsonResponse({ error: { code: 'VALIDATION_ERROR', message: 'Invalid preference' } }, 400),
        ),
    )

    let caught: unknown
    try {
      await updatePushPreferences({ finds: 'yes' as unknown as boolean })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).status).toBe(400)
    expect((caught as ApiError).code).toBe('VALIDATION_ERROR')
  })

  it('throws ApiError 401 on unauthenticated response', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(async () =>
          jsonResponse(
            { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } },
            401,
          ),
        ),
    )

    let caught: unknown
    try {
      await updatePushPreferences({ finds: true })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).status).toBe(401)
    expect((caught as ApiError).code).toBe('UNAUTHENTICATED')
  })
})
