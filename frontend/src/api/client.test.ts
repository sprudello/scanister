import { apiFetch, apiJson, ApiError } from './client'
import { NetworkError } from '../lib/errors'
import { UNAUTHORIZED_EVENT, CACHED_USER_KEY, saveCachedUser } from '../auth/authCache'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns parsed JSON on success', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ id: '1', name: 'Test' }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await apiFetch<{ id: string; name: string }>('/api/test')

    expect(result).toEqual({ id: '1', name: 'Test' })
    expect(mockFetch).toHaveBeenCalledWith('/api/test', {
      body: undefined,
      headers: {},
      credentials: 'include',
    })
  })

  it('returns undefined for 204 No Content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))

    const result = await apiFetch<void>('/api/test')

    expect(result).toBeUndefined()
  })

  it('returns undefined for an empty body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 200, headers: {} })),
    )

    const result = await apiFetch<void>('/api/test')

    expect(result).toBeUndefined()
  })

  it('throws ApiError with status, code, message and details on non-ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: 'DUPLICATE_BRAND',
              message: 'Brand already exists',
              existingBrandId: '123',
            },
          },
          409,
        ),
      ),
    )

    try {
      await apiFetch('/api/catalog/brands')
      expect.unreachable('should have thrown')
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      const apiError = error as ApiError
      expect(apiError.status).toBe(409)
      expect(apiError.code).toBe('DUPLICATE_BRAND')
      expect(apiError.message).toBe('Brand already exists')
      expect(apiError.details).toEqual({ existingBrandId: '123' })
    }
  })

  it('falls back to statusText when no error JSON is present', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(null, { status: 500, statusText: 'Internal Server Error' }),
        ),
    )

    try {
      await apiFetch('/api/test')
      expect.unreachable('should have thrown')
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      const apiError = error as ApiError
      expect(apiError.status).toBe(500)
      expect(apiError.code).toBe('ERROR')
      expect(apiError.message).toBe('Internal Server Error')
    }
  })

  it('calls notifyUnauthorized and dispatches UNAUTHORIZED_EVENT on 401 UNAUTHENTICATED', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } },
            401,
          ),
        ),
    )

    // Seed the cache so we can verify it is cleared by notifyUnauthorized.
    saveCachedUser({ id: '1', displayName: 'Alice', role: 'ADMIN' })
    expect(window.localStorage.getItem(CACHED_USER_KEY)).not.toBeNull()

    const unauthorizedHandler = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)

    try {
      await expect(apiFetch('/api/test')).rejects.toThrow('Authentication required')
    } finally {
      window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)
    }

    expect(unauthorizedHandler).toHaveBeenCalled()
    // notifyUnauthorized clears the cached user before dispatching the event.
    expect(window.localStorage.getItem(CACHED_USER_KEY)).toBeNull()
  })

  it('does not call notifyUnauthorized on 401 with a non-UNAUTHENTICATED code', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: 'CHALLENGE_INVALID', message: 'Passkey challenge invalid' } },
            401,
          ),
        ),
    )

    saveCachedUser({ id: '1', displayName: 'Alice', role: 'ADMIN' })
    expect(window.localStorage.getItem(CACHED_USER_KEY)).not.toBeNull()

    const unauthorizedHandler = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)

    try {
      await expect(apiFetch('/api/test')).rejects.toThrow('Passkey challenge invalid')
    } finally {
      window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)
    }

    expect(unauthorizedHandler).not.toHaveBeenCalled()
    // The cached user must survive a non-session 401.
    expect(window.localStorage.getItem(CACHED_USER_KEY)).not.toBeNull()
  })

  it('throws NetworkError on fetch rejection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Load failed')))

    await expect(apiFetch('/api/test')).rejects.toThrow(NetworkError)
  })

  it('auto-serializes plain object body to JSON with Content-Type header', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await apiFetch('/api/test', {
      method: 'POST',
      body: { name: 'Test' },
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/test')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.body).toBe(JSON.stringify({ name: 'Test' }))
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('passes FormData body through without serialization', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    const formData = new FormData()
    formData.append('file', 'test')

    await apiFetch('/api/test', {
      method: 'POST',
      body: formData,
    })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.body).toBe(formData)
    // FormData should not get Content-Type set automatically (browser sets it with boundary).
    expect(init.headers['Content-Type']).toBeUndefined()
  })

  it('passes string body through without serialization', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await apiFetch('/api/test', {
      method: 'POST',
      body: 'raw string',
    })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.body).toBe('raw string')
    expect(init.headers['Content-Type']).toBeUndefined()
  })

  it('does not override Content-Type if caller provides one', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await apiFetch('/api/test', {
      method: 'POST',
      body: { name: 'Test' },
      headers: { 'Content-Type': 'text/plain' },
    })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.headers['Content-Type']).toBe('text/plain')
  })

  it('supports AbortSignal via options', async () => {
    const controller = new AbortController()
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await apiFetch('/api/test', { signal: controller.signal })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.signal).toBe(controller.signal)
  })
})

describe('apiJson', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('serializes body as JSON and sets Content-Type application/json', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ id: '1' }))
    vi.stubGlobal('fetch', mockFetch)

    await apiJson<{ id: string }>('/api/test', {
      method: 'POST',
      body: { name: 'Test' },
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/test')
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.body).toBe(JSON.stringify({ name: 'Test' }))
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('works without a body (GET)', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await apiJson<{ ok: boolean }>('/api/test')

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.body).toBeUndefined()
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('supports AbortSignal', async () => {
    const controller = new AbortController()
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await apiJson('/api/test', { signal: controller.signal })

    const call = mockFetch.mock.calls[0]
    const init = call[1] as RequestInit & { headers: Record<string, string> }
    expect(init.signal).toBe(controller.signal)
  })
})
