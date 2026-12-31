import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import serviceWorkerTemplate from '../../public/service-worker.js?raw'
import { renderServiceWorkerSource } from './serviceWorkerManifest'

// ---- Harness types (no `any`; the worker source is evaluated with fakes) ----

type Listener = (event: unknown) => void

interface FakeEvent {
  request?: Request
  data?: unknown
  notification?: { close: () => void; data?: { url?: unknown } }
}

interface DispatchedEvent extends FakeEvent {
  waitUntilPromises: Promise<unknown>[]
  responded: () => Response | Promise<Response> | undefined
  waitUntil: (promise: Promise<unknown>) => void
  respondWith: (response: Response | Promise<Response>) => void
}

interface FakeClient {
  focus?: () => Promise<{ focused: boolean }>
  navigate?: (url: string) => Promise<unknown>
  postMessage: (message: unknown) => void
}

type PrecacheManifest = { version: string; critical: string[]; optional: string[] }

interface FakeSelf {
  location: { origin: string }
  addEventListener: (type: string, listener: Listener) => void
  skipWaiting: ReturnType<typeof vi.fn>
  clients: { claim: ReturnType<typeof vi.fn>; matchAll: ReturnType<typeof vi.fn> }
  registration: { showNotification: ReturnType<typeof vi.fn> }
}

interface HarnessOptions {
  /** Manifest embedded into the worker source via renderServiceWorkerSource. */
  manifest?: PrecacheManifest | null
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  clientsList?: FakeClient[]
  initialCaches?: Record<string, Record<string, Response>>
  failCriticalAddAll?: boolean
  failOptionalUrl?: string
}

interface Harness {
  listeners: Map<string, Listener[]>
  cachesStore: Map<string, Map<string, Response>>
  fetchMock: ReturnType<typeof vi.fn>
  warnSpy: ReturnType<typeof vi.spyOn>
  skipWaitingMock: ReturnType<typeof vi.fn>
  claimMock: ReturnType<typeof vi.fn>
  showNotificationMock: ReturnType<typeof vi.fn>
  openWindowMock: ReturnType<typeof vi.fn>
  matchAllMock: ReturnType<typeof vi.fn>
  putSpy: ReturnType<typeof vi.fn>
  dispatch: (type: string, event?: FakeEvent) => DispatchedEvent
  seedCache: (cacheName: string, url: string, response: Response) => void
}

const ORIGIN = 'https://scanister.test'

