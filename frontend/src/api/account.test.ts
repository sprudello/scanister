import { deleteAccount } from './account'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('deleteAccount', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('DELETEs /api/account with the confirmation and credentials', async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', mockFetch)

    await expect(deleteAccount('Alice')).resolves.toBeUndefined()

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0][0]).toBe('/api/account')
    const init = mockFetch.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('DELETE')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(init.body as string)).toEqual({ confirmDisplayName: 'Alice' })
  })

  it('propagates server errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { code: 'CONFIRMATION_MISMATCH', message: 'Nope' } }, 400),
        ),
    )

    await expect(deleteAccount('alice')).rejects.toMatchObject({
      status: 400,
      code: 'CONFIRMATION_MISMATCH',
    })
  })
})
