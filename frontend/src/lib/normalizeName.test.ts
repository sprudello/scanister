import { normalizeName } from './normalizeName'

describe('normalizeName', () => {
  it('"Red Bull" -> "red bull"', () => {
    expect(normalizeName('Red Bull')).toBe('red bull')
  })

  it('"Red-Bull  Edition!" -> "red bull edition"', () => {
    expect(normalizeName('Red-Bull  Edition!')).toBe('red bull edition')
  })

  it('"Crème Brûlée" -> "creme brulee"', () => {
    expect(normalizeName('Crème Brûlée')).toBe('creme brulee')
  })

  it('"Coca-Cola" -> "coca cola"', () => {
    expect(normalizeName('Coca-Cola')).toBe('coca cola')
  })

  it('collapses multiple spaces to one', () => {
    expect(normalizeName('a   b')).toBe('a b')
  })

  it('trims leading and trailing whitespace', () => {
    expect(normalizeName('  hello  ')).toBe('hello')
  })

  it('returns empty string for punctuation-only input', () => {
    expect(normalizeName('!@#$%^&*()')).toBe('')
  })

  it('returns empty string for empty input', () => {
    expect(normalizeName('')).toBe('')
  })

  it('strips combining marks from accented characters', () => {
    // Crème decomposed: C-r-è(with combining grave)-m-e -> creme
    expect(normalizeName('Crème')).toBe('creme')
  })

  it('handles Unicode letters (e.g. Cyrillic)', () => {
    expect(normalizeName('Привет мир')).toBe('привет мир')
  })

  it('handles mixed case and digits', () => {
    expect(normalizeName('Fanta 125')).toBe('fanta 125')
  })

  it('replaces hyphens, underscores, slashes with spaces', () => {
    expect(normalizeName('a-b_c/d')).toBe('a b c d')
  })

  it('handles tabs and newlines as whitespace', () => {
    expect(normalizeName('a\tb\nc')).toBe('a b c')
  })

  it('drops fraction characters (not decimal digits)', () => {
    expect(normalizeName('500 ml ½ l')).toBe('500 ml l')
  })

  it('drops Roman numeral characters', () => {
    expect(normalizeName('Ⅳ')).toBe('')
  })

  it('preserves supplementary-plane letters', () => {
    // U+10400 DESERET CAPITAL LETTER LONG I is a letter (Lo), kept but lowercased to U+10428.
    expect(normalizeName('\u{10400}')).toBe('\u{10428}')
  })
})
