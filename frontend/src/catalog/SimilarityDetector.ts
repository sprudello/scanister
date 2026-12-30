/**
 * Client-side similar-name detection (E3-S1): finds catalogue entries whose
 * names are similar to user input, using normalized comparison and multiple
 * similarity metrics.
 */

import { normalizeName } from '../lib/normalizeName'
import { getCatalogueStore, type CatalogueStore } from '../offline/CatalogueStore'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const SIMILARITY_THRESHOLD = 0.5
export const STRONG_TRIGRAM_THRESHOLD = 0.9

/**
 * Maximum input length considered for similarity detection. Longer inputs are
 * clamped before normalization so prefilled/very long names cannot blow up the
 * trigram/Levenshtein work or leak unbounded text into comparisons.
 */
export const MAX_SIMILARITY_NAME_LENGTH = 120

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface NameSimilarity {
  normalizedA: string
  normalizedB: string
  exact: boolean
  score: number
  tokenOverlap: number
  trigram: number
  levenshtein: number
  strong: boolean
}

export interface SimilarMatch<T> {
  item: T
  similarity: NameSimilarity
}

export interface SimilarityOptions {
  threshold?: number
  limit?: number
  excludeId?: string
  store?: CatalogueStore
}

export interface DetectFlavourOptions extends SimilarityOptions {
  brandId?: string
}

export interface DetectEditionOptions extends SimilarityOptions {
  /**
   * When provided, only editions of this flavour are considered (E11-S3).
   * Editions never warn across flavours or brands.
   */
  flavourId?: string
}

export interface DetectedBrand {
  id: string
  name: string
  similarity: NameSimilarity
}

export interface DetectedFlavour {
  id: string
  brandId: string
  name: string
  similarity: NameSimilarity
}

export interface DetectedEdition {
  id: string
  name: string
  flavourId: string
  brandName: string
  flavourName: string
  titlePhotoId: string | null
  similarity: NameSimilarity
}

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

/**
 * Clamp the input to {@link MAX_SIMILARITY_NAME_LENGTH} Unicode code points and
 * normalize it once. All detection helpers use this so long prefilled names are
 * bounded before any normalization or similarity work. Clamping counts code
 * points (not UTF-16 units) to match the backend limit, so astral characters
 * (surrogate pairs) are never split in half.
 */
function normalizeForSimilarity(input: string): string {
  return normalizeName(Array.from(input).slice(0, MAX_SIMILARITY_NAME_LENGTH).join(''))
}

/** Tokenize an already-normalized name (no further normalization). */
function tokenizeNormalized(normalized: string): string[] {
  if (normalized === '') return []
  const tokens = normalized.split(' ')
  return [...new Set(tokens)]
}

/** Token overlap score between two already-normalized names. */
function tokenOverlapNormalized(normalizedA: string, normalizedB: string): number {
  const tokensA = tokenizeNormalized(normalizedA)
  const tokensB = tokenizeNormalized(normalizedB)

  if (tokensA.length === 0 || tokensB.length === 0) return 0

  const setA = new Set(tokensA)
  const setB = new Set(tokensB)

  let intersectionSize = 0
  for (const token of setA) {
    if (setB.has(token)) intersectionSize++
  }

  const minSize = Math.min(setA.size, setB.size)
  return intersectionSize / minSize
}

/** Character trigram Dice coefficient between two already-normalized names. */
function trigramNormalized(normalizedA: string, normalizedB: string): number {
  if (normalizedA === '' || normalizedB === '') return 0
  if (normalizedA === normalizedB) return 1

  function getTrigrams(s: string): Set<string> {
    if (s.length < 3) return new Set([s])
    const trigrams = new Set<string>()
    for (let i = 0; i <= s.length - 3; i++) {
      trigrams.add(s.slice(i, i + 3))
    }
    return trigrams
  }

  const triA = getTrigrams(normalizedA)
  const triB = getTrigrams(normalizedB)

  let intersectionSize = 0
  for (const tri of triA) {
    if (triB.has(tri)) intersectionSize++
  }

  return (2 * intersectionSize) / (triA.size + triB.size)
}

