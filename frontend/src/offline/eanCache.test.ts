import {
  EAN_CACHE_KEY,
  EAN_CACHE_TTL_MS,
  MAX_EAN_CACHE_ENTRIES,
  clearEanCache,
  getCachedOffProduct,
  putCachedOffProduct,
  sanitizeOffImageUrl,
} from './eanCache'
import type { OffProduct } from './eanCache'

const product: OffProduct = {
  code: '4006381333931',
  name: 'Test Product',
  brands: ['Test Brand'],
  quantity: '330 ml',
  imageUrl: 'https://images.openfoodfacts.org/test.jpg',
}

describe('eanCache constants', () => {
  it('TTL is 7 days', () => {
    expect(EAN_CACHE_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('uses a versioned storage key', () => {
    expect(EAN_CACHE_KEY).toBe('scanister.eanCache.v1')
  })

  it('caps the cache at MAX_EAN_CACHE_ENTRIES entries', () => {
    expect(MAX_EAN_CACHE_ENTRIES).toBe(200)
  })
})

describe('sanitizeOffImageUrl', () => {
  it('accepts https openfoodfacts.org hosts and returns the normalized href', () => {
    expect(sanitizeOffImageUrl('https://images.openfoodfacts.org/front.jpg')).toBe(
      'https://images.openfoodfacts.org/front.jpg',
    )
    expect(sanitizeOffImageUrl('https://world.openfoodfacts.org/x.png')).toBe(
      'https://world.openfoodfacts.org/x.png',
    )
    expect(sanitizeOffImageUrl('https://openfoodfacts.org/y.png')).toBe(
      'https://openfoodfacts.org/y.png',
    )
  })

  it('trims surrounding whitespace before validating', () => {
    expect(sanitizeOffImageUrl('  https://images.openfoodfacts.org/front.jpg  ')).toBe(
      'https://images.openfoodfacts.org/front.jpg',
    )
  })

  it('rejects http, data and javascript URLs', () => {
    expect(sanitizeOffImageUrl('http://images.openfoodfacts.org/front.jpg')).toBeNull()
    expect(sanitizeOffImageUrl('data:image/png;base64,AAAA')).toBeNull()
    expect(sanitizeOffImageUrl('javascript:alert(1)')).toBeNull()
  })

  it('rejects hosts outside openfoodfacts.org', () => {
    expect(sanitizeOffImageUrl('https://evil.example.com/x.jpg')).toBeNull()
    // Substring tricks must not pass the hostname check.
    expect(sanitizeOffImageUrl('https://openfoodfacts.org.evil.com/x.jpg')).toBeNull()
  })

  it('rejects URLs with embedded credentials', () => {
    expect(sanitizeOffImageUrl('https://user:pass@images.openfoodfacts.org/x.jpg')).toBeNull()
    expect(sanitizeOffImageUrl('https://user@images.openfoodfacts.org/x.jpg')).toBeNull()
  })

  it('rejects empty, non-string and over-long values', () => {
    expect(sanitizeOffImageUrl(null)).toBeNull()
    expect(sanitizeOffImageUrl(undefined)).toBeNull()
    expect(sanitizeOffImageUrl('')).toBeNull()
    expect(sanitizeOffImageUrl('   ')).toBeNull()
    expect(sanitizeOffImageUrl(`https://images.openfoodfacts.org/${'a'.repeat(2048)}`)).toBeNull()
  })

  it('rejects unparseable URLs', () => {
    expect(sanitizeOffImageUrl('not a url')).toBeNull()
  })
})

describe('getCachedOffProduct / putCachedOffProduct', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('stores and returns a product', () => {
    putCachedOffProduct(product.code, product, 1_000)

    expect(getCachedOffProduct(product.code, 2_000)).toEqual(product)
  })

  it('returns the product right before expiry', () => {
    putCachedOffProduct(product.code, product, 1_000)

    // expiresAt = 1000 + TTL; one ms earlier is still valid.
    expect(getCachedOffProduct(product.code, 1_000 + EAN_CACHE_TTL_MS - 1)).toEqual(product)
  })

  it('is expired exactly at the TTL boundary (expiresAt > now)', () => {
    putCachedOffProduct(product.code, product, 1_000)

    expect(getCachedOffProduct(product.code, 1_000 + EAN_CACHE_TTL_MS)).toBeNull()
  })

  it('removes expired entries when reading', () => {
    putCachedOffProduct(product.code, product, 1_000)

    getCachedOffProduct(product.code, 1_000 + EAN_CACHE_TTL_MS)

    const stored = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    expect(stored[product.code]).toBeUndefined()
  })

  it('returns null for a missing code', () => {
    putCachedOffProduct(product.code, product, 1_000)

    expect(getCachedOffProduct('9999999999999', 2_000)).toBeNull()
  })

  it('returns null for malformed JSON and does not throw', () => {
    window.localStorage.setItem(EAN_CACHE_KEY, 'not json {')

    expect(getCachedOffProduct(product.code, 1_000)).toBeNull()
  })

  it('returns null when the stored value is not an object map', () => {
    window.localStorage.setItem(EAN_CACHE_KEY, JSON.stringify([1, 2, 3]))

    expect(getCachedOffProduct(product.code, 1_000)).toBeNull()
  })

  it('returns null for entries with a malformed shape and prunes them', () => {
    window.localStorage.setItem(
      EAN_CACHE_KEY,
      JSON.stringify({ [product.code]: { value: 'oops' } }),
    )

    expect(getCachedOffProduct(product.code, 1_000)).toBeNull()

    const stored = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    expect(stored[product.code]).toBeUndefined()
  })

  it('preserves irrelevant entries when writing and pruning', () => {
    const other: OffProduct = {
      code: '1111111111111',
      name: 'Other Product',
      brands: [],
      quantity: null,
      imageUrl: null,
    }

    // Fresh entry for another code plus an expired one.
    putCachedOffProduct(other.code, other, 5_000)
    putCachedOffProduct(product.code, product, 1_000)
    putCachedOffProduct('2222222222222', { ...product, code: '2222222222222' }, 1_000)

    // At t = 1000 + TTL the two old entries expire but the fresh one stays.
    const later = 1_000 + EAN_CACHE_TTL_MS
    putCachedOffProduct(product.code, product, later)

    expect(getCachedOffProduct(other.code, later)).toEqual(other)
    expect(getCachedOffProduct('2222222222222', later)).toBeNull()
  })

  it('ignores storage write errors (quota)', () => {
    // Start from a clean slate so the read-back below only sees this test's data.
    window.localStorage.removeItem(EAN_CACHE_KEY)

    // Spy on Storage.prototype: spying on the instance does not reliably
    // intercept jsdom Storage writes.
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })

    try {
      expect(() => putCachedOffProduct(product.code, product, 1_000)).not.toThrow()
      // Reading back fails silently and returns null.
      expect(getCachedOffProduct(product.code, 2_000)).toBeNull()
    } finally {
      setItem.mockRestore()
    }
  })

  it('returns null when localStorage access throws', () => {
    const getItem = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })

    try {
      expect(getCachedOffProduct(product.code, 1_000)).toBeNull()
    } finally {
      getItem.mockRestore()
    }
  })

  it('ignores invalid EAN codes on read and write', () => {
    putCachedOffProduct('not-a-code', product, 1_000)
    expect(getCachedOffProduct('not-a-code', 2_000)).toBeNull()
    expect(window.localStorage.getItem(EAN_CACHE_KEY)).toBeNull()

    putCachedOffProduct('12345', product, 1_000) // wrong length
    expect(getCachedOffProduct('12345', 2_000)).toBeNull()

    putCachedOffProduct('12a45678', product, 1_000) // non-digits
    expect(getCachedOffProduct('12a45678', 2_000)).toBeNull()

    expect(window.localStorage.getItem(EAN_CACHE_KEY)).toBeNull()
  })

  it('prunes and returns null for entries with a malformed value shape', () => {
    // brands is not an array of strings.
    window.localStorage.setItem(
      EAN_CACHE_KEY,
      JSON.stringify({
        [product.code]: { value: { ...product, brands: 'oops' }, expiresAt: 9_000 },
      }),
    )
    expect(getCachedOffProduct(product.code, 2_000)).toBeNull()

    const stored = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    expect(stored[product.code]).toBeUndefined()

    // name too long.
    window.localStorage.setItem(
      EAN_CACHE_KEY,
      JSON.stringify({
        [product.code]: { value: { ...product, name: 'x'.repeat(501) }, expiresAt: 9_000 },
      }),
    )
    expect(getCachedOffProduct(product.code, 2_000)).toBeNull()

    // code inside the value is invalid.
    window.localStorage.setItem(
      EAN_CACHE_KEY,
      JSON.stringify({ [product.code]: { value: { ...product, code: 'bad' }, expiresAt: 9_000 } }),
    )
    expect(getCachedOffProduct(product.code, 2_000)).toBeNull()

    // quantity has the wrong type.
    window.localStorage.setItem(
      EAN_CACHE_KEY,
      JSON.stringify({
        [product.code]: { value: { ...product, quantity: 330 }, expiresAt: 9_000 },
      }),
    )
    expect(getCachedOffProduct(product.code, 2_000)).toBeNull()

    const after = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    expect(after[product.code]).toBeUndefined()
  })

  it('sanitizes a hostile imageUrl to null on read and prunes nothing else', () => {
    window.localStorage.setItem(
      EAN_CACHE_KEY,
      JSON.stringify({
        [product.code]: {
          value: { ...product, imageUrl: 'http://evil.example.com/x.jpg' },
          expiresAt: 9_000,
        },
      }),
    )

    const cached = getCachedOffProduct(product.code, 2_000)
    expect(cached).not.toBeNull()
    expect(cached?.imageUrl).toBeNull()
    expect(cached?.name).toBe('Test Product')
  })

  it('sanitizes the imageUrl on write', () => {
    putCachedOffProduct(product.code, { ...product, imageUrl: 'javascript:alert(1)' }, 1_000)

    const stored = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as {
      [key: string]: { value: { imageUrl: string | null } }
    }
    expect(stored[product.code].value.imageUrl).toBeNull()
    expect(getCachedOffProduct(product.code, 2_000)?.imageUrl).toBeNull()
  })

  it('evicts soonest-expiring entries beyond MAX_EAN_CACHE_ENTRIES', () => {
    // Fill the cache past the cap: earliest expiry written first.
    for (let i = 0; i < MAX_EAN_CACHE_ENTRIES + 5; i++) {
      const code = String(1_000_000_000_000 + i) // 13 digits
      putCachedOffProduct(code, { ...product, code }, 1_000 + i)
    }

    const stored = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    expect(Object.keys(stored).length).toBe(MAX_EAN_CACHE_ENTRIES)

    // The five soonest-expiring entries (written first) were evicted.
    expect(stored['1000000000000']).toBeUndefined()
    expect(stored['1000000000004']).toBeUndefined()
    // The most recent entry survived.
    expect(stored[String(1_000_000_000_000 + MAX_EAN_CACHE_ENTRIES + 4)]).toBeDefined()
  })

  it('is safe with a __proto__ key in storage', () => {
    window.localStorage.setItem(
      EAN_CACHE_KEY,
      '{"__proto__":{"value":{},"expiresAt":9999999999999}}',
    )

    // Must not throw and must not treat Object.prototype as an entry.
    expect(getCachedOffProduct(product.code, 1_000)).toBeNull()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()

    putCachedOffProduct(product.code, product, 1_000)
    const stored = JSON.parse(window.localStorage.getItem(EAN_CACHE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    expect(Object.keys(stored)).toEqual([product.code])
    expect(getCachedOffProduct(product.code, 2_000)).toEqual(product)
  })
})

describe('clearEanCache', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('removes the cache key', () => {
    putCachedOffProduct(product.code, product, 1_000)
    expect(window.localStorage.getItem(EAN_CACHE_KEY)).not.toBeNull()

    clearEanCache()

    expect(window.localStorage.getItem(EAN_CACHE_KEY)).toBeNull()
    expect(getCachedOffProduct(product.code, 2_000)).toBeNull()
  })

  it('does not throw when localStorage access fails', () => {
    const removeItem = vi.spyOn(window.localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })

    expect(() => clearEanCache()).not.toThrow()

    removeItem.mockRestore()
  })
})
