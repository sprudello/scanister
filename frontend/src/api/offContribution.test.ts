import { getOffContribution, contributeToOff } from './offContribution'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('offContribution api', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GETs eligibility for an edition', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ enabled: true, eligible: true, reason: 'ok' }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await getOffContribution('ed 1')

    expect(result).toEqual({ enabled: true, eligible: true, reason: 'ok' })
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0][0]).toBe('/api/catalog/editions/ed%201/off-contribution')
    expect((mockFetch.mock.calls[0][1] as RequestInit).credentials).toBe('include')
  })

  it('POSTs the contribution payload', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ status: 'sent' }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await contributeToOff('ed1', {
      size: '330ml',
      includePhoto: true,
      photoId: 'p1',
      photoConsent: true,
    })

    expect(result).toEqual({ status: 'sent' })
    const init = mockFetch.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({
      size: '330ml',
      includePhoto: true,
      photoId: 'p1',
      photoConsent: true,
    })
  })
})
