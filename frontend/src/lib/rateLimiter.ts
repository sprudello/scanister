/**
 * Sliding-window rate limiter for client-side request throttling.
 *
 * Keeps the timestamps of accepted requests within the last `windowMs` and
 * drops requests once `maxRequests` were accepted in that window. Used to
 * respect Open Food Facts' usage policy of at most 15 product requests per
 * minute per IP (ADR-006). The clock is injectable for tests.
 *
 * Optionally persists state ({ timestamps, cooldownUntil }) so a page reload
 * or a second tab shares the same budget and cooldown; storage errors fall
 * back to memory-only behaviour. A cooldown set via blockFor/blockUntil
 * refuses requests even while window capacity exists (e.g. after an HTTP 429).
 */

/** OFF usage policy: max 15 product requests per minute per IP. */
export const DEFAULT_OFF_RATE_LIMIT = { maxRequests: 15, windowMs: 60_000 } as const

/** Minimal storage interface accepted by the persistent limiter. */
type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

/** Options for constructing a RateLimiter. */
export type RateLimiterOptions = {
  maxRequests?: number
  windowMs?: number
  now?: () => number
  /** Persist state under this storage key (requires `storage`). */
  storageKey?: string
  /** Storage used when `storageKey` is set; defaults to localStorage. */
  storage?: KeyValueStorage
}

/** Serialized limiter state shared between tabs/reloads. */
type PersistedState = {
  timestamps: number[]
  cooldownUntil: number
}

function parsePersisted(raw: string | null): PersistedState | null {
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const record = parsed as Record<string, unknown>

    // Legacy format: a bare array of timestamps.
    if (Array.isArray(parsed)) {
      return {
        timestamps: parsed.filter((t): t is number => typeof t === 'number'),
        cooldownUntil: 0,
      }
    }

    const timestamps = Array.isArray(record.timestamps)
      ? record.timestamps.filter((t): t is number => typeof t === 'number')
      : []
    const cooldownUntil = typeof record.cooldownUntil === 'number' ? record.cooldownUntil : 0
    return { timestamps, cooldownUntil }
  } catch {
    // Malformed JSON: treat as empty state.
    return null
  }
}

export class RateLimiter {
  private readonly maxRequests: number
  private readonly windowMs: number
  private readonly now: () => number
  private timestamps: number[] = []
  private cooldownUntil = 0
  private storageKey?: string
  private storage?: KeyValueStorage

  /**
   * Positional form (legacy): `new RateLimiter(maxRequests, windowMs, now)`.
   * Options form: `new RateLimiter({ maxRequests, windowMs, now, storageKey, storage })`.
   */
  constructor(
    maxRequestsOrOptions?: number | RateLimiterOptions,
    windowMs?: number,
    now?: () => number,
  ) {
    if (typeof maxRequestsOrOptions === 'object' && maxRequestsOrOptions !== null) {
      const options = maxRequestsOrOptions
      this.maxRequests = options.maxRequests ?? DEFAULT_OFF_RATE_LIMIT.maxRequests
      this.windowMs = options.windowMs ?? DEFAULT_OFF_RATE_LIMIT.windowMs
      this.now = options.now ?? Date.now
      this.storageKey = options.storageKey
      // Default to localStorage when a storage key is given but no storage.
      if (options.storage !== undefined) {
        this.storage = options.storage
      } else if (this.storageKey !== undefined) {
        this.storage = typeof localStorage !== 'undefined' ? localStorage : undefined
      }
    } else {
      this.maxRequests = maxRequestsOrOptions ?? DEFAULT_OFF_RATE_LIMIT.maxRequests
      this.windowMs = windowMs ?? DEFAULT_OFF_RATE_LIMIT.windowMs
      this.now = now ?? Date.now
    }

    if (this.storageKey !== undefined) {
      this.load()
    }
  }

  /**
   * Try to accept one request. A cooldown (blockFor/blockUntil) refuses the
   * request even when window capacity exists; otherwise prunes timestamps
   * outside the current window, records `now` and returns true while below
   * the limit, otherwise false.
   */
  tryAcquire(): boolean {
    const currentTime = this.now()
    if (this.isBlockedAt(currentTime)) return false

    this.prune(currentTime)

    if (this.timestamps.length >= this.maxRequests) {
      return false
    }

    this.timestamps.push(currentTime)
    this.persist()
    return true
  }

  /** Requests still allowed in the current window (never negative). */
  remaining(): number {
    const currentTime = this.now()
    if (this.isBlockedAt(currentTime)) return 0
    this.prune(currentTime)
    return Math.max(0, this.maxRequests - this.timestamps.length)
  }

  /**
   * Milliseconds until the oldest accepted request leaves the window so a new
   * one can be made. While blocked by a cooldown, reports the remaining
   * cooldown instead. 0 when a request is allowed right now.
   */
  retryAfterMs(): number {
    const currentTime = this.now()

    const blockedRemaining = this.blockedRemainingMsAt(currentTime)
    if (blockedRemaining > 0) return blockedRemaining

    this.prune(currentTime)

    if (this.timestamps.length < this.maxRequests) {
      return 0
    }

    const oldest = this.timestamps[0]
    return Math.max(0, oldest + this.windowMs - currentTime)
  }

  /** True while a cooldown is active at the current time. */
  isBlocked(): boolean {
    return this.blockedRemainingMsAt(this.now()) > 0
  }

  /** Milliseconds left of the active cooldown (0 when not blocked). */
  blockedRemainingMs(): number {
    return this.blockedRemainingMsAt(this.now())
  }

  /** Block all requests for `ms` milliseconds from now. */
  blockFor(ms: number): void {
    if (!Number.isFinite(ms) || ms <= 0) return
    this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + ms)
    this.persist()
  }

  /** Block all requests until `timestamp` (epoch milliseconds). */
  blockUntil(timestamp: number): void {
    if (!Number.isFinite(timestamp)) return
    this.cooldownUntil = Math.max(this.cooldownUntil, timestamp)
    this.persist()
  }

  /** Forget all recorded requests and any cooldown. */
  reset(): void {
    this.timestamps = []
    this.cooldownUntil = 0
    this.persist()
  }

  private blockedRemainingMsAt(currentTime: number): number {
    if (this.cooldownUntil === 0 || this.cooldownUntil <= currentTime) return 0
    return this.cooldownUntil - currentTime
  }

  private isBlockedAt(currentTime: number): boolean {
    return this.blockedRemainingMsAt(currentTime) > 0
  }

  private prune(currentTime: number): void {
    const cutoff = currentTime - this.windowMs
    this.timestamps = this.timestamps.filter((timestamp) => timestamp > cutoff)
  }

  private load(): void {
    if (this.storageKey === undefined || this.storage === undefined) return
    try {
      const state = parsePersisted(this.storage.getItem(this.storageKey))
      if (state === null) return
      this.timestamps = state.timestamps
      this.cooldownUntil = state.cooldownUntil
    } catch {
      // Storage unavailable: fall back to memory-only state.
      this.storageKey = undefined
    }
  }

  private persist(): void {
    if (this.storageKey === undefined || this.storage === undefined) return
    try {
      const state: PersistedState = {
        timestamps: this.timestamps,
        cooldownUntil: this.cooldownUntil,
      }
      this.storage.setItem(this.storageKey, JSON.stringify(state))
    } catch {
      // Quota exceeded or storage unavailable: keep memory-only behaviour.
    }
  }
}
