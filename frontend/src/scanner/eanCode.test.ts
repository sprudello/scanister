import { isValidEanCode } from './eanCode'

describe('isValidEanCode', () => {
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
