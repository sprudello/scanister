/**
 * Local cache of Open Food Facts product lookups (ADR-006).
 *
 * Stored in localStorage as a JSON object map `code -> {value, expiresAt}`.
 * Entries expire after {@link EAN_CACHE_TTL_MS} (7 days) so the app can serve
 * repeat scans offline and stay within OFF's rate limit. All storage errors
 * are ignored: the cache is best-effort only.
 *
 * Hardening: codes are validated before use, cached entries are re-validated
 * on read (malformed ones pruned), image URLs are sanitized to https
 * openfoodfacts.org hosts only, and the map is capped at
 * {@link MAX_EAN_CACHE_ENTRIES} entries (soonest-expiring evicted first).
 */

import { isValidEanCode } from '../scanner/eanCode'

/** Cache entries live for 7 days. */
export const EAN_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** localStorage key holding the cached OFF products. */
export const EAN_CACHE_KEY = 'scanister.eanCache.v1'

/** Maximum number of cached entries; oldest-expiring entries are evicted first. */
export const MAX_EAN_CACHE_ENTRIES = 200

/** Maximum length accepted for an image URL (URL parse sanity bound). */
const MAX_IMAGE_URL_LENGTH = 2048

/** Maximum length accepted for a cached product name. */
const MAX_NAME_LENGTH = 500

/** OFF base URL used to derive the allowed image hostnames. */
const DEFAULT_OFF_BASE_URL = 'https://world.openfoodfacts.org'

/** Product fields kept from an Open Food Facts lookup. */
export type OffProduct = {
  code: string
  name: string
  brands: string[]
  quantity: string | null
  imageUrl: string | null
}

type CacheEntry = {
  value: OffProduct
  expiresAt: number
}

/** Hostnames allowed for cached product images. */
function allowedImageHosts(): Set<string> {
  const hosts = new Set<string>(['openfoodfacts.org'])
  try {
    const base = import.meta.env.VITE_OPEN_FOOD_FACTS_BASE_URL as string | undefined
    hosts.add(new URL(base || DEFAULT_OFF_BASE_URL).hostname)
  } catch {
    // Invalid env override: fall back to the default host only.
    hosts.add(new URL(DEFAULT_OFF_BASE_URL).hostname)
  }
  return hosts
}

/**
 * Sanitize an Open Food Facts image URL: trimmed, non-empty, at most 2048
 * characters, parseable as a URL, https-only, no embedded credentials, and
 * hosted on the configured OFF base host or any *.openfoodfacts.org host.
 * Returns the normalized `url.href` or null when the URL is not acceptable.
 */
export function sanitizeOffImageUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null

  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_IMAGE_URL_LENGTH) return null

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }

  if (url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '') return null

  const hostname = url.hostname
  if (hostname === 'openfoodfacts.org' || hostname.endsWith('.openfoodfacts.org')) {
    return url.href
  }
  if (allowedImageHosts().has(hostname)) {
    return url.href
  }

  return null
}

/** Read the raw cache map; malformed JSON or storage errors yield an empty map. */
function readCache(): Record<string, CacheEntry> {
  try {
    const stored = localStorage.getItem(EAN_CACHE_KEY)
    if (!stored) return {}
    const parsed: unknown = JSON.parse(stored)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    // Prototype-less map so keys like "__proto__" cannot poison lookups.
    const cache: Record<string, CacheEntry> = Object.create(null)
    for (const key of Object.keys(parsed as Record<string, unknown>)) {
      cache[key] = (parsed as Record<string, unknown>)[key] as CacheEntry
    }
    return cache
  } catch {
    // Malformed JSON or localStorage access error.
    return {}
  }
}

