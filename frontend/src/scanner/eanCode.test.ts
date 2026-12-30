import { isValidEanCode, validateScanCode, SUPPORTED_SCAN_SYMBOLOGIES } from './eanCode'

describe('isValidEanCode (legacy manual entry)', () => {
  it('accepts valid EAN-8 (8 digits)', () => {
    expect(isValidEanCode('12345678')).toBe(true)
  })

  it('accepts valid UPC-A (12 digits)', () => {
    expect(isValidEanCode('123456789012')).toBe(true)
  })

  it('accepts valid EAN-13 (13 digits)', () => {
    expect(isValidEanCode('4006381333931')).toBe(true)
  })

  it('rejects empty string', () => {
    expect(isValidEanCode('')).toBe(false)
  })

  it('rejects codes with non-digit characters', () => {
    expect(isValidEanCode('abc12345678')).toBe(false)
    expect(isValidEanCode('12345678a')).toBe(false)
    expect(isValidEanCode('12 345678')).toBe(false)
    expect(isValidEanCode('123-45678')).toBe(false)
    expect(isValidEanCode('1234567.8')).toBe(false)
  })

  it('rejects wrong lengths (digits only)', () => {
    expect(isValidEanCode('1234567')).toBe(false) // 7 digits
    expect(isValidEanCode('123456789')).toBe(false) // 9 digits
    expect(isValidEanCode('1234567890')).toBe(false) // 10 digits
    expect(isValidEanCode('12345678901')).toBe(false) // 11 digits
    expect(isValidEanCode('12345678901234')).toBe(false) // 14 digits
  })

  it('rejects whitespace-padded codes', () => {
    expect(isValidEanCode(' 12345678 ')).toBe(false)
    expect(isValidEanCode('\t12345678')).toBe(false)
    expect(isValidEanCode('12345678\n')).toBe(false)
  })

  it('rejects plus/minus signs', () => {
    expect(isValidEanCode('+12345678')).toBe(false)
    expect(isValidEanCode('-12345678')).toBe(false)
  })
})

describe('SUPPORTED_SCAN_SYMBOLOGIES', () => {
  it('lists exactly the four supported symbologies', () => {
    expect(SUPPORTED_SCAN_SYMBOLOGIES).toEqual(['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'])
  })
})