/** Standard two-row DP Levenshtein distance between two normalized strings. */
function levenshteinNormalized(normA: string, normB: string): number {
  if (normA === '') return normB.length
  if (normB === '') return normA.length

  const m = normA.length
  const n = normB.length

  // Two-row DP: current and previous rows.
  let prevRow: number[] = new Array(n + 1)
  let currRow: number[] = new Array(n + 1)

  for (let j = 0; j <= n; j++) {
    prevRow[j] = j
  }

  for (let i = 1; i <= m; i++) {
    currRow[0] = i

    for (let j = 1; j <= n; j++) {
      if (normA[i - 1] === normB[j - 1]) {
        currRow[j] = prevRow[j - 1]
      } else {
        currRow[j] = 1 + Math.min(prevRow[j], currRow[j - 1], prevRow[j - 1])
      }
    }

    ;[prevRow, currRow] = [currRow, prevRow]
  }

  return prevRow[n]
}

/** Levenshtein similarity between two already-normalized names. */
function levenshteinSimilarityNormalized(normA: string, normB: string): number {
  if (normA === '' && normB === '') return 1

  const distance = levenshteinNormalized(normA, normB)
  const maxLen = Math.max(normA.length, normB.length)

  if (maxLen === 0) return 1

  return 1 - distance / maxLen
}

/**
 * Tokenize a name by normalizing and splitting on spaces. Returns unique tokens
 * for overlap calculation (duplicates don't affect the score).
 */
export function tokenizeName(input: string): string[] {
  return tokenizeNormalized(normalizeForSimilarity(input))
}

/**
 * Token overlap score: intersection size / min(set sizes). Returns 0 if either
 * set is empty. Identical token sets => 1.
 */
export function tokenOverlapScore(a: string, b: string): number {
  return tokenOverlapNormalized(normalizeForSimilarity(a), normalizeForSimilarity(b))
}

/**
 * Character trigram Dice coefficient: 2*|intersection|/(|A|+|B|). For strings
 * shorter than 3 characters (after normalization), use the string itself as the
 * only trigram. Returns 0 if either normalized string is empty. Exact equal
 * non-empty => 1.
 */
export function trigramSimilarity(a: string, b: string): number {
  return trigramNormalized(normalizeForSimilarity(a), normalizeForSimilarity(b))
}

/**
 * Standard two-row DP Levenshtein distance on normalized strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  return levenshteinNormalized(normalizeForSimilarity(a), normalizeForSimilarity(b))
}

/**
 * Levenshtein similarity: 1 - distance / max(lenA, lenB). Both empty => 1.
 * Otherwise bounded 0..1.
 */
export function levenshteinSimilarity(a: string, b: string): number {
  return levenshteinSimilarityNormalized(normalizeForSimilarity(a), normalizeForSimilarity(b))
}

/**
 * Compute full similarity metrics between two names that are already normalized
 * and clamped. Assumes both inputs went through normalizeForSimilarity (or an
 * equivalent normalization); it does not re-normalize. Empty handling, exact
 * match short-circuit, and weighted score: 0.4*tokenOverlap + 0.35*trigram +
 * 0.25*levenshtein. Strong = trigram > 0.9.
 */
function nameSimilarityFromNormalized(normalizedA: string, normalizedB: string): NameSimilarity {
  const exact = normalizedA !== '' && normalizedA === normalizedB

  if (normalizedA === '' || normalizedB === '') {
    return {
      normalizedA,
      normalizedB,
      exact: false,
      score: 0,
      tokenOverlap: 0,
      trigram: 0,
      levenshtein: 0,
      strong: false,
    }
  }

  if (exact) {
    return {
      normalizedA,
      normalizedB,
      exact: true,
      score: 1,
      tokenOverlap: 1,
      trigram: 1,
      levenshtein: 1,
      strong: true,
    }
  }

  const tokenOverlap = tokenOverlapNormalized(normalizedA, normalizedB)
  const trigram = trigramNormalized(normalizedA, normalizedB)
  const levenshtein = levenshteinSimilarityNormalized(normalizedA, normalizedB)

  const score = 0.4 * tokenOverlap + 0.35 * trigram + 0.25 * levenshtein
  const strong = trigram > STRONG_TRIGRAM_THRESHOLD

  return {
    normalizedA,
    normalizedB,
    exact: false,
    score,
    tokenOverlap,
    trigram,
    levenshtein,
    strong,
  }
}

/**
 * Compute full similarity metrics between two names. Normalized comparison is
 * case/diacritics/whitespace/punctuation-insensitive. Score is weighted:
 * 0.4*tokenOverlap + 0.35*trigram + 0.25*levenshtein. Strong = trigram > 0.9.
 */
