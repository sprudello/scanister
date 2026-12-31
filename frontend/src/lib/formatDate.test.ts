import { formatDate, formatDateTime } from './formatDate'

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

describe('formatDateTime', () => {
  it('formats a local Date as DD.MM.YYYY HH:MM with zero-padded time', () => {
    expect(formatDateTime(new Date(2026, 11, 30, 9, 5))).toBe('30.12.2026 09:05')
  })

  it('formats afternoon and evening times in 24h format', () => {
    expect(formatDateTime(new Date(2026, 11, 30, 15, 30))).toBe('30.12.2026 15:30')
    expect(formatDateTime(new Date(2026, 11, 30, 23, 59))).toBe('30.12.2026 23:59')
  })

  it('zero-pads single-digit day, month, hour and minute', () => {
    expect(formatDateTime(new Date(2026, 0, 5, 1, 2))).toBe('05.01.2026 01:02')
  })

  it('returns an empty string for an invalid date string', () => {
    expect(formatDateTime('not-a-date')).toBe('')
  })

  it('returns an empty string for an Invalid Date object', () => {
    expect(formatDateTime(new Date('nope'))).toBe('')
  })
})
