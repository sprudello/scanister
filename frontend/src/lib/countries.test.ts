import { COUNTRIES, countryName } from './countries'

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
