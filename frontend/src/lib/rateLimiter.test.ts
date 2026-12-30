import { DEFAULT_OFF_RATE_LIMIT, RateLimiter } from './rateLimiter'

describe('DEFAULT_OFF_RATE_LIMIT', () => {
  it('matches the OFF usage policy of 15 requests per minute', () => {
    expect(DEFAULT_OFF_RATE_LIMIT).toEqual({ maxRequests: 15, windowMs: 60_000 })
  })
})

/** Minimal in-memory Storage stand-in for persistence tests. */
function createMemoryStorage(
  initial?: Record<string, string>,
): Pick<Storage, 'getItem' | 'setItem'> {
  const store = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
  }
}

describe('RateLimiter', () => {
  it('uses default limits when none are given', () => {
    const limiter = new RateLimiter()
    expect(limiter.remaining()).toBe(DEFAULT_OFF_RATE_LIMIT.maxRequests)
    for (let i = 0; i < DEFAULT_OFF_RATE_LIMIT.maxRequests; i++) {
      expect(limiter.tryAcquire()).toBe(true)
    }
    expect(limiter.tryAcquire()).toBe(false)
  })

  it('accepts requests below the limit and rejects at the limit', () => {
    const now = 1_000
    const limiter = new RateLimiter(3, 10_000, () => now)

    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.tryAcquire()).toBe(false)
  })

  it('reports remaining requests and never goes negative', () => {
    const now = 0
    const limiter = new RateLimiter(2, 1_000, () => now)

    expect(limiter.remaining()).toBe(2)
    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.remaining()).toBe(1)
    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.remaining()).toBe(0)
    expect(limiter.tryAcquire()).toBe(false)
    expect(limiter.remaining()).toBe(0)
  })

  it('returns retryAfterMs 0 while below the limit', () => {
    const limiter = new RateLimiter(2, 1_000, () => 500)
    expect(limiter.retryAfterMs()).toBe(0)
    limiter.tryAcquire()
    expect(limiter.retryAfterMs()).toBe(0)
  })

  it('returns ms until the oldest request expires when at the limit', () => {
    let now = 1_000
    const limiter = new RateLimiter(2, 5_000, () => now)

    expect(limiter.tryAcquire()).toBe(true) // accepted at t=1000
    now = 2_000
    expect(limiter.tryAcquire()).toBe(true) // accepted at t=2000
    expect(limiter.tryAcquire()).toBe(false)

    // Oldest request (t=1000) expires at t=6000 -> 4000ms left.
    expect(limiter.retryAfterMs()).toBe(4_000)

    now = 3_000
    expect(limiter.retryAfterMs()).toBe(3_000)
  })

  it('handles a backwards clock without returning a negative value', () => {
    let now = 0
    const limiter = new RateLimiter(1, 1_000, () => now)
    expect(limiter.tryAcquire()).toBe(true)
    // Simulate a clock that moved backwards: the oldest request (t=0) has not
    // left the window yet, so retryAfterMs stays positive (never negative).
    now = -500
    expect(limiter.retryAfterMs()).toBe(1_500)
  })

  it('slides the window: old requests expire and free capacity', () => {
    let now = 0
    const limiter = new RateLimiter(2, 1_000, () => now)

    expect(limiter.tryAcquire()).toBe(true) // t=0
    now = 500
    expect(limiter.tryAcquire()).toBe(true) // t=500
    expect(limiter.tryAcquire()).toBe(false)

    // t=1001: the t=0 request has left the window (timestamp > cutoff).
    now = 1_001
    expect(limiter.remaining()).toBe(1)
    expect(limiter.tryAcquire()).toBe(true) // records t=1001
    expect(limiter.tryAcquire()).toBe(false)

    // t=1501: the t=500 request has left, but the t=1001 one is still inside.
    now = 1_501
    expect(limiter.remaining()).toBe(1)

    // t=2002: the t=1001 request has left; capacity again.
    now = 2_002
    expect(limiter.remaining()).toBe(2)
  })

  it('reset forgets all recorded requests', () => {
    const now = 0
    const limiter = new RateLimiter(1, 1_000, () => now)

    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.tryAcquire()).toBe(false)

    limiter.reset()

    expect(limiter.remaining()).toBe(1)
    expect(limiter.tryAcquire()).toBe(true)
  })

  it('defaults to Date.now', () => {
    const realNow = vi.spyOn(Date, 'now').mockReturnValue(123_456)
    try {
      const limiter = new RateLimiter(1, 1_000)
      expect(limiter.tryAcquire()).toBe(true)
      expect(realNow).toHaveBeenCalled()
      expect(limiter.tryAcquire()).toBe(false)
    } finally {
      realNow.mockRestore()
    }
  })
})

