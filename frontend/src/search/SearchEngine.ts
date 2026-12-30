/**
 * Offline search engine (E5-S1). Pure TypeScript over in-memory edition data;
 * no DOM, fetch or IndexedDB. Filters are multi-select AND; sort is deterministic.
 */

import { normalizeSearchQuery, normalizeSearchText } from './normalization'
import { scoreField } from './scoring'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SearchPlace = { placeText?: string | null; placeCountry?: string | null }

export type SearchEdition = {
  id: string
  name: string
  brandName: string
  flavourName: string
  brandId?: string
  flavourId?: string
  eans?: string[]
  places?: SearchPlace[]
  ownerCount?: number
  activeMembers?: number
  discovererId?: string | null
  owned?: boolean
  createdAt?: string | null
  discoveredAt?: string | null
  titlePhotoId?: string | null
  points?: {
    rarity?: number
    ownerCount?: number
    activeMembers?: number
    discovererBonus?: number
    activeBonus?: boolean
  }
}

export type SearchFilters = {
  have?: boolean
  miss?: boolean
  nobody?: boolean
  rare?: boolean
  discoveredByMe?: boolean
}

export type SearchSort = 'relevance' | 'newest' | 'rarest' | 'name'

export type SearchOptions = {
  query: string
  filters?: SearchFilters
  sort?: SearchSort
  currentUserId?: string | null
  activeMembers?: number
}

export type SearchResult = {
  edition: SearchEdition
  score: number
  rarity: number
  owned: boolean
  discoveredByMe: boolean
}

// ---------------------------------------------------------------------------
// Rarity helpers (mirror backend RarityCalculator)
// ---------------------------------------------------------------------------

/**
 * Rarity 0-5 based on how many active members own an edition. Same formula as
 * the backend RarityCalculator: k=max(0,owners), M=max(0,activeMembers); returns 0
 * when either is zero; M===1 yields 5 only if k===1 (else clamp to 1); otherwise
 * clamped 1 + floor(4*(M-k)/(M-1)).
 */
export function localRarity(ownerCount: number, activeMembers: number): number {
  const k = Math.max(0, ownerCount)
  const M = Math.max(0, activeMembers)

  if (k === 0 || M === 0) return 0

  if (M === 1) {
    return k === 1 ? 5 : 1
  }

  const raw = 1 + Math.floor((4 * (M - k)) / (M - 1))
  return Math.max(1, Math.min(5, raw))
}

/**
 * Effective rarity for an edition. Owner count comes from points.ownerCount or
 * ownerCount; active members from points.activeMembers, activeMembers, or the
 * fallback argument.
 */
export function editionRarity(edition: SearchEdition, fallbackActiveMembers = 0): number {
  const ownerCount = edition.points?.ownerCount ?? edition.ownerCount ?? 0
  const activeMembers =
    edition.points?.activeMembers ?? edition.activeMembers ?? fallbackActiveMembers
  return localRarity(ownerCount, activeMembers)
}

// ---------------------------------------------------------------------------
// Search implementation
// ---------------------------------------------------------------------------

