import { ApiError } from '../api/client'
import { NetworkError } from '../lib/errors'
import { RateLimiter } from '../lib/rateLimiter'
import { EAN_CACHE_KEY, EAN_CACHE_TTL_MS } from '../offline/eanCache'
import type { EanLookup } from '../api/catalog'
import type { EanLookupOutcome } from './EanLookup'
import {
  OFF_APP_NAME,
  OFF_APP_UUID_KEY,
  OFF_APP_VERSION,
  getOrCreateAppUuid,
  resolveEan,
} from './EanLookup'

/** Flush pending microtasks without advancing fake timers. */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve()
  }
}

const localResult: EanLookup = {
  code: '4006381333931',
  targets: [
    {
      flavourId: 'flavour-1',
      editionId: 'edition-1',
      source: 'OURS',
      createdBy: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      flavour: null,
      edition: {
        id: 'edition-1',
        flavourId: 'flavour-1',
        brandId: 'brand-1',
        brandName: 'Test Brand',
        flavourName: 'Test Flavour',
        name: 'Test Edition',
        normalizedName: 'test edition',
      },
    },
  ],
  flavourId: null,
  editionId: 'edition-1',
  source: 'OURS',
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  existing: false,
  flavour: null,
  edition: {
    id: 'edition-1',
    flavourId: 'flavour-1',
    brandId: 'brand-1',
    brandName: 'Test Brand',
    flavourName: 'Test Flavour',
    name: 'Test Edition',
    normalizedName: 'test edition',
  },
}

const notFoundError = new ApiError(404, 'EAN_NOT_FOUND', 'EAN not found')

function offResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: () => Promise.resolve(body),
  } as Response
}

const offProductJson = {
  status: 1,
  product: {
    code: '4006381333931',
    product_name: 'Test Product',
    brands: 'Test Brand, Other Brand',
    quantity: '330 ml',
    image_front_url: 'https://images.openfoodfacts.org/front.jpg',
    image_front_small_url: 'https://images.openfoodfacts.org/small.jpg',
  },
}

function unlimitedLimiter(): RateLimiter {
  return new RateLimiter(1_000, 60_000)
}

