// Shared PWA constants and pure helpers for the service worker shell.
// The actual worker lives in public/service-worker.js (plain JS template);
// the build embeds the precache manifest into it via renderServiceWorkerSource.
// These constants mirror the worker so app code can register and reason about it.

/** Prefix of every cache this worker owns; stale caches with this prefix are pruned. */
export const CACHE_PREFIX = 'scanister-shell-'

/** Version used when no build precache manifest is available. */
export const SW_FALLBACK_VERSION = 'fallback'

/** Cache name for the fallback version (no manifest present). */
export const CACHE_NAME = CACHE_PREFIX + SW_FALLBACK_VERSION

/** Core app-shell URLs always precached, regardless of build output. */
export const PRECACHE_URLS: readonly string[] = [
  '/',
  '/index.html',
  '/manifest.json',
  '/offline.html',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
]

/** Scanner WASM binary; optional precache asset, never blocking the shell. */
export const SCANNER_WASM_PRECACHE_URL = '/wasm/zxing_reader.wasm'

/** Path the service worker script is served from. */
export const SW_PATH = '/service-worker.js'

// Paths the service worker must never intercept (product invariant).
export const BYPASS_PREFIXES: readonly string[] = [
  '/api',
  '/photos',
  '/health',
  '/invite',
  '/recover',
]

/** Path prefixes the worker serves cache-first (static build assets only). */
export const STATIC_ASSET_PREFIXES: readonly string[] = ['/assets/', '/wasm/']

/** Exact paths the worker serves cache-first besides the static prefixes. */
export const STATIC_ASSET_PATHS: readonly string[] = [
  '/manifest.json',
  '/offline.html',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
]

/** Page served as the offline fallback for failed navigations. */
export const offlinePage = '/offline.html'

export interface BypassFetchInput {
  pathname: string
  sameOrigin: boolean
  method: string
  hasRange: boolean
  /** Request cache mode; `'no-store'` and `'reload'` must never be served from cache. */
  cacheMode?: string
}

/** Cache name for a given precache manifest version (e.g. `v1-<hash>`). */
export function cacheNameForVersion(version: string): string {
  return CACHE_PREFIX + version
}

/** True when the cache key belongs to this worker's shell caches. */
export function isOwnCache(key: string): boolean {
  return key.startsWith(CACHE_PREFIX)
}

/** Safely decode a pathname; returns the input unchanged when decoding fails. */
function safeDecode(pathname: string): string {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

/** Lower-case, collapse repeated slashes, strip `;...` params and resolve `.`/`..`. */
export function normalizePathname(pathname: string): string {
  const decoded = safeDecode(pathname).toLowerCase()
  const collapsed = decoded.replace(/\/{2,}/g, '/')
  const segments: string[] = []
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

/** True when the path is a bypass prefix or lives under one (normalized match). */
export function isBypassPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname)
  return BYPASS_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(prefix + '/'),
  )
}

/** True when the path belongs to the static asset allowlist. */
export function isStaticAssetPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname)
  if (STATIC_ASSET_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true
  return STATIC_ASSET_PATHS.includes(normalized)
}

/** True when the raw pathname is not canonical and must never be intercepted.
 * Non-canonical: missing leading slash, percent-encoding, backslashes, path
 * params (`;`), repeated slashes or `.`/`..` dot segments. This blocks encoded
 * traversal tricks (e.g. `%252e%252e%252fapi`, `%5c`) before normalization. */
export function isNonCanonicalPath(rawPathname: string): boolean {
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

/** True when the service worker must not handle this request. */
export function shouldBypassFetch(input: BypassFetchInput): boolean {
  const { pathname, sameOrigin, method, hasRange, cacheMode } = input
  if (method !== 'GET') return true
  if (!sameOrigin) return true
  if (hasRange) return true
  if (cacheMode === 'no-store' || cacheMode === 'reload') return true
  if (pathname === SW_PATH) return true
  // Reject non-canonical raw paths before any handling (guards encoded traversal).
  if (isNonCanonicalPath(pathname)) return true
  return isBypassPath(pathname)
}

/** True when the given path is part of the fallback app-shell precache list. */
export function isPrecacheUrl(pathname: string): boolean {
  return PRECACHE_URLS.includes(pathname)
}

/** Path served as the offline fallback for failed navigations. */
export function offlineFallbackPath(): string {
  return offlinePage
}
