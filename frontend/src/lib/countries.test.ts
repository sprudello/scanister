import {
  COUNTRIES,
  countryName,
  CORE_COUNTRY_CODES,
  COUNTRY_ALIASES,
  countryAliases,
  isKnownCountryCode,
  getLastUsedCountry,
  rememberLastUsedCountry,
  getRecentCountries,
  clearCountryPreferences,
  listCountriesForPicker,
  searchCountries,
} from './countries'

describe('COUNTRIES', () => {
  it('contains common codes DE, CH, US, FR and GB', () => {
    const codes = COUNTRIES.map((c) => c.code)
    expect(codes).toContain('DE')
    expect(codes).toContain('CH')
    expect(codes).toContain('US')
    expect(codes).toContain('FR')
    expect(codes).toContain('GB')
  })

  it('has only 2-letter uppercase codes', () => {
    for (const country of COUNTRIES) {
      expect(country.code).toMatch(/^[A-Z]{2}$/)
    }
  })

  it('has unique codes', () => {
    const codes = COUNTRIES.map((c) => c.code)
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('is sorted alphabetically by name (case-insensitive)', () => {
    const names = COUNTRIES.map((c) => c.name.toLowerCase())
    const sorted = [...names].sort()
    expect(names).toEqual(sorted)
  })

  it('has a non-empty English name for every entry', () => {
    for (const country of COUNTRIES) {
      expect(country.name.trim()).not.toBe('')
    }
  })

  it('lists at least the ~249 officially assigned codes', () => {
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(240)
  })
})

describe('countryName', () => {
  it('returns the English name for known codes', () => {
    expect(countryName('DE')).toBe('Germany')
    expect(countryName('CH')).toBe('Switzerland')
    expect(countryName('US')).toBe('United States')
  })

  it('is case-insensitive for input codes', () => {
    expect(countryName('de')).toBe('Germany')
  })

  it('falls back to the raw code for unknown codes', () => {
    expect(countryName('XX')).toBe('XX')
  })

  it('returns an empty string for null, undefined or empty input', () => {
    expect(countryName(null)).toBe('')
    expect(countryName(undefined)).toBe('')
    expect(countryName('')).toBe('')
  })
})

describe('CORE_COUNTRY_CODES', () => {
  it('contains CH, DE, AT, FR, IT in order', () => {
    expect(CORE_COUNTRY_CODES).toEqual(['CH', 'DE', 'AT', 'FR', 'IT'])
  })
})

describe('COUNTRY_ALIASES', () => {
  it('provides aliases for core countries', () => {
    expect(COUNTRY_ALIASES['CH']).toContain('Schweiz')
    expect(COUNTRY_ALIASES['DE']).toContain('Deutschland')
    expect(COUNTRY_ALIASES['AT']).toContain('Österreich')
    expect(COUNTRY_ALIASES['FR']).toContain('Frankreich')
    expect(COUNTRY_ALIASES['IT']).toContain('Italien')
  })

  it('provides aliases for common countries', () => {
    expect(COUNTRY_ALIASES['GB']).toContain('UK')
    expect(COUNTRY_ALIASES['US']).toContain('USA')
    expect(COUNTRY_ALIASES['ES']).toContain('Spanien')
  })
})

describe('countryAliases', () => {
  it('returns aliases for known codes', () => {
    expect(countryAliases('CH')).toContain('Schweiz')
    expect(countryAliases('DE')).toContain('Deutschland')
  })

  it('is case-insensitive', () => {
    expect(countryAliases('ch')).toEqual(countryAliases('CH'))
  })

  it('returns empty array for unknown codes', () => {
    expect(countryAliases('XX')).toEqual([])
  })
})

describe('isKnownCountryCode', () => {
  it('returns true for known codes', () => {
    expect(isKnownCountryCode('CH')).toBe(true)
    expect(isKnownCountryCode('DE')).toBe(true)
    expect(isKnownCountryCode('US')).toBe(true)
  })

  it('is case-insensitive', () => {
    expect(isKnownCountryCode('ch')).toBe(true)
    expect(isKnownCountryCode('de')).toBe(true)
  })

  it('returns false for unknown codes', () => {
    expect(isKnownCountryCode('XX')).toBe(false)
    expect(isKnownCountryCode('Germany')).toBe(false)
    expect(isKnownCountryCode('')).toBe(false)
  })
})

describe('getLastUsedCountry and rememberLastUsedCountry', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('returns empty string when no last used country is set', () => {
    expect(getLastUsedCountry()).toBe('')
  })

  it('remembers and retrieves a valid country code', () => {
    rememberLastUsedCountry('DE')
    expect(getLastUsedCountry()).toBe('DE')
  })

  it('is case-insensitive when storing codes', () => {
    rememberLastUsedCountry('de')
    expect(getLastUsedCountry()).toBe('DE')
  })

  it('ignores invalid country codes', () => {
    rememberLastUsedCountry('XX')
    expect(getLastUsedCountry()).toBe('')
  })

  it('returns empty string after localStorage.clear() even if memory had a value', () => {
    rememberLastUsedCountry('CH')
    expect(getLastUsedCountry()).toBe('CH')
    localStorage.clear()
    expect(getLastUsedCountry()).toBe('')
  })

  it('returns empty string when key is missing after a previous remember', () => {
    rememberLastUsedCountry('DE')
    localStorage.removeItem('scanister.countryPicker.lastUsed')
    expect(getLastUsedCountry()).toBe('')
  })

  it('does not throw when localStorage throws and uses memory fallback', () => {
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage unavailable')
    })
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable')
    })

    expect(() => rememberLastUsedCountry('CH')).not.toThrow()
    // Memory fallback should work.
    expect(getLastUsedCountry()).toBe('CH')

    getItemSpy.mockRestore()
    setItemSpy.mockRestore()

    // Clean up memory state for next tests.
    rememberLastUsedCountry('DE')
    localStorage.clear()
  })
})

