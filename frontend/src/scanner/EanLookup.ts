/**
 * EAN resolution flow (ADR-006): local catalogue first, then Open Food Facts
 * called directly from the phone. The server never calls OFF for lookups.
 *
 * Order: local lookup -> local cache -> client-side rate limiter -> OFF v3.
 * OFF is identified via query parameters (app_name/app_version/app_uuid)
 * because browsers cannot set User-Agent headers. Responses are cached
 * locally with a 7-day TTL; failures degrade to manual entry, never crash.
 */

import { lookupEan } from '../api/catalog'
import type { EanLookup } from '../api/catalog'
import { ApiError } from '../api/client'
import { NetworkError } from '../lib/errors'
import { DEFAULT_OFF_RATE_LIMIT, RateLimiter } from '../lib/rateLimiter'
import { getCachedOffProduct, putCachedOffProduct, sanitizeOffImageUrl } from '../offline/eanCache'
import type { OffProduct } from '../offline/eanCache'
import { isValidEanCode } from './eanCode'

export type { OffProduct }

/** OFF API base URL (override for staging/manual checks via env). */
export const OFF_BASE_URL =
  (import.meta.env.VITE_OPEN_FOOD_FACTS_BASE_URL as string | undefined) ||
  'https://world.openfoodfacts.org'

/** App identity sent to OFF as documented query parameters. */
export const OFF_APP_NAME = 'Scanister'
export const OFF_APP_VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) || '1.0'

/** localStorage key for the random per-install UUID sent as app_uuid. */
export const OFF_APP_UUID_KEY = 'scanister.appUuid'

/** Abort an OFF request after this many milliseconds. */
export const OFF_FETCH_TIMEOUT_MS = 10_000

/** Default fallback cooldown when a 429 carries no usable Retry-After header. */
const DEFAULT_RETRY_AFTER_MS = 60_000

/** localStorage key for the persisted OFF rate-limit state (timestamps + cooldown). */
export const OFF_RATE_LIMIT_STORAGE_KEY = 'scanister.offRateLimit.v1'

/**
 * Return the stable per-install UUID, creating and persisting one on first
 * use. Never logs the value.
 */
export function getOrCreateAppUuid(): string {
  try {
    const stored = localStorage.getItem(OFF_APP_UUID_KEY)
    if (stored) return stored
  } catch {
    // Storage unavailable: fall through and generate a fresh UUID.
  }

  let uuid: string
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    uuid = crypto.randomUUID()
  } else {
    // Fallback for environments without crypto.randomUUID.
    const bytes = new Uint8Array(16)
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes)
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256)
      }
    }
    uuid = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }

  try {
    localStorage.setItem(OFF_APP_UUID_KEY, uuid)
  } catch {
    // Ignore storage errors; the UUID is still valid for this session.
  }

  return uuid
}

/** Outcome of resolving an EAN code (local catalogue or Open Food Facts). */
export type EanLookupOutcome =
  | { status: 'local'; ean: EanLookup }
  | { status: 'off'; product: OffProduct; cached: boolean }
  | { status: 'not-found' }
  | { status: 'rate-limited'; retryAfterMs: number }
  | { status: 'error' }
  | { status: 'offline' }

/** Injectable dependencies for tests. Defaults use the real API and OFF. */
export type ResolveEanDeps = {
  lookupEan?: (code: string) => Promise<EanLookup>
  fetchFn?: typeof fetch
  rateLimiter?: RateLimiter
  now?: () => number
  /** External abort signal; aborting it cancels the OFF request. */
  signal?: AbortSignal
  /** Abort the OFF request after this many milliseconds (default {@link OFF_FETCH_TIMEOUT_MS}). */
  timeoutMs?: number
}

/**
 * Module-level rate limiter shared by all lookups in this tab. Persisted so a
 * reload or second tab shares the same budget and cooldown; storage errors
 * fall back to memory-only behaviour inside RateLimiter.
 */
const defaultRateLimiter = new RateLimiter({
  maxRequests: DEFAULT_OFF_RATE_LIMIT.maxRequests,
  windowMs: DEFAULT_OFF_RATE_LIMIT.windowMs,
  storageKey: OFF_RATE_LIMIT_STORAGE_KEY,
})

/** Fields requested from OFF v3 (limits response size per usage policy). */
const OFF_FIELDS = 'product_name,brands,quantity,image_front_url,image_front_small_url,code'

function buildOffUrl(code: string): string {
  const params = new URLSearchParams({
    app_name: OFF_APP_NAME,
    app_version: OFF_APP_VERSION,
    app_uuid: getOrCreateAppUuid(),
    fields: OFF_FIELDS,
  })
  return `${OFF_BASE_URL}/api/v3/product/${encodeURIComponent(code)}.json?${params.toString()}`
}

