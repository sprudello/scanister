import { formatDate } from './formatDate'

describe('formatDate', () => {
  it('formats a local Date as DD.MM.YYYY', () => {
    // Local date components, not UTC.
    expect(formatDate(new Date(2026, 11, 29))).toBe('29.12.2026')
  })

  it('zero-pads day and month to two digits', () => {
    expect(formatDate(new Date(2026, 0, 5))).toBe('05.01.2026')
  })

  it('formats an ISO timestamp using local date components (midday avoids TZ edge cases)', () => {
    // Midday UTC stays on the same calendar day in any sane test timezone offset.
    expect(formatDate('2026-12-29T12:00:00Z')).toBe('29.12.2026')
  })

  it('returns an empty string for an invalid date string', () => {
    expect(formatDate('not-a-date')).toBe('')
  })

  it('returns an empty string for an Invalid Date object', () => {
    expect(formatDate(new Date('nope'))).toBe('')
  })
})