describe('clearCountryPreferences', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('clears last used and recent countries from storage and memory', () => {
    rememberLastUsedCountry('CH')
    rememberLastUsedCountry('DE')

    expect(getLastUsedCountry()).toBe('DE')
    expect(getRecentCountries()).toEqual(['DE', 'CH'])

    clearCountryPreferences()

    expect(getLastUsedCountry()).toBe('')
    expect(getRecentCountries()).toEqual([])
    expect(localStorage.getItem('scanister.countryPicker.lastUsed')).toBeNull()
    expect(localStorage.getItem('scanister.countryPicker.recent')).toBeNull()
  })

  it('clears memory even when dirty flag is set from failed write', () => {
    // Set up dirty state by making setItem throw.
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage full')
    })

    rememberLastUsedCountry('CH')

    // Memory should have CH but dirty flag should be true.
    expect(getLastUsedCountry()).toBe('CH')
    expect(getRecentCountries()).toEqual(['CH'])

    setItemSpy.mockRestore()

    // Clear should reset everything including dirty flag.
    clearCountryPreferences()

    expect(getLastUsedCountry()).toBe('')
    expect(getRecentCountries()).toEqual([])
    expect(localStorage.getItem('scanister.countryPicker.lastUsed')).toBeNull()
    expect(localStorage.getItem('scanister.countryPicker.recent')).toBeNull()
  })
})

