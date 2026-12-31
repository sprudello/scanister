import { createInvite } from './invites'
import { ApiError } from './client'
import { NetworkError } from '../lib/errors'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const createdInvite = {
  id: 'invite-1',
  token: 'token-123',
  url: 'https://example.test/invite/token-123',
  expiresAt: '2026-12-31T12:00:00Z',
}

describe('createInvite', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs /api/invites with credentials and returns the parsed invite', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse(createdInvite))
    vi.stubGlobal('fetch', mockFetch)

    await expect(createInvite()).resolves.toEqual(createdInvite)

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0][0]).toBe('/api/invites')
    const init = mockFetch.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
  })

  it('propagates ApiError on an error response', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { code: 'UNAUTHENTICATED', message: 'Sign in required' } }, 401),
        ),
    )

    const error = await createInvite().catch((err: unknown) => err)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Sign in required',
    })
  })

  it('throws NetworkError when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(createInvite()).rejects.toBeInstanceOf(NetworkError)
  })
})
