/* Scanister service worker: app-shell caching only.
 * Never intercepts /api, /photos, /health, /invite, /recover (see BYPASS_PREFIXES).
 * The build embeds the precache manifest ({ version, critical, optional }) at the
 * marker below via renderServiceWorkerSource; evaluating this raw template throws. */

// Injected at build time by renderServiceWorkerSource; raw template stays null.
const PRECACHE_MANIFEST = /*__SCANISTER_PRECACHE_MANIFEST__*/ null
if (!PRECACHE_MANIFEST || typeof PRECACHE_MANIFEST.version !== 'string') {
  throw new Error('Scanister service worker: missing precache manifest (build artifact required)')
}

// Paths the service worker must never touch (product invariant: no API/photo caching).
const BYPASS_PREFIXES = ['/api', '/photos', '/health', '/invite', '/recover']

const CACHE_PREFIX = 'scanister-shell-'
const CACHE_NAME = CACHE_PREFIX + PRECACHE_MANIFEST.version

// Static asset allowlist: only these same-origin GET paths are cache-first handled.
// Everything else is left to the browser (prevents caching arbitrary/private endpoints).
const STATIC_ASSET_PREFIXES = ['/assets/', '/wasm/']
const STATIC_ASSET_EXACT = [
  '/manifest.json',
  '/offline.html',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
]

/** Cache-Control directives that make a response uncacheable. */
const UNCACHEABLE_CACHE_DIRECTIVES = [
  'no-store',
  'private',
  'no-cache',
  'max-age=0',
  'must-revalidate',
]

/** True when the raw pathname is not canonical and must never be intercepted.
 * Non-canonical: missing leading slash, percent-encoding, backslashes, path
 * params (`;`), repeated slashes or `.`/`..` dot segments. This blocks encoded
 * traversal tricks (e.g. `%252e%252e%252fapi`, `%5c`) before normalization. */
function isNonCanonicalPath(rawPathname) {
  if (!rawPathname.startsWith('/')) return true
  if (rawPathname.includes('%') || rawPathname.includes('\\') || rawPathname.includes(';')) {
    return true
  }
  if (rawPathname.includes('//')) return true
  const segments = rawPathname.split('/')
  for (const segment of segments) {
    if (segment === '.' || segment === '..') return true
  }
  return false
}

/** Safely decode a pathname; returns the input unchanged when decoding fails. */
function safeDecode(pathname) {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

/** Lower-case, collapse repeated slashes, strip `;...` params and resolve `.`/`..`. */
function normalizePathname(pathname) {
  const decoded = safeDecode(pathname).toLowerCase()
  const collapsed = decoded.replace(/\/{2,}/g, '/')
  const segments = []
  for (const raw of collapsed.split('/')) {
    const segment = raw.split(';')[0]
    if (!segment || segment === '.') continue
    if (segment === '..') {
      segments.pop()
      continue
    }
    segments.push(segment)
  }
  return '/' + segments.join('/')
}

/** True when the (normalized) path is a bypass prefix or lives under one. */
function isBypassPath(pathname) {
  const normalized = normalizePathname(pathname)
  return BYPASS_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(prefix + '/'),
  )
}