describe('getRecentCountries', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('returns empty array when no recents are set', () => {
    expect(getRecentCountries()).toEqual([])
  })

  it('remembers recent countries in order of use', () => {
    rememberLastUsedCountry('DE')
    rememberLastUsedCountry('FR')
    expect(getRecentCountries()).toEqual(['FR', 'DE'])
  })

  it('moves duplicates to the front', () => {
    rememberLastUsedCountry('DE')
    rememberLastUsedCountry('FR')
    rememberLastUsedCountry('DE')
    expect(getRecentCountries()).toEqual(['DE', 'FR'])
  })

  it('caps the recent list at 5 entries', () => {
    rememberLastUsedCountry('CH')
    rememberLastUsedCountry('DE')
    rememberLastUsedCountry('AT')
    rememberLastUsedCountry('FR')
    rememberLastUsedCountry('IT')
    rememberLastUsedCountry('ES')
    const recent = getRecentCountries()
    expect(recent.length).toBe(5)
    expect(recent[0]).toBe('ES')
  })

  it('returns empty array for malformed JSON', () => {
    localStorage.setItem('scanister.countryPicker.recent', 'not json')
    expect(getRecentCountries()).toEqual([])
  })

  it('returns empty array after localStorage.clear() even if memory had entries', () => {
    rememberLastUsedCountry('DE')
    rememberLastUsedCountry('FR')
    expect(getRecentCountries()).toEqual(['FR', 'DE'])
    localStorage.clear()
    expect(getRecentCountries()).toEqual([])
  })

  it('returns empty array for malformed JSON even after memory had entries', () => {
    rememberLastUsedCountry('CH')
    expect(getRecentCountries()).toContain('CH')
    localStorage.setItem('scanister.countryPicker.recent', '{invalid json}')
    expect(getRecentCountries()).toEqual([])
  })

  it('keeps memory consistent when second setItem throws', () => {
    // First call works normally.
    rememberLastUsedCountry('DE')
    expect(getRecentCountries()).toEqual(['DE'])

    // Now make setItem throw on the second write (recent list).
    let callCount = 0
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        // First write (last used) succeeds.
        return
      }
      // Second write (recent list) throws.
      throw new Error('Storage full')
    })

    expect(() => rememberLastUsedCountry('FR')).not.toThrow()

    // With dirty flag, getters should use memory even though getItem works.
    expect(getRecentCountries()).toEqual(['FR', 'DE'])
    expect(getLastUsedCountry()).toBe('FR')

    setItemSpy.mockRestore()

    // After restoring spies and calling remember with working storage,
    // dirty flag should be cleared and localStorage is authoritative again.
    rememberLastUsedCountry('AT')
    expect(getRecentCountries()).toEqual(['AT', 'FR', 'DE'])
    expect(getLastUsedCountry()).toBe('AT')

    // Clean up for next tests.
    localStorage.clear()
  })

  it('does not throw when localStorage throws and uses memory fallback', () => {
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage unavailable')
    })

    expect(() => getRecentCountries()).not.toThrow()
    const result = getRecentCountries()
    expect(Array.isArray(result)).toBe(true)

    getItemSpy.mockRestore()

    // Clean up memory state for next tests.
    rememberLastUsedCountry('DE')
    localStorage.clear()
  })
})

describe('listCountriesForPicker', () => {
  it('orders recents first, then core countries, then alphabetical', () => {
    const result = listCountriesForPicker(['ES', 'NL'])
    expect(result[0].code).toBe('ES')
    expect(result[1].code).toBe('NL')
    // Core countries should follow.
    expect(result.slice(2, 7).map((c) => c.code)).toEqual(['CH', 'DE', 'AT', 'FR', 'IT'])
  })

  it('deduplicates recents and core countries', () => {
    const result = listCountriesForPicker(['CH', 'DE'])
    // CH and DE should appear once, at the front.
    expect(result[0].code).toBe('CH')
    expect(result[1].code).toBe('DE')
    // They should not appear again in core section.
    const chCount = result.filter((c) => c.code === 'CH').length
    const deCount = result.filter((c) => c.code === 'DE').length
    expect(chCount).toBe(1)
    expect(deCount).toBe(1)
  })

  it('includes all countries exactly once', () => {
    const result = listCountriesForPicker([])
    expect(result.length).toBe(COUNTRIES.length)
    const codes = new Set(result.map((c) => c.code))
    expect(codes.size).toBe(COUNTRIES.length)
  })
})

describe('searchCountries', () => {
  it('returns base order for empty query', () => {
    const result = searchCountries('')
    expect(result).toEqual(listCountriesForPicker([]))
  })

  it('searches by code', () => {
    const result = searchCountries('CH')
    expect(result[0].code).toBe('CH')
  })

  it('searches by English name', () => {
    const result = searchCountries('Switzerland')
    expect(result.some((c) => c.code === 'CH')).toBe(true)
  })

  it('searches by alias Schweiz', () => {
    const result = searchCountries('Schweiz')
    expect(result.some((c) => c.code === 'CH')).toBe(true)
  })

  it('searches by alias Suisse', () => {
    const result = searchCountries('Suisse')
    expect(result.some((c) => c.code === 'CH')).toBe(true)
  })

  it('searches by alias Deutschland', () => {
    const result = searchCountries('Deutschland')
    expect(result.some((c) => c.code === 'DE')).toBe(true)
  })

  it('searches by alias Österreich', () => {
    const result = searchCountries('Österreich')
    expect(result.some((c) => c.code === 'AT')).toBe(true)
  })

  it('is case-insensitive', () => {
    const result1 = searchCountries('switzerland')
    const result2 = searchCountries('Switzerland')
    expect(result1).toEqual(result2)
  })

  it('handles typos with fuzzy matching', () => {
    const result = searchCountries('Swizerland')
    expect(result.some((c) => c.code === 'CH')).toBe(true)
  })

  it('returns empty array for no matches', () => {
    const result = searchCountries('xyz123')
    expect(result).toEqual([])
  })
})