describe('resolveEan', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the local result without calling OFF when found locally', async () => {
    const fetchMock = vi.mocked(fetch)
    const lookupEan = vi.fn().mockResolvedValue(localResult)

    const outcome = await resolveEan('4006381333931', {
      lookupEan,
      fetchFn: fetchMock,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'local', ean: localResult })
    expect(lookupEan).toHaveBeenCalledWith('4006381333931')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fetches OFF with the documented query params when the EAN is unknown locally', async () => {
    const fetchMock = vi.fn().mockResolvedValue(offResponse(offProductJson))
    const lookupEan = vi.fn().mockRejectedValue(notFoundError)

    const outcome = await resolveEan('4006381333931', {
      lookupEan,
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({
      status: 'off',
      cached: false,
      product: {
        code: '4006381333931',
        name: 'Test Product',
        brands: ['Test Brand', 'Other Brand'],
        quantity: '330 ml',
        imageUrl: 'https://images.openfoodfacts.org/front.jpg',
      },
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('https://world.openfoodfacts.org/api/v3/product/4006381333931.json?')
    expect(url).toContain(`app_name=${OFF_APP_NAME}`)
    expect(url).toContain(`app_version=${OFF_APP_VERSION}`)
    expect(url).toContain('app_uuid=')
    expect(url).toContain(
      `fields=${encodeURIComponent('product_name,brands,quantity,image_front_url,image_front_small_url,code')}`,
    )
    expect(init.headers).toMatchObject({ Accept: 'application/json' })
  })

  it('caches OFF responses and serves the second call from cache without fetching', async () => {
    const fetchMock = vi.fn().mockResolvedValue(offResponse(offProductJson))
    const lookupEan = vi.fn().mockRejectedValue(notFoundError)
    const deps = {
      lookupEan,
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    }

    const first = await resolveEan('4006381333931', deps)
    expect(first.status).toBe('off')
    if (first.status !== 'off') throw new Error('expected off outcome')

    const second = await resolveEan('4006381333931', { ...deps, lookupEan })
    if (second.status !== 'off') throw new Error('expected off outcome')
    expect(second).toEqual({ status: 'off', product: first.product, cached: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('serves cached OFF data when the server is unreachable (NetworkError)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(offResponse(offProductJson))
    const lookupEan = vi.fn().mockRejectedValue(notFoundError)

    await resolveEan('4006381333931', {
      lookupEan,
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    const offlineLookup = vi.fn().mockRejectedValue(new NetworkError())
    const outcome = await resolveEan('4006381333931', {
      lookupEan: offlineLookup,
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome.status).toBe('off')
    if (outcome.status === 'off') {
      expect(outcome.cached).toBe(true)
      expect(outcome.product.name).toBe('Test Product')
    }
  })

  it('returns offline when the server is unreachable and nothing is cached', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(new NetworkError()),
      fetchFn: vi.fn() as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'offline' })
  })

  it('returns error for a non-404 API failure on the local lookup', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(new ApiError(500, 'ERROR', 'boom')),
      fetchFn: vi.fn() as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'error' })
  })

  it('returns not-found when OFF answers 404', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(offResponse({}, 404)) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'not-found' })
  })

  it('returns not-found when OFF reports status failure in the body', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi
        .fn()
        .mockResolvedValue(
          offResponse({ status: 0, status_verbose: 'product not found' }),
        ) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'not-found' })
  })

  it('returns not-found when the product has no name and no brands', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(
        offResponse({
          status: 1,
          product: { code: '4006381333931', product_name: '', brands: '' },
        }),
      ) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'not-found' })
  })

  it('returns rate-limited with the Retry-After header when OFF answers 429', async () => {
    const response = offResponse({}, 429)
    response.headers.set('Retry-After', '30')

    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(response) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'rate-limited', retryAfterMs: 30_000 })
  })

  it('blocks the limiter after a 429 so the next lookup is refused without fetching', async () => {
    let now = 1_000
    const response = offResponse({}, 429)
    response.headers.set('Retry-After', '120')
    const fetchMock = vi.fn().mockResolvedValue(response)
    const limiter = new RateLimiter(1_000, 60_000, () => now)

    const first = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: limiter,
      now: () => now,
    })
    expect(first).toEqual({ status: 'rate-limited', retryAfterMs: 120_000 })

    // Immediately after: the cooldown refuses before any fetch happens.
    const second = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: limiter,
      now: () => now,
    })
    expect(second.status).toBe('rate-limited')
    if (second.status === 'rate-limited') {
      expect(second.retryAfterMs).toBe(120_000)
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // After the cooldown passes, a fetch happens again.
    now += 120_001
    const third = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: limiter,
      now: () => now,
    })
    expect(third.status).toBe('rate-limited') // still 429 from the mock
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('parses an HTTP-date Retry-After header into milliseconds', async () => {
    const now = Date.parse('2026-01-01T00:00:00.000Z')
    const response = offResponse({}, 429)
    response.headers.set('Retry-After', 'Thu, 01 Jan 2026 00:02:00 GMT')

    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(response) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
      now: () => now,
    })

    expect(outcome).toEqual({ status: 'rate-limited', retryAfterMs: 120_000 })
  })

  it('short-circuits before fetching when the limiter is blocked by a cooldown', async () => {
    const fetchMock = vi.fn()
    const limiter = new RateLimiter(1_000, 60_000, () => 500)
    limiter.blockFor(10_000)

    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: limiter,
      now: () => 500,
    })

    expect(outcome).toEqual({ status: 'rate-limited', retryAfterMs: 10_000 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('defaults to 60s when OFF answers 429 without a usable Retry-After header', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(offResponse({}, 429)) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'rate-limited', retryAfterMs: 60_000 })
  })

  it('returns error when OFF answers 5xx', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(offResponse({}, 500)) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'error' })
  })

  it('returns offline when the OFF fetch rejects with a TypeError', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi
        .fn()
        .mockRejectedValue(new TypeError('Failed to fetch')) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'offline' })
  })

  it('returns error when the OFF fetch rejects with a non-network error while online', async () => {
    const onLineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)

    try {
      const outcome = await resolveEan('4006381333931', {
        lookupEan: vi.fn().mockRejectedValue(notFoundError),
        fetchFn: vi.fn().mockRejectedValue(new Error('weird')) as unknown as typeof fetch,
        rateLimiter: unlimitedLimiter(),
      })

      expect(outcome).toEqual({ status: 'error' })
    } finally {
      onLineSpy.mockRestore()
    }
  })

  it('returns offline when the OFF fetch rejects and the browser reports offline', async () => {
    const onLineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

    try {
      const outcome = await resolveEan('4006381333931', {
        lookupEan: vi.fn().mockRejectedValue(notFoundError),
        fetchFn: vi.fn().mockRejectedValue(new Error('weird')) as unknown as typeof fetch,
        rateLimiter: unlimitedLimiter(),
      })

      expect(outcome).toEqual({ status: 'offline' })
    } finally {
      onLineSpy.mockRestore()
    }
  })

  it('returns error when the OFF response body is not valid JSON', async () => {
    const response = {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.reject(new SyntaxError('Unexpected token')),
    } as unknown as Response

    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(response) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'error' })
  })

  it('returns rate-limited when the client-side limiter is exhausted', async () => {
    let now = 0
    const limiter = new RateLimiter(2, 1_000, () => now)
    const fetchMock = vi.fn().mockResolvedValue(offResponse({}))

    // Exhaust the limiter: two accepted requests fill the window.
    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.tryAcquire()).toBe(true)

    // Advance inside the window so the oldest request (t=0) has not expired.
    now = 500

    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: limiter,
      now: () => now,
    })

    expect(outcome.status).toBe('rate-limited')
    if (outcome.status === 'rate-limited') {
      // Oldest accepted request was at t=0 in a 1s window; 500ms elapsed.
      expect(outcome.retryAfterMs).toBe(500)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stores the product in the local cache with TTL expiry', async () => {
    const now = 5_000
    await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(offResponse(offProductJson)) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
      now: () => now,
    })

    const stored = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as {
      '4006381333931'?: { value: { name: string }; expiresAt: number }
    }
    const entry = stored['4006381333931']
    expect(entry).toBeDefined()
    expect(entry?.value.name).toBe('Test Product')
    expect(entry?.expiresAt).toBe(now + EAN_CACHE_TTL_MS)
  })

  it('falls back to image_front_small_url when no front image exists', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(
        offResponse({
          status: 1,
          product: {
            code: '4006381333931',
            product_name: 'Small Only',
            brands: '',
            image_front_small_url: 'https://images.openfoodfacts.org/small.jpg',
          },
        }),
      ) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome.status).toBe('off')
    if (outcome.status === 'off') {
      expect(outcome.product.imageUrl).toBe('https://images.openfoodfacts.org/small.jpg')
      expect(outcome.product.brands).toEqual([])
      expect(outcome.product.quantity).toBeNull()
    }
  })

  it('only ever calls the local API and OFF directly, never a server proxy', async () => {
    const fetchMock = vi.fn().mockResolvedValue(offResponse(offProductJson))

    await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    // The OFF call goes to the public OFF host, not to our own /api.
    expect(url.startsWith('https://world.openfoodfacts.org/')).toBe(true)
    expect(url).not.toContain('/api/eans')
  })

  it('returns not-found for an invalid EAN code without any lookup, fetch or cache use', async () => {
    const lookupEan = vi.fn().mockRejectedValue(notFoundError)
    const fetchMock = vi.fn()
    const limiter = new RateLimiter(1_000, 60_000)

    const outcome = await resolveEan('not-a-code', {
      lookupEan,
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: limiter,
    })

    expect(outcome).toEqual({ status: 'not-found' })
    expect(lookupEan).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    // The limiter was never touched (no request recorded).
    expect(limiter.remaining()).toBe(1_000)
  })

  it('returns not-found for a code of the wrong length', async () => {
    const lookupEan = vi.fn().mockRejectedValue(notFoundError)

    const outcome = await resolveEan('12345', {
      lookupEan,
      fetchFn: vi.fn() as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome).toEqual({ status: 'not-found' })
    expect(lookupEan).not.toHaveBeenCalled()
  })

  it('sanitizes a hostile OFF image URL to null', async () => {
    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: vi.fn().mockResolvedValue(
        offResponse({
          status: 1,
          product: {
            code: '4006381333931',
            product_name: 'Evil Image',
            brands: '',
            image_front_url: 'http://evil.example.com/x.jpg',
          },
        }),
      ) as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    expect(outcome.status).toBe('off')
    if (outcome.status === 'off') {
      expect(outcome.product.imageUrl).toBeNull()
    }
  })
})