export function nameSimilarity(a: string, b: string): NameSimilarity {
  return nameSimilarityFromNormalized(normalizeForSimilarity(a), normalizeForSimilarity(b))
}

/**
 * Find similar names from a list of items. Empty normalized input returns [].
 * Skips items whose name normalizes empty. Includes matches where exact ||
 * score >= threshold (default SIMILARITY_THRESHOLD). Sort: exact first, then
 * score desc, then normalized/name asc (localeCompare). Apply limit (default 8).
 */
export function findSimilarNames<T>(
  input: string,
  items: readonly T[],
  getName: (item: T) => string,
  options?: { threshold?: number; limit?: number },
): SimilarMatch<T>[] {
  const normalizedInput = normalizeForSimilarity(input)
  if (normalizedInput === '') return []

  const threshold = options?.threshold ?? SIMILARITY_THRESHOLD
  const limit = options?.limit ?? 8

  const matches: SimilarMatch<T>[] = []

  for (const item of items) {
    const name = getName(item)
    const normalizedItemName = normalizeForSimilarity(name)

    if (normalizedItemName === '') continue

    const similarity = nameSimilarityFromNormalized(normalizedInput, normalizedItemName)

    if (similarity.exact || similarity.score >= threshold) {
      matches.push({ item, similarity })
    }
  }

  // Sort: exact first (exact desc), then score desc, then normalizedB asc.
  matches.sort((a, b) => {
    if (a.similarity.exact !== b.similarity.exact) {
      return a.similarity.exact ? -1 : 1
    }
    if (a.similarity.score !== b.similarity.score) {
      return b.similarity.score - a.similarity.score
    }
    return a.similarity.normalizedB.localeCompare(b.similarity.normalizedB)
  })

  return matches.slice(0, limit)
}

// ---------------------------------------------------------------------------
// Async detection functions
// ---------------------------------------------------------------------------

/**
 * Detect similar brands from the catalogue store. Returns [] if normalized input
 * is empty. Resolves store from options or getCatalogueStore(). Calls listBrands(),
 * filters excludeId before finding matches, maps to DetectedBrand, applies threshold/limit.
 */
export async function detectSimilarBrands(
  input: string,
  options?: SimilarityOptions,
): Promise<DetectedBrand[]> {
  const normalizedInput = normalizeForSimilarity(input)
  if (normalizedInput === '') return []

  const store = options?.store ?? (await getCatalogueStore())
  let brands = await store.listBrands()

  if (options?.excludeId !== undefined) {
    brands = brands.filter((b) => b.id !== options.excludeId)
  }

  const matches = findSimilarNames(input, brands, (b) => b.name, {
    threshold: options?.threshold,
    limit: options?.limit,
  })

  return matches.map((match) => ({
    id: match.item.id,
    name: match.item.name,
    similarity: match.similarity,
  }))
}

/**
 * Detect similar flavours from the catalogue store. Returns [] if normalized input
 * is empty. If brandId is provided (even empty string), filter to that brand; if
 * undefined, compare all. Filters excludeId before finding matches. Returns sorted
 * like findSimilarNames.
 */
export async function detectSimilarFlavours(
  input: string,
  options?: DetectFlavourOptions,
): Promise<DetectedFlavour[]> {
  const normalizedInput = normalizeForSimilarity(input)
  if (normalizedInput === '') return []

  const store = options?.store ?? (await getCatalogueStore())
  let flavours = await store.listFlavours()

  if (options?.brandId !== undefined) {
    flavours = flavours.filter((f) => f.brandId === options.brandId)
  }

  if (options?.excludeId !== undefined) {
    flavours = flavours.filter((f) => f.id !== options.excludeId)
  }

  const matches = findSimilarNames(input, flavours, (f) => f.name, {
    threshold: options?.threshold,
    limit: options?.limit,
  })

  return matches.map((match) => ({
    id: match.item.id,
    brandId: match.item.brandId,
    name: match.item.name,
    similarity: match.similarity,
  }))
}

/**
 * Detect similar editions from the catalogue store. Returns [] if normalized input
 * is empty. When `options.flavourId` is provided, only editions of that flavour are
 * compared (editions never warn across flavours or brands). Standard editions are
 * always excluded: they are the default edition of a flavour and never produce a
 * generic duplicate/similar warning (E11-S3). Filters excludeId before finding
 * matches, maps StoredEdition to DetectedEdition. Sort: exact desc, score desc,
 * photo present first (titlePhotoId ? 1 : 0) desc, then normalized name asc, then
 * raw name/id as fallback. Default limit 8.
 */
