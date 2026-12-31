import { describe, it, expect } from 'vitest'
import { en } from '../i18n/en'
import {
  brandProgressText,
  brandSummaryLine,
  editionProgressShort,
  formatEditionCount,
  formatFlavourCount,
} from './catalogueCounts'

describe('formatFlavourCount', () => {
  it('uses the singular form for 1', () => {
    expect(formatFlavourCount(1)).toBe('1 flavour')
    expect(formatFlavourCount(1)).toBe(en.catalogBrowse.flavourCountOne)
  })

  it('uses the plural form for 0 and 2+', () => {
    expect(formatFlavourCount(0)).toBe('0 flavours')
    expect(formatFlavourCount(2)).toBe('2 flavours')
    expect(formatFlavourCount(7)).toBe('7 flavours')
  })
})

describe('formatEditionCount', () => {
  it('uses the singular form for 1', () => {
    expect(formatEditionCount(1)).toBe('1 edition')
    expect(formatEditionCount(1)).toBe(en.catalogBrowse.editionCountOne)
  })

  it('uses the plural form for 0 and 2+', () => {
    expect(formatEditionCount(0)).toBe('0 editions')
    expect(formatEditionCount(2)).toBe('2 editions')
    expect(formatEditionCount(5)).toBe('5 editions')
  })
})

describe('brandSummaryLine', () => {
  it('joins flavour and edition counts with a separator', () => {
    expect(brandSummaryLine(2, 3)).toBe('2 flavours · 3 editions')
    expect(brandSummaryLine(1, 1)).toBe('1 flavour · 1 edition')
    expect(brandSummaryLine(0, 2)).toBe('0 flavours · 2 editions')
  })

  it('shows "No editions yet" instead of a zero edition count', () => {
    expect(brandSummaryLine(1, 0)).toBe('1 flavour · No editions yet')
    expect(brandSummaryLine(3, 0)).toBe('3 flavours · No editions yet')
    expect(brandSummaryLine(0, 0)).toBe('0 flavours · No editions yet')
  })
})

describe('brandProgressText', () => {
  it('shows "No editions yet" for zero or negative totals', () => {
    expect(brandProgressText(0, 0)).toBe('No editions yet')
    expect(brandProgressText(0, -1)).toBe('No editions yet')
    expect(brandProgressText(1, 0)).toBe('No editions yet')
  })

  it('shows partial progress with singular and plural totals', () => {
    expect(brandProgressText(0, 1)).toBe('You have 0 of 1 edition')
    expect(brandProgressText(0, 3)).toBe('You have 0 of 3 editions')
    expect(brandProgressText(2, 3)).toBe('You have 2 of 3 editions')
  })

  it('shows complete progress with singular and plural totals', () => {
    expect(brandProgressText(1, 1)).toBe('All 1 edition collected')
    expect(brandProgressText(3, 3)).toBe('All 3 editions collected')
  })

  it('clamps owned above total to the complete form', () => {
    expect(brandProgressText(2, 1)).toBe('All 1 edition collected')
    expect(brandProgressText(5, 3)).toBe('All 3 editions collected')
  })
})

describe('editionProgressShort', () => {
  it('shows "No editions yet" for zero or negative totals', () => {
    expect(editionProgressShort(0, 0)).toBe('No editions yet')
    expect(editionProgressShort(0, -2)).toBe('No editions yet')
  })

  it('uses the singular form for a total of 1', () => {
    expect(editionProgressShort(0, 1)).toBe('0 of 1 edition')
    expect(editionProgressShort(1, 1)).toBe('1 of 1 edition')
  })

  it('uses the plural form for totals of 2+', () => {
    expect(editionProgressShort(1, 2)).toBe('1 of 2 editions')
    expect(editionProgressShort(2, 4)).toBe('2 of 4 editions')
  })
})
