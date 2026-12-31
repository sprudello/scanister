/**
 * Format a date as DD.MM.YYYY using local date components.
 * Accepts a Date object or an ISO/date string (parsed with `new Date(value)`).
 * Returns '' for invalid dates so callers can render nothing instead of "NaN".
 */
export function formatDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const year = String(date.getFullYear())

  return `${day}.${month}.${year}`
}

/**
 * Format a date as DD.MM.YYYY HH:MM using local date components (24h, zero-padded).
 * Accepts a Date object or an ISO/date string (parsed with `new Date(value)`).
 * Returns '' for invalid dates so callers can render nothing instead of "NaN".
 */
export function formatDateTime(value: string | Date): string {
  const datePart = formatDate(value)
  if (datePart === '') return ''

  const date = value instanceof Date ? value : new Date(value)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  return `${datePart} ${hours}:${minutes}`
}