function writeCache(cache: Record<string, CacheEntry>): void {
  try {
    localStorage.setItem(EAN_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // Quota exceeded or storage unavailable: ignore, cache is best-effort.
  }
}

/** True when `value` is a plain object (not null, not an array). */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validate the shape of a cached entry value and return a sanitized copy, or
 * null when the value is malformed. Image URLs are re-sanitized; anything
 * else that fails validation invalidates the whole entry.
 */
function validateOffProductValue(value: unknown): OffProduct | null {
  if (!isPlainObject(value)) return null

  const code = value.code
  if (typeof code !== 'string' || !isValidEanCode(code)) return null

  const name = value.name
  if (typeof name !== 'string' || name.length === 0 || name.length > MAX_NAME_LENGTH) return null

  const brands = value.brands
  if (!Array.isArray(brands) || !brands.every((brand) => typeof brand === 'string')) return null

  const quantity = value.quantity
  if (quantity !== null && typeof quantity !== 'string') return null

  const imageUrl = sanitizeOffImageUrl(typeof value.imageUrl === 'string' ? value.imageUrl : null)

  return { code, name, brands: [...brands], quantity, imageUrl }
}

/** Evict entries with the soonest expiry until at most `MAX_EAN_CACHE_ENTRIES` remain. */
function enforceEntryCap(cache: Record<string, CacheEntry>): void {
  const keys = Object.keys(cache)
  if (keys.length <= MAX_EAN_CACHE_ENTRIES) return

  keys.sort((a, b) => cache[a].expiresAt - cache[b].expiresAt)
  for (const key of keys.slice(0, keys.length - MAX_EAN_CACHE_ENTRIES)) {
    delete cache[key]
  }
}

/**
 * Return the cached product for `code` when it has not expired yet
 * (`expiresAt > now`). Expired or malformed entries are removed. Invalid codes
 * and missing, malformed or inaccessible data return null.
 */
export function getCachedOffProduct(code: string, now?: number): OffProduct | null {
  if (typeof code !== 'string' || !isValidEanCode(code)) return null

  const currentTime = now ?? Date.now()
  const cache = readCache()

  let changed = false
  const entry = Object.hasOwn(cache, code) ? cache[code] : undefined
  if (entry === undefined) return null

  if (!isPlainObject(entry) || typeof entry.expiresAt !== 'number') {
    delete cache[code]
    changed = true
  } else if (entry.expiresAt <= currentTime) {
    delete cache[code]
    changed = true
  }

  if (changed) writeCache(cache)

  const current = Object.hasOwn(cache, code) ? cache[code] : undefined
  if (!isPlainObject(current)) return null

  const value = validateOffProductValue(current.value)
  if (value === null) {
    // Malformed entry: prune it so the bad data is not served or kept.
    delete cache[code]
    writeCache(cache)
    return null
  }

  return value
}

/**
 * Store `product` for `code` with an expiry of `now + EAN_CACHE_TTL_MS`.
 * Invalid codes, expired entries and malformed stored entries are ignored or
 * pruned; the entry count is capped at {@link MAX_EAN_CACHE_ENTRIES}; storage
 * errors are ignored.
 */
export function putCachedOffProduct(code: string, product: OffProduct, now?: number): void {
  if (typeof code !== 'string' || !isValidEanCode(code)) return

  const currentTime = now ?? Date.now()
  const cache = readCache()

  // Prune expired and malformed entries before writing.
  for (const key of Object.keys(cache)) {
    const entry = cache[key]
    if (!isPlainObject(entry) || typeof entry.expiresAt !== 'number') {
      delete cache[key]
    } else if (entry.expiresAt <= currentTime) {
      delete cache[key]
    } else if (validateOffProductValue(entry.value) === null) {
      delete cache[key]
    }
  }

  // Store a validated, sanitized copy of the product.
  const value = validateOffProductValue(product) ?? { ...product }
  cache[code] = { value, expiresAt: currentTime + EAN_CACHE_TTL_MS }

  enforceEntryCap(cache)
  writeCache(cache)
}

/** Remove all cached OFF products. */
export function clearEanCache(): void {
  try {
    localStorage.removeItem(EAN_CACHE_KEY)
  } catch {
    // Ignore storage errors.
  }
}
