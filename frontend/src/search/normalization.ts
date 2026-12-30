/**
 * Search text normalization (E5-S1).
 *
 * Mirrors the backend NameNormalizer semantics used by lib/normalizeName:
 * NFD decomposition, combining-mark stripping, lowercasing, punctuation ->
 * space, whitespace collapsing and trimming. EAN digits are preserved because
 * decimal digits (\p{Nd}) survive normalization unchanged.
 */

/** Maximum number of Unicode code points accepted from a raw search query. */
export const MAX_QUERY_LENGTH = 200

/**
 * Normalize free text for search comparison (case/diacritics/whitespace/punctuation
 * insensitive). Non-string input returns ''. Examples: 'Crème Brûlée' -> 'creme brulee',
 * '  Red-Bull!!  ' -> 'red bull', '4006381333931' unchanged.
 */
export function normalizeSearchText(value: string): string {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{Nd}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Clamp a raw query to at most {@link MAX_QUERY_LENGTH} Unicode code points (counted
 * via Array.from so surrogate pairs are never split) and normalize it. Non-string
 * input returns ''.
 */
export function normalizeSearchQuery(value: string): string {
  if (typeof value !== 'string') return ''
  const capped = Array.from(value).slice(0, MAX_QUERY_LENGTH).join('')
  return normalizeSearchText(capped)
}