/** True when the path belongs to the static asset allowlist. */
function isStaticAssetPath(pathname) {
  const normalized = normalizePathname(pathname)
  if (STATIC_ASSET_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true
  return STATIC_ASSET_EXACT.includes(normalized)
}

/** True when a fetched response may be stored in the shell cache (fail closed). */
function isCacheableResponse(response) {
  if (!response.ok) return false
  // Only simple same-origin responses; opaque/cors/opaqueredirect are never cached.
  const type = response.type
  // Empty string or undefined means synthetic/same-origin (jsdom, tests); allow it.
  if (type && type !== 'basic' && type !== 'default') return false
  if (response.redirected) return false
  try {
    // Set-Cookie present: never cache authenticated/session responses.
    if (response.headers.get('set-cookie')) return false

    const cacheControl = response.headers.get('cache-control')
    if (cacheControl) {
      // Parse comma-separated directives; reject on any uncacheable one.
      const directives = cacheControl
        .toLowerCase()
        .split(',')
        .map((d) => d.trim())
      for (const directive of directives) {
        if (UNCACHEABLE_CACHE_DIRECTIVES.some((value) => directive === value)) return false
        // max-age=0 or s-maxage=0 (numeric check, handles max-age=00).
        const maxAgeMatch = directive.match(/^max-age=(\d+)$/)
        if (maxAgeMatch && parseInt(maxAgeMatch[1], 10) === 0) return false
        const sMaxAgeMatch = directive.match(/^s-maxage=(\d+)$/)
        if (sMaxAgeMatch && parseInt(sMaxAgeMatch[1], 10) === 0) return false
        // no-cache=... (field-specific validation) is uncacheable.
        if (directive.startsWith('no-cache=')) return false
      }
    }

    const pragma = response.headers.get('pragma')
    if (pragma && pragma.toLowerCase().includes('no-cache')) return false

    const vary = response.headers.get('vary')
    if (vary) {
      // Reject wildcard or auth-related Vary tokens.
      const tokens = vary
        .toLowerCase()
        .split(',')
        .map((t) => t.trim())
      for (const token of tokens) {
        if (token === '*' || token === 'cookie' || token === 'authorization') return false
      }
    }
  } catch {
    // Header access can fail on synthetic responses; fail closed.
    return false
  }
  return true
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // Remember whether the current cache existed before we touch anything, so a
      // failed critical precache can clean up only a newly created/partial cache.
      const existed = (await caches.keys()).includes(CACHE_NAME)
      const cache = await caches.open(CACHE_NAME)
      try {
        await cache.addAll(PRECACHE_MANIFEST.critical)
      } catch (error) {
        // Critical shell failed: keep the previous worker/cache alive.
        console.warn('Service worker precache failed; keeping previous cache:', error)
        if (!existed) {
          try {
            await caches.delete(CACHE_NAME)
          } catch (cleanupError) {
            console.warn('Could not clean up partial precache cache', cleanupError)
          }
        }
        // Rethrow so the install fails; activation stays under SKIP_WAITING control.
        throw error
      }

      for (const url of PRECACHE_MANIFEST.optional) {
        try {
          await cache.add(url)
        } catch (error) {
          console.warn('Precache quota exceeded or failed; skipping optional asset: ' + url, error)
          try {
            const clientList = await self.clients.matchAll({
              type: 'window',
              includeUncontrolled: true,
            })
            for (const client of clientList) {
              client.postMessage({ type: 'PRECACHE_WARNING', url })
            }
          } catch (notifyError) {
            console.warn('Could not notify clients about optional precache failure', notifyError)
          }
        }
      }

      // No self-activation here: the new worker waits for the SKIP_WAITING message
      // so the UpdateBanner controls when activation happens.
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      for (const key of keys) {
        // Delete only our own stale shell caches; never touch unrelated caches.
        if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) {
          await caches.delete(key)
        }
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Never intercept the service worker script itself.
  if (url.pathname === '/service-worker.js') return

  // Reject non-canonical raw paths before any handling (guards encoded traversal).
  if (isNonCanonicalPath(url.pathname)) return

  // Bypass API, photos, health, invite and recovery paths entirely.
  if (isBypassPath(url.pathname)) return

  // Never cache range requests (partial photo/media content).
  const rangeHeader = request.headers.get('range')
  if (rangeHeader) return

  // Force-reload/no-store requests must never be served from the cache.
  if (request.cache === 'no-store' || request.cache === 'reload') return

  if (request.mode === 'navigate') {
    // Network-first for navigations; never dynamically cache navigation responses.
    event.respondWith(
      fetch(request).catch(async () => {
        // Fallbacks come only from the current scoped shell cache.
        const cache = await caches.open(CACHE_NAME)
        const cachedRequest = await cache.match(request)
        if (cachedRequest) return cachedRequest
        const cachedIndex = await cache.match('/index.html')
        if (cachedIndex) return cachedIndex
        return cache.match('/offline.html')
      }),
    )
    return
  }

  // Never intercept/cache query-string asset variants.
  if (url.search) return

  // Cache-first only for the static asset allowlist; everything else is left
  // to the browser so arbitrary/private same-origin GET endpoints are untouched.
  if (!isStaticAssetPath(url.pathname)) return

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      const cached = await cache.match(request)
      if (cached) return cached

      const response = await fetch(request)
      if (isCacheableResponse(response)) {
        const copy = response.clone()
        event.waitUntil(cache.put(request, copy))
      }
      return response
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

/** Only a same-origin absolute path is safe to navigate to; anything else falls back to '/'. */
function safeUrl(value) {
  if (typeof value !== 'string') return '/'
  if (!value.startsWith('/') || value.startsWith('//')) return '/'
  if (value.includes('\\')) return '/'
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/'
  return value
}

// Push notifications: show a notification for the delivered payload.
self.addEventListener('push', (event) => {
  let payload = {}
  try {
    const parsed = event.data ? event.data.json() : {}
    payload = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    try {
      payload = { body: event.data ? event.data.text() : '' }
    } catch {
      payload = {}
    }
  }

  const title = payload.title || 'Scanister'
  const options = {
    body: payload.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: payload,
  }
  if (typeof payload.tag === 'string' && payload.tag) {
    options.tag = payload.tag
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

// Tapping a notification focuses an open app window (navigating it to the
// payload's same-origin path when possible) or opens the app at that path.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = safeUrl(event.notification.data && event.notification.data.url)
  event.waitUntil(
    (async () => {
      const clientList = await clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of clientList) {
        if (!('focus' in client)) continue
        if (typeof client.navigate === 'function') {
          try {
            await client.navigate(url)
          } catch {
            // Navigation may fail (e.g. offline); still focus the existing window.
          }
        }
        await client.focus()
        return
      }
      if (clients.openWindow) return clients.openWindow(url)
    })(),
  )
})
