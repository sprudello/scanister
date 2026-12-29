// Shared PWA constants and pure helpers for the service worker shell.
// The actual worker lives in public/service-worker.js (plain JS, served as-is);
// these constants mirror it so app code can register and reason about it.

export const CACHE_NAME = 'scanister-shell-v1'

export const SW_PATH = '/service-worker.js'

export const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/offline.html',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
]

// Paths the service worker must never intercept (product invariant).
export const BYPASS_PREFIXES = ['/api', '/photos', '/health', '/invite', '/recover']

export const offlinePage = '/offline.html'

export interface BypassFetchInput {
  pathname: string
  sameOrigin: boolean
  method: string
  hasRange: boolean
}

/** True when the service worker must not handle this request. */
export function shouldBypassFetch(input: BypassFetchInput): boolean {
  const { pathname, sameOrigin, method, hasRange } = input
  if (method !== 'GET') return true
  if (!sameOrigin) return true
  if (hasRange) return true
  if (pathname === SW_PATH) return true
  return BYPASS_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + '/'))
}

/** True when the given path is part of the precached app shell. */
export function isPrecacheUrl(pathname: string): boolean {
  return PRECACHE_URLS.includes(pathname)
}

/** Path served as the offline fallback for failed navigations. */
export function offlineFallbackPath(): string {
  return offlinePage
}