/** Normalize a cache key from RequestInfo | URL to a string. */
function cacheKey(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

function makeRequest(
  url: string,
  init?: { method?: string; headers?: Record<string, string>; cache?: RequestCache },
): Request {
  return new Request(url, {
    method: init?.method ?? 'GET',
    headers: init?.headers,
    cache: init?.cache,
  })
}

/** Build a request-like object for navigation (jsdom rejects `mode: 'navigate'`). */
function makeNavigationRequest(url: string): Request {
  return { url, method: 'GET', mode: 'navigate', headers: new Headers() } as unknown as Request
}

function createHarness(options: HarnessOptions = {}): Harness {
  const listeners = new Map<string, Listener[]>()
  const cachesStore = new Map<string, Map<string, Response>>()

  // Seed initial cache contents (e.g. stale caches for activate tests).
  if (options.initialCaches) {
    for (const [name, entries] of Object.entries(options.initialCaches)) {
      cachesStore.set(name, new Map(Object.entries(entries)))
    }
  }

  // Spy on cache.put so tests can assert dynamic caching without coupling to the store.
  const putSpy = vi.fn<(request: RequestInfo | URL, response: Response) => Promise<void>>(
    async () => {},
  )

  const fakeSelf: FakeSelf = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => {
      const list = listeners.get(type) ?? []
      list.push(listener)
      listeners.set(type, list)
    },
    skipWaiting: vi.fn(() => Promise.resolve()),
    clients: {
      claim: vi.fn(() => Promise.resolve()),
      matchAll: vi.fn(() => Promise.resolve(options.clientsList ?? [])),
    },
    registration: {
      showNotification: vi.fn(() => Promise.resolve()),
    },
  }

  const openWindowMock = vi.fn(() => Promise.resolve(null))

  const fakeCaches = {
    open: (name: string) => {
      if (!cachesStore.has(name)) cachesStore.set(name, new Map())
      const store = cachesStore.get(name)!
      return Promise.resolve({
        addAll: (urls: string[]) => {
          if (options.failCriticalAddAll) return Promise.reject(new Error('critical failed'))
          for (const url of urls) store.set(url, new Response('ok', { status: 200 }))
          return Promise.resolve()
        },
        add: (url: string) => {
          if (options.failOptionalUrl === url) return Promise.reject(new Error('quota exceeded'))
          store.set(url, new Response('ok', { status: 200 }))
          return Promise.resolve()
        },
        put: (request: RequestInfo | URL, response: Response) => {
          const key = cacheKey(request)
          store.set(key, response)
          putSpy(request, response)
          return Promise.resolve()
        },
        match: (input: RequestInfo | URL) => {
          const key = cacheKey(input)
          const hit = store.get(key)
          return Promise.resolve(hit)
        },
      })
    },
    match: (input: RequestInfo | URL) => {
      const key = cacheKey(input)
      for (const cache of cachesStore.values()) {
        const hit = cache.get(key)
        if (hit) return Promise.resolve(hit)
      }
      return Promise.resolve(undefined)
    },
    keys: () => Promise.resolve([...cachesStore.keys()]),
    delete: (name: string) => {
      cachesStore.delete(name)
      return Promise.resolve(true)
    },
  }

  const fetchMock = vi.fn(
    options.fetchImpl ?? (() => Promise.resolve(new Response('network', { status: 200 }))),
  )

  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

  // Build the worker source with the manifest embedded at the marker, then
  // evaluate it. The source is a classic script; `new Function` gives it its own
  // scope with our fakes as parameters.
  const source = renderServiceWorkerSource(serviceWorkerTemplate, options.manifest ?? TEST_MANIFEST)
  const runner = new Function('self', 'caches', 'fetch', 'URL', 'clients', source)
  runner(fakeSelf, fakeCaches, fetchMock, URL, {
    matchAll: (fakeSelf.clients as { matchAll: (...args: unknown[]) => Promise<unknown[]> })
      .matchAll,
    openWindow: openWindowMock,
  })

  const dispatch = (type: string, event?: FakeEvent): DispatchedEvent => {
    const waitUntilPromises: Promise<unknown>[] = []
    let responded: Response | Promise<Response> | undefined
    const fullEvent: DispatchedEvent = {
      request: event?.request,
      data: event?.data,
      notification: event?.notification,
      waitUntil: (promise: Promise<unknown>) => {
        waitUntilPromises.push(promise)
      },
      respondWith: (response: Response | Promise<Response>) => {
        responded = response
      },
      waitUntilPromises,
      responded: () => responded,
    }
    const list = listeners.get(type) ?? []
    for (const listener of list) listener(fullEvent)
    return fullEvent
  }

  const seedCache = (cacheName: string, url: string, response: Response) => {
    if (!cachesStore.has(cacheName)) cachesStore.set(cacheName, new Map())
    cachesStore.get(cacheName)!.set(url, response)
  }

  return {
    listeners,
    cachesStore,
    fetchMock,
    warnSpy,
    skipWaitingMock: fakeSelf.skipWaiting as ReturnType<typeof vi.fn>,
    claimMock: (fakeSelf.clients as { claim: ReturnType<typeof vi.fn> }).claim,
    showNotificationMock: (fakeSelf.registration as { showNotification: ReturnType<typeof vi.fn> })
      .showNotification,
    openWindowMock,
    matchAllMock: (fakeSelf.clients as { matchAll: ReturnType<typeof vi.fn> }).matchAll,
    putSpy,
    dispatch,
    seedCache,
  }
}

const TEST_MANIFEST = {
  version: 'v1-test',
  critical: [
    '/',
    '/index.html',
    '/manifest.json',
    '/offline.html',
    '/icon-192.png',
    '/icon-512.png',
    '/icon-maskable-512.png',
    '/assets/index-a.js',
  ],
  optional: ['/assets/ponyfill-a.js', '/wasm/zxing_reader.wasm'],
}

const CACHE_NAME = 'scanister-shell-v1-test'

async function settle(event: DispatchedEvent): Promise<void> {
  // Await the respondWith result first (if present) so any waitUntil calls
  // made inside the fetch handler's async work are captured before we drain.
  try {
    const r = event.responded()
    if (r) await r
  } catch {
    // Ignore rejections from respondWith; tests that expect them assert separately.
  }
  await Promise.allSettled(event.waitUntilPromises)
  // Drain again in case the first pass added new waitUntil promises.
  await Promise.allSettled(event.waitUntilPromises)
}