/** Strict deterministic code-unit string comparison; avoids locale-dependent ordering. */
function compareStrings(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/**
 * Compare two strings case-insensitively by Unicode code unit. Callers add the id tie-break.
 */
function compareByName(a: string, b: string): number {
  return compareStrings(a.toLowerCase(), b.toLowerCase())
}

/**
 * Search and rank editions against a query with optional filters and sort. Empty
 * or punctuation-only queries normalize to empty and return all editions sorted by
 * the requested sort (default 'newest'). Non-empty queries exclude editions whose
 * best field score is 0. Filters are multi-select AND; undefined/false filter keys
 * are ignored. Sort comparators are deterministic: ties fall back to name then id.
 */
export function searchEditions(editions: SearchEdition[], options: SearchOptions): SearchResult[] {
  const queryNorm = normalizeSearchQuery(options.query ?? '')
  const filters = options.filters ?? {}
  const currentUserId = options.currentUserId ?? null
  const fallbackActiveMembers = options.activeMembers ?? 0

  // Determine effective sort: explicit option, else relevance for non-empty query,
  // else newest.
  let sort: SearchSort
  if (options.sort !== undefined) {
    sort = options.sort
  } else if (queryNorm !== '') {
    sort = 'relevance'
  } else {
    sort = 'newest'
  }

  const results: SearchResult[] = []

  for (const edition of editions) {
    // Compute rarity and ownership flags.
    const ownerCount = edition.points?.ownerCount ?? edition.ownerCount ?? 0
    const rarity = editionRarity(edition, fallbackActiveMembers)
    const owned = edition.owned === true
    const discoveredByMe = Boolean(currentUserId && edition.discovererId === currentUserId)

    // Score against all searchable fields (brand, flavour, name, EANs, places).
    let score = 0
    if (queryNorm !== '') {
      const rawFields: string[] = [edition.brandName, edition.flavourName, edition.name]
      if (Array.isArray(edition.eans)) {
        for (const ean of edition.eans) {
          rawFields.push(ean)
        }
      }
      if (Array.isArray(edition.places)) {
        for (const place of edition.places) {
          if (place.placeText) rawFields.push(place.placeText)
          if (place.placeCountry) rawFields.push(place.placeCountry)
        }
      }

      // Normalize each field once and take the max score.
      for (const rawField of rawFields) {
        const valueNorm = normalizeSearchText(rawField)
        const fieldScore = scoreField(queryNorm, valueNorm)
        if (fieldScore > score) score = fieldScore
      }

      // Exclude editions with no match when query is non-empty.
      if (score === 0) continue
    }

    // Apply filters (multi-select AND; undefined/false ignored). Negative owner
    // counts are treated as 0 owners, matching localRarity's clamp.
    if (filters.have !== undefined && filters.have !== false && !owned) continue
    if (filters.miss !== undefined && filters.miss !== false && owned) continue
    if (filters.nobody !== undefined && filters.nobody !== false && ownerCount > 0) continue
    if (filters.rare !== undefined && filters.rare !== false && rarity < 4) continue
    if (
      filters.discoveredByMe !== undefined &&
      filters.discoveredByMe !== false &&
      !discoveredByMe
    ) {
      continue
    }

    results.push({
      edition,
      score,
      rarity,
      owned,
      discoveredByMe,
    })
  }

  // Sort deterministically by the chosen strategy.
  results.sort((a, b) => {
    switch (sort) {
      case 'relevance': {
        if (b.score !== a.score) return b.score - a.score
        const nameCompare = compareByName(a.edition.name, b.edition.name)
        if (nameCompare !== 0) return nameCompare
        return compareStrings(a.edition.id, b.edition.id)
      }

      case 'newest': {
        // Date value: discoveredAt || createdAt || ''; missing dates last.
        const dateA = a.edition.discoveredAt || a.edition.createdAt || ''
        const dateB = b.edition.discoveredAt || b.edition.createdAt || ''
        if (dateA !== dateB) {
          // Descending (newer first); empty strings sort last.
          if (dateA === '') return 1
          if (dateB === '') return -1
          return dateB < dateA ? -1 : 1
        }
        const nameCompare = compareByName(a.edition.name, b.edition.name)
        if (nameCompare !== 0) return nameCompare
        return compareStrings(a.edition.id, b.edition.id)
      }

      case 'rarest': {
        if (b.rarity !== a.rarity) return b.rarity - a.rarity
        const ownerCountA = a.edition.points?.ownerCount ?? a.edition.ownerCount ?? 0
        const ownerCountB = b.edition.points?.ownerCount ?? b.edition.ownerCount ?? 0
        if (ownerCountA !== ownerCountB) return ownerCountA - ownerCountB
        const nameCompare = compareByName(a.edition.name, b.edition.name)
        if (nameCompare !== 0) return nameCompare
        return compareStrings(a.edition.id, b.edition.id)
      }

      case 'name': {
        // Brand, then flavour, then edition name, all case-insensitive.
        const brandCompare = compareByName(a.edition.brandName, b.edition.brandName)
        if (brandCompare !== 0) return brandCompare
        const flavourCompare = compareByName(a.edition.flavourName, b.edition.flavourName)
        if (flavourCompare !== 0) return flavourCompare
        const nameCompare = compareByName(a.edition.name, b.edition.name)
        if (nameCompare !== 0) return nameCompare
        return compareStrings(a.edition.id, b.edition.id)
      }

      default:
        // Fallback for unknown sort value: id ascending.
        return compareStrings(a.edition.id, b.edition.id)
    }
  })

  return results
}

/**
 * Alias for {@link searchEditions}. Provided for API symmetry with other catalogue
 * operations that use the 'catalogue' terminology.
 */
export function searchCatalogue(editions: SearchEdition[], options: SearchOptions): SearchResult[] {
  return searchEditions(editions, options)
}