describe('validateScanCode', () => {
  describe('EAN-13', () => {
    it('accepts known valid EAN-13 (4006381333931)', () => {
      const result = validateScanCode('4006381333931', 'ean_13')
      expect(result).toEqual({ valid: true, code: '4006381333931', symbology: 'EAN_13' })
    })

    it('rejects EAN-13 with flipped check digit', () => {
      // 4006381333931 -> flip last digit to 2
      const result = validateScanCode('4006381333932', 'ean_13')
      expect(result).toEqual({ valid: false, reason: 'invalid_check_digit' })
    })

    it('rejects EAN-13 with wrong length', () => {
      const result = validateScanCode('400638133393', 'ean_13') // 12 digits
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('accepts format variants (case, hyphen)', () => {
      expect(validateScanCode('4006381333931', 'EAN_13').valid).toBe(true)
      expect(validateScanCode('4006381333931', 'ean-13').valid).toBe(true)
      expect(validateScanCode('4006381333931', 'Ean13').valid).toBe(true)
    })
  })

  describe('EAN-8', () => {
    it('accepts known valid EAN-8 (96385074)', () => {
      const result = validateScanCode('96385074', 'ean_8')
      expect(result).toEqual({ valid: true, code: '96385074', symbology: 'EAN_8' })
    })

    it('rejects EAN-8 with flipped check digit', () => {
      // 96385074 -> flip last digit to 5
      const result = validateScanCode('96385075', 'ean_8')
      expect(result).toEqual({ valid: false, reason: 'invalid_check_digit' })
    })

    it('rejects EAN-8 with wrong length', () => {
      const result = validateScanCode('9638507', 'ean_8') // 7 digits
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })
  })

  describe('UPC-A', () => {
    it('accepts known valid UPC-A (036000291452)', () => {
      const result = validateScanCode('036000291452', 'upc_a')
      expect(result).toEqual({ valid: true, code: '036000291452', symbology: 'UPC_A' })
    })

    it('rejects UPC-A with flipped check digit', () => {
      // 036000291452 -> flip last digit to 3
      const result = validateScanCode('036000291453', 'upc_a')
      expect(result).toEqual({ valid: false, reason: 'invalid_check_digit' })
    })

    it('rejects UPC-A with wrong length (13 digits treated as EAN-13)', () => {
      // Strict per format: 13-digit code under upc_a is rejected
      const result = validateScanCode('0360002914523', 'upc_a') // 13 digits
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('accepts format variants', () => {
      expect(validateScanCode('036000291452', 'UPC_A').valid).toBe(true)
      expect(validateScanCode('036000291452', 'upc-a').valid).toBe(true)
      expect(validateScanCode('036000291452', 'UpcA').valid).toBe(true)
    })
  })

  describe('UPC-E', () => {
    // Known valid UPC-E codes verified via GS1 expansion algorithm:
    // Rule a (last 5-9): 01234572 -> 012345000072
    // Rule b (last=4):   01234543 -> 012340000053
    // Rule c (last 0-2): 01234514 -> 012100003454
    // Rule d (last=3):   01234531 -> 012300000451
    // GS1 spec examples: 03456703, 09847531, 04567840, 01234558

    it('accepts valid UPC-E rule a (last digit 5-9)', () => {
      const result = validateScanCode('01234572', 'upc_e')
      expect(result).toEqual({ valid: true, code: '012345000072', symbology: 'UPC_E' })
    })

    it('accepts valid UPC-E rule b (last digit 4)', () => {
      const result = validateScanCode('01234543', 'upc_e')
      expect(result).toEqual({ valid: true, code: '012340000053', symbology: 'UPC_E' })
    })

    it('accepts valid UPC-E rule c (last digit 0-2)', () => {
      const result = validateScanCode('01234514', 'upc_e')
      expect(result).toEqual({ valid: true, code: '012100003454', symbology: 'UPC_E' })
    })

    it('accepts valid UPC-E rule d (last digit 3)', () => {
      const result = validateScanCode('01234531', 'upc_e')
      expect(result).toEqual({ valid: true, code: '012300000451', symbology: 'UPC_E' })
    })

    it('accepts GS1 spec example UPC-E 03456703', () => {
      const result = validateScanCode('03456703', 'upc_e')
      expect(result.valid).toBe(true)
      if (result.valid) {
        expect(result.symbology).toBe('UPC_E')
        expect(result.code).toBe('034000005673')
      }
    })

    it('accepts GS1 spec example UPC-E 01234558', () => {
      const result = validateScanCode('01234558', 'upc_e')
      expect(result.valid).toBe(true)
      if (result.valid) {
        expect(result.code).toBe('012345000058')
      }
    })

    it('returns expanded 12-digit UPC-A, not the raw 8 digits', () => {
      // The canonical code must be the GTIN-expanded UPC-A so lookups cannot
      // collide with an EAN-8 that happens to share the same 8 digits.
      const result = validateScanCode('01234572', 'upc_e')
      expect(result.valid).toBe(true)
      if (result.valid) {
        expect(result.code).toHaveLength(12)
        expect(result.code).not.toBe('01234572')
      }
    })

    it('rejects UPC-E with flipped check digit', () => {
      // 01234572 -> flip last digit to 3
      const result = validateScanCode('01234573', 'upc_e')
      expect(result).toEqual({ valid: false, reason: 'invalid_check_digit' })
    })

    it('rejects UPC-E with invalid number system (2)', () => {
      const result = validateScanCode('21234572', 'upc_e')
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('rejects UPC-E with wrong length', () => {
      const result = validateScanCode('0123457', 'upc_e') // 7 digits
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('accepts format variants', () => {
      expect(validateScanCode('01234572', 'UPC_E').valid).toBe(true)
      expect(validateScanCode('01234572', 'upc-e').valid).toBe(true)
      expect(validateScanCode('01234572', 'UpcE').valid).toBe(true)
    })
  })

  describe('unsupported formats', () => {
    it('rejects qr_code', () => {
      const result = validateScanCode('12345', 'qr_code')
      expect(result).toEqual({ valid: false, reason: 'unsupported_symbology' })
    })

    it('rejects code_128', () => {
      const result = validateScanCode('12345', 'code_128')
      expect(result).toEqual({ valid: false, reason: 'unsupported_symbology' })
    })

    it('rejects unknown format strings', () => {
      const result = validateScanCode('12345678', 'aztec')
      expect(result).toEqual({ valid: false, reason: 'unsupported_symbology' })
    })

    it('checks format before digits (unsupported wins)', () => {
      // Even with valid digits, unsupported format is rejected first
      const result = validateScanCode('4006381333931', 'pdf417')
      expect(result).toEqual({ valid: false, reason: 'unsupported_symbology' })
    })
  })

  describe('non-digit and whitespace handling', () => {
    it('trims surrounding whitespace then validates', () => {
      const result = validateScanCode('  4006381333931  ', 'ean_13')
      expect(result).toEqual({ valid: true, code: '4006381333931', symbology: 'EAN_13' })
    })

    it('rejects internal non-digit characters', () => {
      const result = validateScanCode('400-6381333931', 'ean_13')
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('rejects empty string after trim', () => {
      const result = validateScanCode('   ', 'ean_13')
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('rejects letters mixed with digits', () => {
      const result = validateScanCode('40063813339a1', 'ean_13')
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })
  })

  describe('cross-format strictness', () => {
    it('rejects 13-digit code reported as ean_8', () => {
      const result = validateScanCode('4006381333931', 'ean_8')
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('rejects 8-digit code reported as ean_13', () => {
      const result = validateScanCode('96385074', 'ean_13')
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })

    it('rejects 12-digit code reported as ean_8', () => {
      const result = validateScanCode('036000291452', 'ean_8')
      expect(result).toEqual({ valid: false, reason: 'invalid_format' })
    })
  })
})