beforeEach(() => {
  vi.restoreAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('service worker evaluation', () => {
  it('throws when the raw template is evaluated without an embedded manifest', () => {
    const runner = new Function('self', 'caches', 'fetch', 'URL', 'clients', serviceWorkerTemplate)
    expect(() =>
      runner(
        { location: { origin: ORIGIN }, addEventListener: () => {} },
        { open: () => Promise.resolve({}), keys: () => Promise.resolve([]) },
        () => Promise.resolve(new Response()),
        URL,
        { matchAll: () => Promise.resolve([]) },
      ),
    ).toThrow('missing precache manifest')
  })

  it('embeds the manifest and uses a versioned cache name', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })

    const event = harness.dispatch('install')
    await settle(event)

    // Critical assets cached via addAll, optional individually.
    const cache = harness.cachesStore.get(CACHE_NAME)
    expect(cache).toBeDefined()
    for (const url of TEST_MANIFEST.critical) {
      expect(cache!.has(url)).toBe(true)
    }
    for (const url of TEST_MANIFEST.optional) {
      expect(cache!.has(url)).toBe(true)
    }
    // Install never calls skipWaiting; activation is controlled by SKIP_WAITING.
    expect(harness.skipWaitingMock).not.toHaveBeenCalled()
  })

  it('skips optional assets that fail and warns clients', async () => {
    const postMessage = vi.fn()
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      failOptionalUrl: '/wasm/zxing_reader.wasm',
      clientsList: [{ postMessage }],
    })

    const event = harness.dispatch('install')
    await settle(event)

    expect(harness.skipWaitingMock).not.toHaveBeenCalled()
    expect(harness.warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('/wasm/zxing_reader.wasm'),
      expect.anything(),
    )
    // matchAll asked for windows including uncontrolled clients.
    expect(harness.matchAllMock).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true })
    // PRECACHE_WARNING posted to mock client.
    expect(postMessage).toHaveBeenCalledWith({
      type: 'PRECACHE_WARNING',
      url: '/wasm/zxing_reader.wasm',
    })
    // Other optional asset still cached.
    const cache = harness.cachesStore.get(CACHE_NAME)
    expect(cache!.has('/assets/ponyfill-a.js')).toBe(true)
  })

  it('does not skipWaiting when critical addAll fails and cleans up a new partial cache', async () => {
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      failCriticalAddAll: true,
      // Seed an old cache to prove it survives.
      initialCaches: { 'scanister-shell-v1': { '/': new Response('old') } },
    })

    const event = harness.dispatch('install')
    const results = await Promise.allSettled(event.waitUntilPromises)
    expect(results[0]?.status).toBe('rejected')
    expect(harness.skipWaitingMock).not.toHaveBeenCalled()
    // Old cache still exists.
    expect(harness.cachesStore.has('scanister-shell-v1')).toBe(true)
    // The newly created (partial) CACHE_NAME cache was deleted because it did not exist before.
    expect(harness.cachesStore.has(CACHE_NAME)).toBe(false)
  })

  it('keeps an existing same-version cache when critical addAll fails', async () => {
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      failCriticalAddAll: true,
      // CACHE_NAME already existed before install; it must survive cleanup.
      initialCaches: { [CACHE_NAME]: { '/': new Response('previous') } },
    })

    const event = harness.dispatch('install')
    const results = await Promise.allSettled(event.waitUntilPromises)
    expect(results[0]?.status).toBe('rejected')
    expect(harness.skipWaitingMock).not.toHaveBeenCalled()
    expect(harness.cachesStore.has(CACHE_NAME)).toBe(true)
  })

  it('activate deletes old own-prefix caches and keeps unrelated ones', async () => {
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      initialCaches: {
        [CACHE_NAME]: { '/': new Response('current') },
        'scanister-shell-v1': { '/': new Response('old') },
        'scanister-shell-v0': { '/': new Response('older') },
        'other-app-cache': { '/x': new Response('unrelated') },
      },
    })

    const event = harness.dispatch('activate')
    await settle(event)

    expect(harness.cachesStore.has('scanister-shell-v1')).toBe(false)
    expect(harness.cachesStore.has('scanister-shell-v0')).toBe(false)
    // Current cache survives.
    expect(harness.cachesStore.has(CACHE_NAME)).toBe(true)
    expect(harness.cachesStore.has('other-app-cache')).toBe(true)
    expect(harness.claimMock).toHaveBeenCalled()
  })

  it('bypasses API, photos, health, invite, recover, non-GET, range, cross-origin and sw', async () => {
    const bypassUrls = [
      '/api',
      '/api/x',
      '/API/x',
      '//api/x',
      '/api%2Fx',
      '/api;v=1/x',
      '/photos/1',
      '/photos',
      '/health',
      '/health/x',
      '/invite/token',
      '/recover/token',
      '/service-worker.js',
      '/assets/..%2fapi/x',
      '/as%73ets/%2e%2e/api/x',
      '/assets/../api/x',
      // Non-canonical raw paths (encoded traversal, backslash, etc.)
      '/assets/%5capi/x',
      '/assets/%252e%252e%252fapi/x',
      '/assets/..\\api/x',
    ]

    for (const url of bypassUrls) {
      const harness = createHarness({ manifest: TEST_MANIFEST })
      const event = harness.dispatch('fetch', { request: makeRequest(ORIGIN + url) })
      expect(event.responded()).toBeUndefined()
      await settle(event)
      expect(harness.fetchMock).not.toHaveBeenCalled()
      // Nothing was written to any cache.
      for (const cache of harness.cachesStore.values()) {
        expect(cache.size).toBe(0)
      }
    }

    // POST to root.
    const postHarness = createHarness({ manifest: TEST_MANIFEST })
    const postEvent = postHarness.dispatch('fetch', {
      request: makeRequest(ORIGIN + '/', { method: 'POST' }),
    })
    expect(postEvent.responded()).toBeUndefined()
    await settle(postEvent)
    expect(postHarness.fetchMock).not.toHaveBeenCalled()

    // HEAD asset.
    const headHarness = createHarness({ manifest: TEST_MANIFEST })
    const headEvent = headHarness.dispatch('fetch', {
      request: makeRequest(ORIGIN + '/assets/index-a.js', { method: 'HEAD' }),
    })
    expect(headEvent.responded()).toBeUndefined()
    await settle(headEvent)
    expect(headHarness.fetchMock).not.toHaveBeenCalled()

    // Range GET.
    const rangeHarness = createHarness({ manifest: TEST_MANIFEST })
    const rangeEvent = rangeHarness.dispatch('fetch', {
      request: makeRequest(ORIGIN + '/assets/index-a.js', { headers: { range: 'bytes=0-99' } }),
    })
    expect(rangeEvent.responded()).toBeUndefined()
    await settle(rangeEvent)
    expect(rangeHarness.fetchMock).not.toHaveBeenCalled()

    // Cross-origin.
    const crossHarness = createHarness({ manifest: TEST_MANIFEST })
    const crossEvent = crossHarness.dispatch('fetch', {
      request: makeRequest('https://other.example/x'),
    })
    expect(crossEvent.responded()).toBeUndefined()
    await settle(crossEvent)
    expect(crossHarness.fetchMock).not.toHaveBeenCalled()
  })

  it('does not intercept query strings on bypass prefixes', async () => {
    // The worker matches on pathname; a query string does not change the prefix.
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const event = harness.dispatch('fetch', { request: makeRequest(ORIGIN + '/api?x=1') })
    expect(event.responded()).toBeUndefined()
    await settle(event)
    expect(harness.fetchMock).not.toHaveBeenCalled()
  })

  it('bypasses force-reload and no-store requests without fetching', async () => {
    for (const cacheMode of ['no-store', 'reload'] as const) {
      const harness = createHarness({ manifest: TEST_MANIFEST })
      const event = harness.dispatch('fetch', {
        request: makeRequest(ORIGIN + '/assets/index-a.js', { cache: cacheMode }),
      })
      expect(event.responded()).toBeUndefined()
      await settle(event)
      expect(harness.fetchMock).not.toHaveBeenCalled()
    }
  })

  it('leaves non-static same-origin GET paths to the browser', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const event = harness.dispatch('fetch', { request: makeRequest(ORIGIN + '/private.json') })
    expect(event.responded()).toBeUndefined()
    await settle(event)
    // The browser handles it; the worker neither fetches nor caches.
    expect(harness.fetchMock).not.toHaveBeenCalled()
    for (const cache of harness.cachesStore.values()) {
      expect(cache.size).toBe(0)
    }
  })

  it('does not treat traversal paths that resolve outside the allowlist as static', async () => {
    const traversalUrls = ['/assets/../private.json', '/assets/..%2fprivate.json']
    for (const url of traversalUrls) {
      const harness = createHarness({ manifest: TEST_MANIFEST })
      const event = harness.dispatch('fetch', { request: makeRequest(ORIGIN + url) })
      expect(event.responded()).toBeUndefined()
      await settle(event)
      // The worker does not intercept; the browser handles it.
      expect(harness.fetchMock).not.toHaveBeenCalled()
      for (const cache of harness.cachesStore.values()) {
        expect(cache.size).toBe(0)
      }
    }
  })

  it('handles static allowlist paths: assets, wasm and icons', async () => {
    const staticUrls = [
      '/assets/new.js',
      '/wasm/a.wasm',
      '/icon-192.png',
      '/offline.html',
      '/manifest.json',
    ]

    for (const url of staticUrls) {
      const harness = createHarness({
        manifest: TEST_MANIFEST,
        fetchImpl: () => Promise.resolve(new Response('fresh', { status: 200 })),
      })
      const event = harness.dispatch('fetch', { request: makeRequest(ORIGIN + url) })
      await settle(event)
      expect(event.responded()).toBeDefined()
      expect(harness.fetchMock).toHaveBeenCalled()
      // Stored under the versioned cache.
      const cache = harness.cachesStore.get(CACHE_NAME)
      expect(cache?.has(ORIGIN + url) ?? false).toBe(true)
    }
  })

  it('does not cache no-cache, max-age=0, must-revalidate, Pragma or Vary:* responses', async () => {
    const uncacheableHeaders: Record<string, string>[] = [
      { 'cache-control': 'no-cache' },
      { 'cache-control': 'max-age=0' },
      { 'cache-control': 'must-revalidate' },
      { 'cache-control': 'no-store' },
      { 'cache-control': 'private' },
      { pragma: 'no-cache' },
      { vary: '*' },
    ]

    for (const headers of uncacheableHeaders) {
      const harness = createHarness({
        manifest: TEST_MANIFEST,
        fetchImpl: () => Promise.resolve(new Response('body', { status: 200, headers })),
      })
      const event = harness.dispatch('fetch', {
        request: makeRequest(ORIGIN + '/assets/uncacheable.js'),
      })
      await settle(event)
      // The response is still returned to the page...
      expect(event.responded()).toBeDefined()
      // ...but never stored.
      const cache = harness.cachesStore.get(CACHE_NAME)
      expect(cache?.has(ORIGIN + '/assets/uncacheable.js') ?? false).toBe(false)
    }
  })

  it('does not cache responses with Set-Cookie, Vary: Cookie/Authorization, or throwing headers', async () => {
    const uncacheableCases: Array<Record<string, string>> = [
      { 'set-cookie': 'session=abc' },
      { vary: 'Cookie' },
      { vary: 'Authorization' },
      { vary: 'Accept-Encoding, *' },
    ]

    for (const headers of uncacheableCases) {
      const harness = createHarness({
        manifest: TEST_MANIFEST,
        fetchImpl: () => Promise.resolve(new Response('body', { status: 200, headers })),
      })
      const event = harness.dispatch('fetch', {
        request: makeRequest(ORIGIN + '/assets/uncacheable.js'),
      })
      await settle(event)
      expect(event.responded()).toBeDefined()
      const cache = harness.cachesStore.get(CACHE_NAME)
      expect(cache?.has(ORIGIN + '/assets/uncacheable.js') ?? false).toBe(false)
    }

    // Response-like object with throwing headers getter (fail closed, no throw).
    const base = new Response('body', { status: 200 })
    const throwingResponse = {
      ok: base.ok,
      status: base.status,
      type: base.type,
      redirected: false,
      get headers() {
        throw new Error('headers access failed')
      },
      clone: () => base.clone(),
    } as unknown as Response
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.resolve(throwingResponse),
    })
    const event = harness.dispatch('fetch', {
      request: makeRequest(ORIGIN + '/assets/uncacheable.js'),
    })
    await settle(event)
    expect(event.responded()).toBeDefined()
    const cache = harness.cachesStore.get(CACHE_NAME)
    expect(cache?.has(ORIGIN + '/assets/uncacheable.js') ?? false).toBe(false)
  })

  it('does not cache max-age=00 or s-maxage=0 responses', async () => {
    const uncacheableHeaders: Record<string, string>[] = [
      { 'cache-control': 'max-age=00' },
      { 'cache-control': 's-maxage=0' },
    ]

    for (const headers of uncacheableHeaders) {
      const harness = createHarness({
        manifest: TEST_MANIFEST,
        fetchImpl: () => Promise.resolve(new Response('body', { status: 200, headers })),
      })
      const event = harness.dispatch('fetch', {
        request: makeRequest(ORIGIN + '/assets/uncacheable.js'),
      })
      await settle(event)
      expect(event.responded()).toBeDefined()
      const cache = harness.cachesStore.get(CACHE_NAME)
      expect(cache?.has(ORIGIN + '/assets/uncacheable.js') ?? false).toBe(false)
    }
  })

  it('does not intercept query strings on static asset paths', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const event = harness.dispatch('fetch', { request: makeRequest(ORIGIN + '/assets/a.js?v=1') })
    expect(event.responded()).toBeUndefined()
    await settle(event)
    expect(harness.fetchMock).not.toHaveBeenCalled()
  })

  it('does not cache non-ok responses', async () => {
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.resolve(new Response('error', { status: 500 })),
    })
    const event = harness.dispatch('fetch', {
      request: makeRequest(ORIGIN + '/assets/error.js'),
    })
    await settle(event)
    // The response is still returned to the page...
    expect(event.responded()).toBeDefined()
    // ...but never stored.
    const cache = harness.cachesStore.get(CACHE_NAME)
    expect(cache?.has(ORIGIN + '/assets/error.js') ?? false).toBe(false)
  })

  it('does not cache redirected responses', async () => {
    // Real fetch cannot produce a redirected response in tests; use a
    // response-like object exposing the properties the worker checks.
    const base = new Response('moved', { status: 200 })
    const redirectedResponse = {
      ok: base.ok,
      status: base.status,
      type: base.type,
      redirected: true,
      headers: base.headers,
      clone: () => base.clone(),
    } as unknown as Response
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.resolve(redirectedResponse),
    })
    const event = harness.dispatch('fetch', {
      request: makeRequest(ORIGIN + '/assets/redirected.js'),
    })
    await settle(event)
    expect(event.responded()).toBeDefined()
    const cache = harness.cachesStore.get(CACHE_NAME)
    expect(cache?.has(ORIGIN + '/assets/redirected.js') ?? false).toBe(false)
  })

  it('navigation: network-first online, no dynamic cache', async () => {
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.resolve(new Response('<html>live</html>', { status: 200 })),
    })
    const event = harness.dispatch('fetch', {
      request: makeNavigationRequest(ORIGIN + '/catalog'),
    })
    await settle(event)
    expect(harness.fetchMock).toHaveBeenCalled()
    // The network response is returned to the page.
    const responded = await event.responded()
    expect(responded).toBeDefined()
    // Nothing dynamically cached for the navigation.
    const cache = harness.cachesStore.get(CACHE_NAME)
    expect(cache?.has(ORIGIN + '/catalog') ?? false).toBe(false)
  })

  it('navigation: offline falls back to cached request, then index, then offline page', async () => {
    // Case 1: cached request exists.
    const h1 = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.reject(new Error('offline')),
    })
    h1.seedCache(CACHE_NAME, ORIGIN + '/catalog', new Response('route-body', { status: 200 }))
    const e1 = h1.dispatch('fetch', {
      request: makeNavigationRequest(ORIGIN + '/catalog'),
    })
    await settle(e1)
    const r1 = await e1.responded()
    expect(r1).toBeDefined()
    expect(await r1!.text()).toBe('route-body')

    // Case 2: no cached request, but index.html cached.
    const h2 = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.reject(new Error('offline')),
    })
    h2.seedCache(CACHE_NAME, '/index.html', new Response('index-body', { status: 200 }))
    const e2 = h2.dispatch('fetch', {
      request: makeNavigationRequest(ORIGIN + '/catalog'),
    })
    await settle(e2)
    const r2 = await e2.responded()
    expect(r2).toBeDefined()
    expect(await r2!.text()).toBe('index-body')

    // Case 3: no index cached; the offline page is served.
    const h3 = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.reject(new Error('offline')),
    })
    h3.seedCache(CACHE_NAME, '/offline.html', new Response('offline-body', { status: 200 }))
    const e3 = h3.dispatch('fetch', {
      request: makeNavigationRequest(ORIGIN + '/catalog'),
    })
    await settle(e3)
    const r3 = await e3.responded()
    expect(r3).toBeDefined()
    expect(await r3!.text()).toBe('offline-body')

    // Case 4: nothing cached at all; the fallback chain resolves to undefined.
    const h4 = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.reject(new Error('offline')),
    })
    const e4 = h4.dispatch('fetch', {
      request: makeNavigationRequest(ORIGIN + '/catalog'),
    })
    await settle(e4)
    const r4 = await e4.responded()
    expect(r4).toBeUndefined()
  })

  it('navigation fallback never uses unrelated caches', async () => {
    // An unrelated cache contains /index.html; the scoped current cache does not.
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.reject(new Error('offline')),
      initialCaches: {
        'other-app-cache': { '/index.html': new Response('foreign-index', { status: 200 }) },
      },
    })
    const event = harness.dispatch('fetch', {
      request: makeNavigationRequest(ORIGIN + '/catalog'),
    })
    await settle(event)
    const responded = await event.responded()
    // The foreign cache must not be used; nothing in the current cache -> undefined.
    expect(responded).toBeUndefined()
  })

  it('asset: cache-first returns cached without fetch; uncached fetched and stored', async () => {
    // Cached hit.
    const h1 = createHarness({ manifest: TEST_MANIFEST })
    h1.seedCache(
      CACHE_NAME,
      ORIGIN + '/assets/index-a.js',
      new Response('cached-asset', { status: 200 }),
    )
    const e1 = h1.dispatch('fetch', { request: makeRequest(ORIGIN + '/assets/index-a.js') })
    await settle(e1)
    expect(h1.fetchMock).not.toHaveBeenCalled()

    // Uncached miss -> fetched, returned and stored under the versioned cache.
    const h2 = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.resolve(new Response('fresh', { status: 200 })),
    })
    const e2 = h2.dispatch('fetch', { request: makeRequest(ORIGIN + '/assets/new.js') })
    await settle(e2)
    expect(h2.fetchMock).toHaveBeenCalled()
    // cache.put was called for the dynamic asset.
    expect(h2.putSpy).toHaveBeenCalled()
    const cache = h2.cachesStore.get(CACHE_NAME)
    // The key stored by put is request.url (full URL with origin).
    expect(cache?.has(ORIGIN + '/assets/new.js') ?? false).toBe(true)
  })

  it('asset: does not use a foreign cache entry', async () => {
    // Same asset exists only in an unrelated cache; the scoped current cache misses.
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      fetchImpl: () => Promise.resolve(new Response('fresh', { status: 200 })),
      initialCaches: {
        'other-app-cache': {
          [ORIGIN + '/assets/index-a.js']: new Response('foreign', { status: 200 }),
        },
      },
    })
    const event = harness.dispatch('fetch', { request: makeRequest(ORIGIN + '/assets/index-a.js') })
    await settle(event)
    // Cache miss in the current cache -> fetched from network, not served foreign.
    expect(harness.fetchMock).toHaveBeenCalled()
    expect(harness.putSpy).toHaveBeenCalled()
  })

  it('push shows a notification with icon, title and body', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const pushData = { json: () => ({ title: 'Hallo', body: 'Body' }) }
    const event = harness.dispatch('push', { data: pushData })
    await settle(event)
    expect(harness.showNotificationMock).toHaveBeenCalledWith(
      'Hallo',
      expect.objectContaining({
        body: 'Body',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
      }),
    )
  })

  it('push includes tag and data when the payload carries them', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const payload = { title: 'Scanister', body: 'New find', tag: 'scanister-test', url: '/' }
    const event = harness.dispatch('push', { data: { json: () => payload } })
    await settle(event)
    expect(harness.showNotificationMock).toHaveBeenCalledWith(
      'Scanister',
      expect.objectContaining({ body: 'New find', tag: 'scanister-test', data: payload }),
    )
  })

  it('push omits tag when the payload has no string tag', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const event = harness.dispatch('push', {
      data: { json: () => ({ title: 'Hallo', body: 'Body', tag: 42 }) },
    })
    await settle(event)
    const options = harness.showNotificationMock.mock.calls[0]?.[1] as Record<string, unknown>
    expect(options).not.toHaveProperty('tag')
    expect(options.data).toEqual({ title: 'Hallo', body: 'Body', tag: 42 })
  })

  it('push falls back to plain text when json parsing fails', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const pushData = {
      json: () => {
        throw new Error('not json')
      },
      text: () => 'Plain body',
    }
    const event = harness.dispatch('push', { data: pushData })
    await settle(event)
    expect(harness.showNotificationMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ body: 'Plain body' }),
    )
  })

  it('notificationclick focuses an existing window or opens the app', async () => {
    // With an open window.
    const focusMock = vi.fn(() => Promise.resolve({ focused: true }))
    const h1 = createHarness({
      manifest: TEST_MANIFEST,
      clientsList: [{ focus: focusMock, postMessage: () => {} }],
    })
    const closeMock = vi.fn()
    const e1 = h1.dispatch('notificationclick', { notification: { close: closeMock } })
    await settle(e1)
    expect(closeMock).toHaveBeenCalled()
    expect(focusMock).toHaveBeenCalled()

    // Without an open window: openWindow('/') is used.
    const h2 = createHarness({ manifest: TEST_MANIFEST, clientsList: [] })
    const e2 = h2.dispatch('notificationclick', { notification: { close: vi.fn() } })
    await settle(e2)
    expect(h2.openWindowMock).toHaveBeenCalledWith('/')
  })

  it('notificationclick navigates an existing window to the payload url', async () => {
    const focusMock = vi.fn(() => Promise.resolve({ focused: true }))
    const navigateMock = vi.fn(() => Promise.resolve({}))
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      clientsList: [{ focus: focusMock, navigate: navigateMock, postMessage: () => {} }],
    })
    const event = harness.dispatch('notificationclick', {
      notification: { close: vi.fn(), data: { url: '/feed' } },
    })
    await settle(event)
    expect(navigateMock).toHaveBeenCalledWith('/feed')
    expect(focusMock).toHaveBeenCalled()
    expect(harness.openWindowMock).not.toHaveBeenCalled()
  })

  it('notificationclick opens the payload url when no window is open', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST, clientsList: [] })
    const event = harness.dispatch('notificationclick', {
      notification: { close: vi.fn(), data: { url: '/feed' } },
    })
    await settle(event)
    expect(harness.openWindowMock).toHaveBeenCalledWith('/feed')
  })

  it('notificationclick still focuses when navigate fails', async () => {
    const focusMock = vi.fn(() => Promise.resolve({ focused: true }))
    const navigateMock = vi.fn(() => Promise.reject(new Error('offline')))
    const harness = createHarness({
      manifest: TEST_MANIFEST,
      clientsList: [{ focus: focusMock, navigate: navigateMock, postMessage: () => {} }],
    })
    const event = harness.dispatch('notificationclick', {
      notification: { close: vi.fn(), data: { url: '/feed' } },
    })
    await settle(event)
    expect(navigateMock).toHaveBeenCalledWith('/feed')
    expect(focusMock).toHaveBeenCalled()
    expect(harness.openWindowMock).not.toHaveBeenCalled()
  })

  it('push with null or non-object payload uses defaults without throwing', async () => {
    for (const parsed of [null, [1, 2], 'text', 42]) {
      const harness = createHarness({ manifest: TEST_MANIFEST })
      const event = harness.dispatch('push', { data: { json: () => parsed } })
      await settle(event)
      expect(harness.showNotificationMock).toHaveBeenCalledWith(
        'Scanister',
        expect.objectContaining({ body: '', data: {} }),
      )
    }
  })

  it('notificationclick falls back to / for unsafe payload urls', async () => {
    const unsafeUrls: unknown[] = [
      '//evil.example',
      'https://evil.example/x',
      '/\\evil.example',
      '/\t/evil.example',
      '/\n/evil',
      '/\r/evil',
      'feed',
      '',
      42,
      null,
      undefined,
    ]
    for (const url of unsafeUrls) {
      const harness = createHarness({ manifest: TEST_MANIFEST, clientsList: [] })
      const event = harness.dispatch('notificationclick', {
        notification: { close: vi.fn(), data: { url } },
      })
      await settle(event)
      expect(harness.openWindowMock).toHaveBeenCalledWith('/')
    }

    // Missing notification data also falls back to '/'.
    const harness = createHarness({ manifest: TEST_MANIFEST, clientsList: [] })
    const event = harness.dispatch('notificationclick', {
      notification: { close: vi.fn() },
    })
    await settle(event)
    expect(harness.openWindowMock).toHaveBeenCalledWith('/')
  })

  it('message SKIP_WAITING calls skipWaiting', async () => {
    const harness = createHarness({ manifest: TEST_MANIFEST })
    const event = harness.dispatch('message', { data: { type: 'SKIP_WAITING' } })
    await settle(event)
    expect(harness.skipWaitingMock).toHaveBeenCalled()
  })
})