function parseOffProduct(json: unknown): OffProduct | null {
  if (typeof json !== 'object' || json === null) return null

  const record = json as Record<string, unknown>

  // OFF v3 signals "product not found" with status 0 / 'failure'.
  if (record.status === 0 || record.status === 'failure') return null

  const product = record.product
  if (typeof product !== 'object' || product === null) return null

  const fields = product as Record<string, unknown>

  const name = String(fields.product_name ?? '').trim()
  const brands = String(fields.brands ?? '')
    .split(',')
    .map((brand) => brand.trim())
    .filter((brand) => brand.length > 0)
  const rawQuantity = typeof fields.quantity === 'string' ? fields.quantity.trim() : ''
  const quantity = rawQuantity.length > 0 ? rawQuantity : null
  const rawImageUrl =
    (typeof fields.image_front_url === 'string' && fields.image_front_url.trim()) ||
    (typeof fields.image_front_small_url === 'string' && fields.image_front_small_url.trim()) ||
    ''
  // Only https openfoodfacts.org image hosts are ever rendered or cached.
  const imageUrl = sanitizeOffImageUrl(rawImageUrl)

  // A product without any usable name or brand is treated as not found.
  if (name.length === 0 && brands.length === 0) return null

  const rawCode = typeof fields.code === 'string' ? fields.code.trim() : ''
  const code = rawCode.length > 0 ? rawCode : ''
  return { code, name, brands, quantity, imageUrl }
}

/**
 * Parse the Retry-After header of a 429 response into milliseconds.
 * Accepts delta-seconds ("120") and HTTP-date formats; falls back to
 * {@link DEFAULT_RETRY_AFTER_MS} when missing or invalid. Never negative.
 */
function parseRetryAfterMs(headerValue: string | null, now: number): number {
  if (headerValue === null) return DEFAULT_RETRY_AFTER_MS

  const trimmed = headerValue.trim()
  if (trimmed.length === 0) return DEFAULT_RETRY_AFTER_MS

  // Delta-seconds form.
  const seconds = Number(trimmed)
  if (Number.isFinite(seconds)) {
    return Math.max(0, Math.round(seconds * 1_000))
  }

  // HTTP-date form: milliseconds until the given date.
  const dateMs = Date.parse(trimmed)
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - now)
  }

  return DEFAULT_RETRY_AFTER_MS
}

/**
 * Resolve an EAN code: local catalogue first, then cached OFF data, then the
 * OFF v3 API (rate limited). Never throws; every failure maps to a status.
 */
export async function resolveEan(code: string, deps?: ResolveEanDeps): Promise<EanLookupOutcome> {
  const localLookup = deps?.lookupEan ?? lookupEan
  const fetchFn = deps?.fetchFn ?? fetch
  const rateLimiter = deps?.rateLimiter ?? defaultRateLimiter
  const now = deps?.now ?? Date.now

  // Invalid codes are never sent anywhere: no local call, cache, limiter or OFF.
  if (typeof code !== 'string' || !isValidEanCode(code)) {
    return { status: 'not-found' }
  }

  // a) Local catalogue lookup first.
  try {
    const ean = await localLookup(code)
    return { status: 'local', ean }
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 404 && err.code === 'EAN_NOT_FOUND') {
      // Unknown locally: continue with cache/OFF below.
    } else if (err instanceof NetworkError) {
      // Server unreachable: serve cached OFF data when available.
      const cached = getCachedOffProduct(code, now())
      if (cached) return { status: 'off', product: cached, cached: true }
      return { status: 'offline' }
    } else {
      return { status: 'error' }
    }
  }

  // b) Cached OFF response.
  const cached = getCachedOffProduct(code, now())
  if (cached) return { status: 'off', product: cached, cached: true }

  // c) Client-side rate limit (OFF policy: max 15 requests/min/IP). An active
  // cooldown (e.g. after a 429) refuses before any request is made.
  if (!rateLimiter.tryAcquire()) {
    return { status: 'rate-limited', retryAfterMs: rateLimiter.retryAfterMs() }
  }

  // d) OFF v3 direct from the phone. No retries on failure (usage policy).
  // The request is aborted on timeout or when the caller's signal aborts;
  // both map to { status: 'error' } and nothing is cached.
  const controller = new AbortController()
  const externalSignal = deps?.signal
  const timeoutMs = deps?.timeoutMs ?? OFF_FETCH_TIMEOUT_MS

  // Already-aborted caller: refuse without any request.
  if (externalSignal?.aborted) return { status: 'error' }

  const onExternalAbort = () => controller.abort()
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined
  try {
    // Abort the OFF request after the timeout.
    timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    const response = await fetchFn(buildOffUrl(code), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })

    // e) Response handling.
    if (response.status === 404) return { status: 'not-found' }

    if (response.status === 429) {
      // OFF sends Retry-After in seconds or as an HTTP-date; block the limiter
      // so subsequent lookups are refused until the cooldown expires.
      const retryAfterMs = parseRetryAfterMs(response.headers.get('Retry-After'), now())
      rateLimiter.blockFor(retryAfterMs)
      return { status: 'rate-limited', retryAfterMs }
    }

    if (!response.ok) return { status: 'error' }

    let json: unknown
    try {
      json = await response.json()
    } catch {
      return { status: 'error' }
    }

    const product = parseOffProduct(json)
    if (!product) return { status: 'not-found' }

    putCachedOffProduct(code, product, now())
    return { status: 'off', product, cached: false }
  } catch (err: unknown) {
    // Timeout or external abort: never throw and never cache the result.
    if (controller.signal.aborted) return { status: 'error' }

    if (err instanceof TypeError || navigator.onLine === false) {
      return { status: 'offline' }
    }
    return { status: 'error' }
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId)
    externalSignal?.removeEventListener('abort', onExternalAbort)
  }
}