describe('RateLimiter cooldown', () => {
  it('blockFor refuses requests even while window capacity exists', () => {
    let now = 0
    const limiter = new RateLimiter(5, 1_000, () => now)

    expect(limiter.tryAcquire()).toBe(true)
    limiter.blockFor(2_000)

    expect(limiter.isBlocked()).toBe(true)
    expect(limiter.blockedRemainingMs()).toBe(2_000)
    expect(limiter.tryAcquire()).toBe(false)
    expect(limiter.remaining()).toBe(0)
    expect(limiter.retryAfterMs()).toBe(2_000)

    // Cooldown clears naturally after it expires.
    now = 1_500
    expect(limiter.blockedRemainingMs()).toBe(500)
    expect(limiter.tryAcquire()).toBe(false)

    now = 2_000
    expect(limiter.isBlocked()).toBe(false)
    expect(limiter.blockedRemainingMs()).toBe(0)
    expect(limiter.tryAcquire()).toBe(true)
  })

  it('blockUntil refuses requests until the timestamp passes', () => {
    let now = 1_000
    const limiter = new RateLimiter(2, 10_000, () => now)

    limiter.blockUntil(3_000)

    expect(limiter.tryAcquire()).toBe(false)
    expect(limiter.retryAfterMs()).toBe(2_000)

    now = 3_000
    expect(limiter.tryAcquire()).toBe(true)
  })

  it('blockFor ignores non-positive or non-finite values', () => {
    const limiter = new RateLimiter(1, 1_000, () => 0)
    limiter.blockFor(0)
    limiter.blockFor(-100)
    limiter.blockFor(Number.NaN)
    expect(limiter.isBlocked()).toBe(false)
    expect(limiter.tryAcquire()).toBe(true)
  })

  it('reset clears the cooldown', () => {
    const limiter = new RateLimiter(1, 1_000, () => 0)
    limiter.blockFor(5_000)
    expect(limiter.isBlocked()).toBe(true)

    limiter.reset()

    expect(limiter.isBlocked()).toBe(false)
    expect(limiter.tryAcquire()).toBe(true)
  })
})

describe('RateLimiter persistence', () => {
  const KEY = 'scanister.testRateLimit.v1'

  it('shares timestamps between limiters using the same storage key', () => {
    let now = 0
    const storage = createMemoryStorage()

    const first = new RateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => now,
      storageKey: KEY,
      storage,
    })
    expect(first.tryAcquire()).toBe(true)
    expect(first.tryAcquire()).toBe(true)
    expect(first.tryAcquire()).toBe(false)

    // A "second tab"/reload with the same key sees the consumed budget.
    const second = new RateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => now,
      storageKey: KEY,
      storage,
    })
    expect(second.tryAcquire()).toBe(false)
    expect(second.remaining()).toBe(0)

    // The budget slides with time even across instances.
    now = 60_001
    expect(second.tryAcquire()).toBe(true)
  })

  it('shares the cooldown between limiters using the same storage key', () => {
    let now = 0
    const storage = createMemoryStorage()

    const first = new RateLimiter({
      maxRequests: 5,
      windowMs: 60_000,
      now: () => now,
      storageKey: KEY,
      storage,
    })
    first.blockFor(30_000)

    const second = new RateLimiter({
      maxRequests: 5,
      windowMs: 60_000,
      now: () => now,
      storageKey: KEY,
      storage,
    })
    expect(second.isBlocked()).toBe(true)
    expect(second.tryAcquire()).toBe(false)

    now = 30_000
    expect(second.tryAcquire()).toBe(true)
  })

  it('persists state on every acquire and reset', () => {
    const storage = createMemoryStorage()
    const limiter = new RateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => 100,
      storageKey: KEY,
      storage,
    })

    limiter.tryAcquire()
    expect(storage.getItem(KEY)).not.toBeNull()

    limiter.reset()
    const persisted = JSON.parse(storage.getItem(KEY) ?? '{}') as { timestamps: number[] }
    expect(persisted.timestamps).toEqual([])
  })

  it('accepts the legacy bare-array format', () => {
    const storage = createMemoryStorage({ [KEY]: JSON.stringify([10, 20]) })
    const limiter = new RateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => 30,
      storageKey: KEY,
      storage,
    })

    // Both legacy timestamps are inside the window: no capacity left.
    expect(limiter.tryAcquire()).toBe(false)
  })

  it('falls back to memory-only behaviour when storage throws', () => {
    const brokenStorage: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }

    const limiter = new RateLimiter({
      maxRequests: 1,
      windowMs: 60_000,
      now: () => 0,
      storageKey: KEY,
      storage: brokenStorage,
    })

    expect(() => limiter.tryAcquire()).not.toThrow()
    expect(limiter.tryAcquire()).toBe(false)
    expect(() => limiter.blockFor(1_000)).not.toThrow()
    expect(limiter.isBlocked()).toBe(true)
  })

  it('ignores malformed persisted JSON', () => {
    const storage = createMemoryStorage({ [KEY]: 'not json {' })
    const limiter = new RateLimiter({
      maxRequests: 1,
      windowMs: 60_000,
      now: () => 0,
      storageKey: KEY,
      storage,
    })

    expect(limiter.remaining()).toBe(1)
    expect(limiter.tryAcquire()).toBe(true)
  })

  it('is memory-only when no storageKey is given', () => {
    const limiter = new RateLimiter({ maxRequests: 1, windowMs: 60_000, now: () => 0 })
    expect(limiter.tryAcquire()).toBe(true)
    expect(limiter.tryAcquire()).toBe(false)
  })
})
