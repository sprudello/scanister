/* Scanister service worker: app-shell caching only.
 * Never intercepts /api, /photos, /health, /invite, /recover (see BYPASS_PREFIXES). */

const CACHE_NAME = 'scanister-shell-v1'

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/offline.html',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
]

// Paths the service worker must never touch (product invariant: no API/photo caching).
const BYPASS_PREFIXES = ['/api', '/photos', '/health', '/invite', '/recover']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Never intercept the service worker script itself.
  if (url.pathname === '/service-worker.js') return

  // Bypass API, photos, health, invite and recovery paths entirely.
  if (
    BYPASS_PREFIXES.some(
      (prefix) => url.pathname === prefix || url.pathname.startsWith(prefix + '/'),
    )
  ) {
    return
  }

  // Never cache range requests (partial photo/media content).
  if (request.headers.get('range')) return

  if (request.mode === 'navigate') {
    // Network-first for navigations; fall back to cached shell, then the offline page.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)))
          }
          return response
        })
        .catch(() =>
          caches
            .match(request)
            .then(
              (cached) => cached || caches.match('/index.html') || caches.match('/offline.html'),
            ),
        ),
    )
    return
  }

  // Cache-first for other same-origin GET assets.
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone()
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)))
          }
          return response
        }),
    ),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

// Push notifications: show a notification for the delivered payload.
self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { body: event.data ? event.data.text() : '' }
  }

  const title = payload.title || 'Scanister'
  const options = {
    body: payload.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: payload,
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

// Tapping a notification focuses an open app window or opens the app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus()
      }
      if (clients.openWindow) return clients.openWindow('/')
    }),
  )
})
