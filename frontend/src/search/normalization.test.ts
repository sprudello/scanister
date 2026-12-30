import { MAX_QUERY_LENGTH, normalizeSearchQuery, normalizeSearchText } from './normalization'

describe('MAX_QUERY_LENGTH', () => {
  it('is 200 code points', () => {
    expect(MAX_QUERY_LENGTH).toBe(200)
  })
})

describe('normalizeSearchText', () => {
  it('folds case', () => {
    expect(normalizeSearchText('RED BULL')).toBe('red bull')
    expect(normalizeSearchText('MiXeD CaSe')).toBe('mixed case')
  })

  it('strips diacritics', () => {
    expect(normalizeSearchText('Crème Brûlée')).toBe('creme brulee')
    expect(normalizeSearchText('Jalapeño')).toBe('jalapeno')
    expect(normalizeSearchText('café à la crème')).toBe('cafe a la creme')
  })

  it('replaces punctuation and dashes with spaces', () => {
    expect(normalizeSearchText('Red-Bull!!')).toBe('red bull')
    expect(normalizeSearchText('a/b, c; d: e? f! g')).toBe('a b c d e f g')
    expect(normalizeSearchText('(test) [x] {y}')).toBe('test x y')
  })

  it('collapses whitespace and trims', () => {
    expect(normalizeSearchText('  Red   Bull  ')).toBe('red bull')
    expect(normalizeSearchText('\t red \n bull \t')).toBe('red bull')
    expect(normalizeSearchText('a - b')).toBe('a b')
  })

  it('preserves digits (EAN codes)', () => {
    expect(normalizeSearchText('4006381333931')).toBe('4006381333931')
    expect(normalizeSearchText('ean: 4006381333931')).toBe('ean 4006381333931')
  })

  it('preserves Unicode letters beyond ASCII', () => {
    expect(normalizeSearchText('日本語')).toBe('日本語')
    expect(normalizeSearchText('Привет мир')).toBe('привет мир')
    expect(normalizeSearchText('Ünïcödé Tëxt')).toBe('unicode text')
  })

  it('returns empty string for empty input', () => {
    expect(normalizeSearchText('')).toBe('')
  })

  it('returns empty string for whitespace-only input', () => {
    expect(normalizeSearchText('   ')).toBe('')
    expect(normalizeSearchText('\t\n ')).toBe('')
  })

  it('returns empty string for non-string input', () => {
    // @ts-expect-error testing runtime behavior with wrong type
    expect(normalizeSearchText(null)).toBe('')
    // @ts-expect-error testing runtime behavior with wrong type
    expect(normalizeSearchText(undefined)).toBe('')
    // @ts-expect-error testing runtime behavior with wrong type
    expect(normalizeSearchText(123)).toBe('')
    // @ts-expect-error testing runtime behavior with wrong type
    expect(normalizeSearchText({})).toBe('')
  })

  it('returns empty string for punctuation-only input', () => {
    expect(normalizeSearchText('!!!')).toBe('')
    expect(normalizeSearchText('---')).toBe('')
    expect(normalizeSearchText('...')).toBe('')
  })
})

describe('normalizeSearchQuery', () => {
  it('folds case and diacritics like normalizeSearchText', () => {
    expect(normalizeSearchQuery('Crème Brûlée')).toBe('creme brulee')
    expect(normalizeSearchQuery('Jalapeño')).toBe('jalapeno')
    expect(normalizeSearchQuery('RED BULL')).toBe('red bull')
  })

  it('returns empty string for empty input', () => {
    expect(normalizeSearchQuery('')).toBe('')
  })

  it('returns empty string for punctuation-only input', () => {
    expect(normalizeSearchQuery('!!!')).toBe('')
    expect(normalizeSearchQuery('---')).toBe('')
  })

  it('caps at 200 code points (ASCII)', () => {
    const longInput = 'a'.repeat(250)
    const result = normalizeSearchQuery(longInput)
    expect(result).toBe('a'.repeat(200))
    expect(result.length).toBe(200)
  })

  it('caps at 200 code points (multi-byte characters)', () => {
    // 'é' is a single code point after normalization.
    const longInput = 'é'.repeat(250)
    const result = normalizeSearchQuery(longInput)
    expect(result).toBe('e'.repeat(200))
    expect(result.length).toBe(200)
  })

  it('does not split surrogate pairs when capping', () => {
    // '😀' is a single code point (surrogate pair in UTF-16).
    // 300 emoji followed by 'abc' -> capped to 200 code points = 200 emoji.
    // After normalization, emoji are removed, so result is ''.
    const input = '😀'.repeat(300) + 'abc'
    const result = normalizeSearchQuery(input)
    expect(result).toBe('')

    // 'a' + 300 emoji + 'b' -> capped to 200 code points = 'a' + 199 emoji.
    // After normalization: 'a' remains, emoji removed, 'b' dropped (beyond cap).
    const input2 = 'a' + '😀'.repeat(300) + 'b'
    const result2 = normalizeSearchQuery(input2)
    expect(result2).toBe('a')

    // 199 'a' + '😀' + 'b' -> capped to 200 code points = 199 'a' + '😀'.
    // After normalization: 199 'a', emoji removed, 'b' dropped (beyond cap).
    const input3 = 'a'.repeat(199) + '😀' + 'b'
    const result3 = normalizeSearchQuery(input3)
    expect(result3).toBe('a'.repeat(199))
  })

  it('returns empty string for non-string input', () => {
    // @ts-expect-error testing runtime behavior with wrong type
    expect(normalizeSearchQuery(null)).toBe('')
    // @ts-expect-error testing runtime behavior with wrong type
    expect(normalizeSearchQuery(undefined)).toBe('')
    // @ts-expect-error testing runtime behavior with wrong type
    expect(normalizeSearchQuery(123)).toBe('')
  })

  it('preserves digits in long queries', () => {
    const ean = '4006381333931'
    const result = normalizeSearchQuery(ean)
    expect(result).toBe(ean)
  })
})