describe('resolveEan timeout and abort', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** fetch mock that rejects when the request signal aborts (like real fetch). */
  function neverResolvingFetch(): ReturnType<typeof vi.fn> {
    return vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'))
          return
        }
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
          once: true,
        })
      })
    })
  }

  it('returns error and leaves no pending timer when the OFF fetch times out', async () => {
    const fetchMock = neverResolvingFetch()
    let outcome: EanLookupOutcome | undefined
    void resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
      timeoutMs: 5_000,
    }).then((result) => {
      outcome = result
    })

    // Before the timeout nothing has resolved yet.
    await flushMicrotasks()
    expect(outcome).toBeUndefined()

    vi.advanceTimersByTime(5_000)
    await flushMicrotasks()

    expect(outcome).toEqual({ status: 'error' })
    // The timeout timer fired and was not re-armed.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('returns error when the external signal aborts the OFF request', async () => {
    const fetchMock = neverResolvingFetch()
    const controller = new AbortController()
    let outcome: EanLookupOutcome | undefined
    void resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
      signal: controller.signal,
    }).then((result) => {
      outcome = result
    })

    await flushMicrotasks()
    expect(outcome).toBeUndefined()

    controller.abort()
    await flushMicrotasks()

    expect(outcome).toEqual({ status: 'error' })
    // The timeout timer was cleared in the finally block.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('returns error immediately when the external signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetchMock = vi.fn()

    const outcome = await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
      signal: controller.signal,
    })

    expect(outcome).toEqual({ status: 'error' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('passes the internal abort signal to fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue(offResponse(offProductJson))

    await resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
    })

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('does not cache or block after a timeout', async () => {
    const fetchMock = neverResolvingFetch()
    void resolveEan('4006381333931', {
      lookupEan: vi.fn().mockRejectedValue(notFoundError),
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: unlimitedLimiter(),
      timeoutMs: 1_000,
    })

    vi.advanceTimersByTime(1_000)
    await flushMicrotasks()

    // Nothing was written to the cache.
    expect(window.localStorage.getItem(EAN_CACHE_KEY)).toBeNull()
  })
})

describe('getOrCreateAppUuid', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('creates and persists a UUID on first use', () => {
    const uuid = getOrCreateAppUuid()

    expect(uuid).toBeTruthy()
    expect(window.localStorage.getItem(OFF_APP_UUID_KEY)).toBe(uuid)
  })

  it('returns the same UUID between calls', () => {
    const first = getOrCreateAppUuid()
    const second = getOrCreateAppUuid()

    expect(second).toBe(first)
  })

  it('generates a fallback UUID when crypto.randomUUID is unavailable', () => {
    vi.stubGlobal('crypto', {})

    const uuid = getOrCreateAppUuid()

    expect(uuid).toMatch(/^[0-9a-f]{32}$/)
    vi.unstubAllGlobals()
  })

  it('still returns a UUID when localStorage is unavailable', () => {
    const getItem = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    const setItem = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })

    expect(() => getOrCreateAppUuid()).not.toThrow()
    expect(getOrCreateAppUuid()).toBeTruthy()

    getItem.mockRestore()
    setItem.mockRestore()
  })
})
