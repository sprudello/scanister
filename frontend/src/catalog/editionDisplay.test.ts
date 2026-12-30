import { editionDisplayName, editionDisplayNameFromParts, editionTypeOf } from './editionDisplay'

describe('editionDisplay', () => {
  describe('editionTypeOf', () => {
    it("returns 'STANDARD' only for exactly 'STANDARD'", () => {
      expect(editionTypeOf({ editionType: 'STANDARD' })).toBe('STANDARD')
    })

    it("treats 'SPECIAL' as SPECIAL", () => {
      expect(editionTypeOf({ editionType: 'SPECIAL' })).toBe('SPECIAL')
    })

    it('treats missing, null or unknown types as SPECIAL', () => {
      expect(editionTypeOf({})).toBe('SPECIAL')
      expect(editionTypeOf({ editionType: null })).toBe('SPECIAL')
      expect(editionTypeOf({ editionType: undefined })).toBe('SPECIAL')
      // Unknown values (e.g. from an older server) are treated as SPECIAL.
      expect(editionTypeOf({ editionType: 'LIMITED' as unknown as 'STANDARD' | 'SPECIAL' })).toBe(
        'SPECIAL',
      )
    })
  })

  describe('editionDisplayName', () => {
    it('uses the flavour name for a Standard edition', () => {
      expect(
        editionDisplayName(
          { name: 'Original', editionType: 'STANDARD', flavourName: 'Original' },
          'Original',
        ),
      ).toBe('Original')
    })

    it('prefers the explicit flavourName argument over edition.flavourName', () => {
      expect(
        editionDisplayName(
          { name: 'whatever', editionType: 'STANDARD', flavourName: 'Stored flavour' },
          'Explicit flavour',
        ),
      ).toBe('Explicit flavour')
    })

    it('falls back to the edition name when no non-empty flavour name exists', () => {
      expect(editionDisplayName({ name: 'Fallback name', editionType: 'STANDARD' })).toBe(
        'Fallback name',
      )
      expect(
        editionDisplayName({ name: 'Fallback name', editionType: 'STANDARD', flavourName: null }),
      ).toBe('Fallback name')
      // Whitespace-only flavour names do not count as a flavour name.
      expect(editionDisplayName({ name: 'Fallback name', editionType: 'STANDARD' }, '   ')).toBe(
        'Fallback name',
      )
    })

    it('trims the flavour name for a Standard edition', () => {
      expect(editionDisplayName({ name: 'x', editionType: 'STANDARD' }, '  Tropical  ')).toBe(
        'Tropical',
      )
    })

    it('uses the own name for a Special edition even when a flavour name exists', () => {
      expect(
        editionDisplayName(
          { name: 'Summer Edition', editionType: 'SPECIAL', flavourName: 'Original' },
          'Original',
        ),
      ).toBe('Summer Edition')
    })

    it('treats null or missing type as SPECIAL and shows the own name', () => {
      expect(editionDisplayName({ name: 'Legacy name', flavourName: 'Original' }, 'Original')).toBe(
        'Legacy name',
      )
      expect(
        editionDisplayName({ name: 'Legacy name', editionType: null, flavourName: 'Original' }),
      ).toBe('Legacy name')
    })
  })

  describe('editionDisplayNameFromParts', () => {
    it('shows the flavour name for a Standard edition', () => {
      expect(editionDisplayNameFromParts('Original', 'STANDARD', 'Original')).toBe('Original')
    })

    it('falls back to the own name when the flavour name is missing or empty', () => {
      expect(editionDisplayNameFromParts('Fallback name', 'STANDARD')).toBe('Fallback name')
      expect(editionDisplayNameFromParts('Fallback name', 'STANDARD', null)).toBe('Fallback name')
      expect(editionDisplayNameFromParts('Fallback name', 'STANDARD', '  ')).toBe('Fallback name')
    })

    it('shows the own name for a Special edition', () => {
      expect(editionDisplayNameFromParts('Summer Edition', 'SPECIAL', 'Original')).toBe(
        'Summer Edition',
      )
    })

    it('treats null or missing type as SPECIAL and shows the own name', () => {
      expect(editionDisplayNameFromParts('Legacy name', null, 'Original')).toBe('Legacy name')
      expect(editionDisplayNameFromParts('Legacy name', undefined, 'Original')).toBe('Legacy name')
    })
  })
})
