/**
 * Search scoring (E5-S1). Pure functions over already-normalized strings; no DOM,
 * network or storage access. Score bands guarantee strict ordering:
 * exact > prefix > token > fuzzy (trigram/edit distance).
 */

import { normalizeSearchText } from './normalization'

/**
 * Classic Levenshtein edit distance (insert/delete/substitute cost 1) using a
 * two-row DP. Handles empty strings; O(lenA*lenB) time, O(min) space.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === '') return b.length
  if (b === '') return a.length

  const m = a.length
  const n = b.length

  let prevRow: number[] = new Array(n + 1)
  let currRow: number[] = new Array(n + 1)

  for (let j = 0; j <= n; j++) {
    prevRow[j] = j
  }

  for (let i = 1; i <= m; i++) {
    currRow[0] = i

    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        currRow[j] = prevRow[j - 1]
      } else {
        currRow[j] = 1 + Math.min(prevRow[j], currRow[j - 1], prevRow[j - 1])
      }
    }

    ;[prevRow, currRow] = [currRow, prevRow]
  }

  return prevRow[n]
}

/** Character trigrams of a string; strings shorter than 3 yield the whole string. */
function getTrigrams(s: string): Map<string, number> {
  const counts = new Map<string, number>()
  if (s.length < 3) {
    counts.set(s, 1)
    return counts
  }
  for (let i = 0; i <= s.length - 3; i++) {
    const tri = s.slice(i, i + 3)
    counts.set(tri, (counts.get(tri) ?? 0) + 1)
  }
  return counts
}

/**
 * Dice coefficient over character-trigram multisets: 2*|intersection|/(|A|+|B|).
 * Returns 0 when either string is empty, 1 for identical non-empty strings.
 * Range 0..1.
 */
export function trigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1

  const triA = getTrigrams(a)
  const triB = getTrigrams(b)

  let intersectionSize = 0
  for (const [tri, countA] of triA) {
    const countB = triB.get(tri)
    if (countB !== undefined) {
      intersectionSize += Math.min(countA, countB)
    }
  }

  let totalA = 0
  for (const count of triA.values()) totalA += count
  let totalB = 0
  for (const count of triB.values()) totalB += count

  return (2 * intersectionSize) / (totalA + totalB)
}

/**
 * Maximum edit distance allowed to count as a fuzzy match, by query length:
 * <=3 -> 0; 4..6 -> 1; >=7 -> 2.
 */
export function editDistanceThreshold(length: number): number {
  if (length <= 3) return 0
  if (length <= 6) return 1
  return 2
}

/**
 * Fuzzy score of a normalized query against a normalized value: trigram
 * similarity >=0.3 yields 300..450; edit distance within threshold (queries of
 * length >=4) yields 250..350. Returns the max candidate, or 0 when neither
 * matches. Always <600 so fuzzy stays below the token band.
 */
function fuzzyScore(query: string, value: string): number {
  let best = 0

  const similarity = trigramSimilarity(query, value)
  if (similarity >= 0.3) {
    best = Math.max(best, 300 + 150 * similarity)
  }

  if (query.length >= 4) {
    const threshold = editDistanceThreshold(query.length)
    // A length difference greater than the threshold already rules out a match.
    if (Math.abs(query.length - value.length) <= threshold) {
      const distance = levenshteinDistance(query, value)
      if (distance <= threshold) {
        const maxLen = Math.max(query.length, value.length)
        best = Math.max(best, 250 + 100 * (1 - distance / maxLen))
      }
    }
  }

  return best
}

/**
 * Score a normalized query against one normalized field value. Returns 0 when
 * either side is empty. Bands (strictly ordered): exact 1000; prefix 800..850;
 * token 600..<700; fuzzy 250..450 (formula-based, whole field or per distinct
 * token pair) or 0.
 */
export function scoreField(queryNorm: string, valueNorm: string): number {
  if (!queryNorm || !valueNorm) return 0

  // Exact match.
  if (valueNorm === queryNorm) return 1000

  // Prefix match: longer queries relative to the value score higher within the band.
  if (valueNorm.startsWith(queryNorm)) {
    return 800 + 50 * (queryNorm.length / valueNorm.length)
  }

  const queryTokens = queryNorm.split(' ')
  const valueTokens = valueNorm.split(' ')

  // Token match: every query token must match a distinct value token exactly or
  // as a prefix.
  if (queryTokens.length >= 1 && valueTokens.length >= 1) {
    const usedTokens = new Array(valueTokens.length).fill(false)
    let matchedQueryLength = 0
    let allMatched = true

    for (const qToken of queryTokens) {
      let tokenMatched = false
      for (let idx = 0; idx < valueTokens.length; idx++) {
        if (usedTokens[idx]) continue
        const vToken = valueTokens[idx]
        if (vToken === qToken || vToken.startsWith(qToken)) {
          usedTokens[idx] = true
          tokenMatched = true
          matchedQueryLength += qToken.length
          break
        }
      }
      if (!tokenMatched) {
        allMatched = false
        break
      }
    }

    if (allMatched) {
      let totalValueLength = 0
      for (const vToken of valueTokens) totalValueLength += vToken.length
      const raw = 600 + 50 * (matchedQueryLength / Math.max(1, totalValueLength))
      // Clamp so token scores stay strictly below the prefix band (<700).
      return Math.min(raw, 699.999)
    }
  }

  // Fuzzy: whole-field similarity/edit distance, then per-token fallback so a
  // typo in one token of a long multi-word field still matches.
  let bestFuzzy = fuzzyScore(queryNorm, valueNorm)

  if (queryTokens.length >= 1 && valueTokens.length >= 1) {
    const usedFuzzy = new Array(valueTokens.length).fill(false)
    let tokenFuzzySum = 0
    let allTokensMatched = true
    for (const qToken of queryTokens) {
      let best = 0
      let bestIdx = -1
      for (let i = 0; i < valueTokens.length; i++) {
        if (usedFuzzy[i]) continue
        const s = fuzzyScore(qToken, valueTokens[i])
        if (s > best) {
          best = s
          bestIdx = i
        }
      }
      if (best <= 0) {
        allTokensMatched = false
        break
      }
      usedFuzzy[bestIdx] = true
      tokenFuzzySum += best
    }
    if (allTokensMatched) {
      const tokenFuzzy = tokenFuzzySum / queryTokens.length
      bestFuzzy = Math.max(bestFuzzy, tokenFuzzy)
    }
  }

  return bestFuzzy
}

/**
 * Best score of a normalized query across raw fields. Each field is normalized
 * once; returns 0 when no field matches.
 */
export function scoreFields(queryNorm: string, rawFields: string[]): number {
  let best = 0
  for (const field of rawFields) {
    const valueNorm = normalizeSearchText(field)
    const score = scoreField(queryNorm, valueNorm)
    if (score > best) best = score
  }
  return best
}