export async function detectSimilarEditions(
  input: string,
  options?: DetectEditionOptions,
): Promise<DetectedEdition[]> {
  const normalizedInput = normalizeForSimilarity(input)
  if (normalizedInput === '') return []

  const store = options?.store ?? (await getCatalogueStore())
  let editions = await store.listEditions()

  // Standard editions never produce a generic duplicate/similar warning.
  editions = editions.filter((e) => e.editionType !== 'STANDARD')

  if (options?.flavourId !== undefined) {
    editions = editions.filter((e) => e.flavourId === options.flavourId)
  }

  if (options?.excludeId !== undefined) {
    editions = editions.filter((e) => e.id !== options.excludeId)
  }

  const matches = findSimilarNames(input, editions, (e) => e.name, {
    threshold: options?.threshold,
    limit: Number.MAX_SAFE_INTEGER,
  })

  // Map to DetectedEdition.
  const detected: DetectedEdition[] = matches.map((match) => ({
    id: match.item.id,
    name: match.item.name,
    flavourId: match.item.flavourId,
    brandName: match.item.brandName,
    flavourName: match.item.flavourName,
    titlePhotoId: match.item.titlePhotoId,
    similarity: match.similarity,
  }))

  // Re-sort with photo-first ordering: exact desc, score desc, photo present first,
  // then normalized name asc, then raw name/id as fallback.
  detected.sort((a, b) => {
    if (a.similarity.exact !== b.similarity.exact) {
      return a.similarity.exact ? -1 : 1
    }
    if (a.similarity.score !== b.similarity.score) {
      return b.similarity.score - a.similarity.score
    }
    // Photo present first.
    const aHasPhoto = a.titlePhotoId ? 1 : 0
    const bHasPhoto = b.titlePhotoId ? 1 : 0
    if (aHasPhoto !== bHasPhoto) {
      return bHasPhoto - aHasPhoto
    }
    // Normalized name asc (already computed during matching).
    const normCompare = a.similarity.normalizedB.localeCompare(b.similarity.normalizedB)
    if (normCompare !== 0) return normCompare
    // Raw name asc, then id as fallback.
    const rawCompare = a.name.localeCompare(b.name)
    if (rawCompare !== 0) return rawCompare
    return a.id.localeCompare(b.id)
  })

  const limit = options?.limit ?? 8
  return detected.slice(0, limit)
}

// ---------------------------------------------------------------------------
// Exact duplicate detection
// ---------------------------------------------------------------------------

export type ExactDuplicateScope =
  { kind: 'brand' } | { kind: 'flavour'; brandId: string } | { kind: 'edition'; flavourId: string }

/**
 * Check whether a local catalogue entry with the same normalized name already
 * exists in the given scope (brand, flavour under a brand, or edition under a
 * flavour). Returns false for empty/whitespace-only input without resolving the
 * store. Includes local pending overlays; store errors propagate to the caller.
 */
export async function hasExactLocalDuplicate(
  input: string,
  scope: ExactDuplicateScope,
  options?: { store?: CatalogueStore },
): Promise<boolean> {
  const normalizedInput = normalizeForSimilarity(input)
  if (normalizedInput === '') return false

  const store = options?.store ?? (await getCatalogueStore())

  if (scope.kind === 'brand') {
    const brands = await store.listBrands()
    return brands.some((b) => normalizeForSimilarity(b.name) === normalizedInput)
  }

  if (scope.kind === 'flavour') {
    const flavours = await store.listFlavours()
    return flavours
      .filter((f) => f.brandId === scope.brandId)
      .some((f) => normalizeForSimilarity(f.name) === normalizedInput)
  }

  // scope.kind === 'edition'
  const editions = await store.listEditions()
  return (
    editions
      .filter((e) => e.flavourId === scope.flavourId)
      // Standard editions are excluded: reserving the name "Standard" is handled by
      // the create-edition flow's reserved-name rule, not an exact-duplicate warning.
      .filter((e) => e.editionType !== 'STANDARD')
      .some((e) => normalizeForSimilarity(e.name) === normalizedInput)
  )
}
