import { wipeAllData, WIPE_CONFIRMATION_PHRASE } from './admin'
import { ApiError } from './client'
import { NetworkError } from '../lib/errors'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('wipeAllData', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs /api/admin/wipe with the confirmation phrase and credentials', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await expect(wipeAllData(WIPE_CONFIRMATION_PHRASE)).resolves.toEqual({ ok: true })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0][0]).toBe('/api/admin/wipe')
    const init = mockFetch.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    expect(JSON.parse(init.body as string)).toEqual({ confirmPhrase: 'WIPE ALL DATA' })
  })

  it('rejects with a 401 ApiError when unauthenticated', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { code: 'UNAUTHENTICATED', message: 'Not signed in' } }, 401),
        ),
    )

    const error = await wipeAllData(WIPE_CONFIRMATION_PHRASE).catch((err: unknown) => err)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
  })

  it('rejects with a 403 ApiError for non-admin members', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: 'ADMIN_REQUIRED', message: 'Admin access required' } },
            403,
          ),
        ),
    )

    await expect(wipeAllData(WIPE_CONFIRMATION_PHRASE)).rejects.toMatchObject({
      status: 403,
      code: 'ADMIN_REQUIRED',
    })
  })

  it('rejects with a 400 ApiError on a confirmation mismatch', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: 'CONFIRMATION_MISMATCH',
              message: 'Confirmation phrase does not match',
            },
          },
          400,
        ),
      ),
    )

    await expect(wipeAllData('wipe all data')).rejects.toMatchObject({
      status: 400,
      code: 'CONFIRMATION_MISMATCH',
    })
  })

  it('rejects with a NetworkError when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const error = await wipeAllData(WIPE_CONFIRMATION_PHRASE).catch((err: unknown) => err)
    expect(error).toBeInstanceOf(NetworkError)
  })
})
