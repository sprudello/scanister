import {
  editDistanceThreshold,
  levenshteinDistance,
  scoreField,
  scoreFields,
  trigramSimilarity,
} from './scoring'

describe('levenshteinDistance', () => {
  it('returns 0 for identical strings', () => {
    expect(levenshteinDistance('', '')).toBe(0)
    expect(levenshteinDistance('a', 'a')).toBe(0)
    expect(levenshteinDistance('red bull', 'red bull')).toBe(0)
  })

  it('returns length for empty vs non-empty', () => {
    expect(levenshteinDistance('', 'abc')).toBe(3)
    expect(levenshteinDistance('abc', '')).toBe(3)
  })

  it('handles insertions', () => {
    expect(levenshteinDistance('ab', 'abc')).toBe(1)
    expect(levenshteinDistance('red', 'redd')).toBe(1)
  })

  it('handles deletions', () => {
    expect(levenshteinDistance('abc', 'ab')).toBe(1)
    expect(levenshteinDistance('redd', 'red')).toBe(1)
  })

  it('handles substitutions', () => {
    expect(levenshteinDistance('cat', 'cot')).toBe(1)
    expect(levenshteinDistance('abc', 'axc')).toBe(1)
  })

  it('is symmetric', () => {
    expect(levenshteinDistance('kitten', 'sitting')).toBe(levenshteinDistance('sitting', 'kitten'))
    expect(levenshteinDistance('abc', 'xyz')).toBe(levenshteinDistance('xyz', 'abc'))
  })

  it('computes correct distance for multiple operations', () => {
    expect(levenshteinDistance('kitten', 'sitting')).toBe(3)
    expect(levenshteinDistance('abcdefg', 'abcxyfg')).toBe(2)
  })
})

describe('trigramSimilarity', () => {
  it('returns 1 for identical non-empty strings', () => {
    expect(trigramSimilarity('red bull', 'red bull')).toBe(1)
    expect(trigramSimilarity('a', 'a')).toBe(1)
    expect(trigramSimilarity('abc', 'abc')).toBe(1)
  })

  it('returns 0 when either string is empty', () => {
    expect(trigramSimilarity('', '')).toBe(0)
    expect(trigramSimilarity('', 'abc')).toBe(0)
    expect(trigramSimilarity('abc', '')).toBe(0)
  })

  it('handles short strings (<3 chars)', () => {
    // Short strings use the whole string as a single trigram.
    expect(trigramSimilarity('a', 'a')).toBe(1)
    expect(trigramSimilarity('ab', 'ab')).toBe(1)
    expect(trigramSimilarity('a', 'b')).toBe(0)
    expect(trigramSimilarity('ab', 'cd')).toBe(0)
  })

  it('returns high similarity for typos', () => {
    const sim = trigramSimilarity('red bull', 'red bul')
    expect(sim).toBeGreaterThan(0.3)
  })

  it('returns low or zero similarity for unrelated strings', () => {
    expect(trigramSimilarity('abcdefgh', 'zzzzzzzz')).toBe(0)
    expect(trigramSimilarity('cat', 'dog')).toBeLessThan(0.3)
  })

  it('is symmetric', () => {
    expect(trigramSimilarity('red bull', 'red bul')).toBe(trigramSimilarity('red bul', 'red bull'))
  })
})

describe('editDistanceThreshold', () => {
  it('returns 0 for length <=3', () => {
    expect(editDistanceThreshold(0)).toBe(0)
    expect(editDistanceThreshold(1)).toBe(0)
    expect(editDistanceThreshold(2)).toBe(0)
    expect(editDistanceThreshold(3)).toBe(0)
  })

  it('returns 1 for length 4..6', () => {
    expect(editDistanceThreshold(4)).toBe(1)
    expect(editDistanceThreshold(5)).toBe(1)
    expect(editDistanceThreshold(6)).toBe(1)
  })

  it('returns 2 for length >=7', () => {
    expect(editDistanceThreshold(7)).toBe(2)
    expect(editDistanceThreshold(10)).toBe(2)
    expect(editDistanceThreshold(20)).toBe(2)
  })
})

describe('scoreField', () => {
  describe('exact match band (1000)', () => {
    it('returns 1000 for exact match', () => {
      expect(scoreField('red bull', 'red bull')).toBe(1000)
      expect(scoreField('4006381333931', '4006381333931')).toBe(1000)
    })
  })

  describe('prefix match band (800..850)', () => {
    it('scores prefix matches in 800..850 range', () => {
      const score = scoreField('red', 'red bull')
      expect(score).toBeGreaterThanOrEqual(800)
      expect(score).toBeLessThan(850)
    })

    it('longer prefix scores higher within band', () => {
      const shortPrefix = scoreField('red', 'red bull')
      const longPrefix = scoreField('red bu', 'red bull')
      expect(longPrefix).toBeGreaterThan(shortPrefix)
    })
  })

  describe('token match band (600..699)', () => {
    it('scores token matches in 600..699 range', () => {
      // Query tokens must all match value tokens.
      const score = scoreField('bull red', 'red bull')
      expect(score).toBeGreaterThanOrEqual(600)
      expect(score).toBeLessThan(700)
    })

    it('matches token prefixes', () => {
      // Value does not start with the query, but 'orig' prefix-matches the
      // token 'original'.
      const score = scoreField('orig', 'classic original')
      expect(score).toBeGreaterThanOrEqual(600)
      expect(score).toBeLessThan(700)
    })

    it('requires distinct value tokens for repeated query tokens', () => {
      // Both 'red' tokens cannot match the same value token; falls to fuzzy.
      const score = scoreField('red red', 'red bull')
      expect(score).toBeLessThan(600)
    })
  })

  describe('fuzzy match band (300..450 for trigram, 250..350 for edit)', () => {
    it('scores typo matches via trigram similarity', () => {
      // 'rad bull' is not a prefix of 'red bull'; edit distance 1, high
      // trigram similarity.
      const score = scoreField('rad bull', 'red bull')
      expect(score).toBeGreaterThanOrEqual(300)
      expect(score).toBeLessThan(450)
    })

    it('accepts edit distance 1 for length 4..6', () => {
      // 'pepsi' vs 'pepsj': length 5, distance 1.
      const score = scoreField('pepsi', 'pepsj')
      expect(score).toBeGreaterThan(0)
    })

    it('accepts edit distance 1 for length >=7', () => {
      // 'original' vs 'origginal': length 8, distance 1.
      const score = scoreField('original', 'origginal')
      expect(score).toBeGreaterThan(0)
    })

    it('accepts edit distance 2 for length >=7', () => {
      // 'abcdefg' vs 'abcxyfg': length 7, distance 2.
      const score = scoreField('abcdefg', 'abcxyfg')
      expect(score).toBeGreaterThanOrEqual(250)
    })

    it('does not accept edit distance for query length 3', () => {
      // 'cat' vs 'cot': length 3, threshold is 0, so edit distance is ignored.
      // Trigram similarity: 'cat' vs 'cot' -> low or 0.
      const score = scoreField('cat', 'cot')
      expect(score).toBe(0)
    })

    it('scores unrelated long strings as 0', () => {
      const score = scoreField('zzzzzzzz', 'abcdefgh')
      expect(score).toBe(0)
    })

    it('matches token-level typo in multi-word field', () => {
      // 'pepso' fuzzy-matches token 'pepsi'; whole-field trigram low.
      const score = scoreField('pepso', 'pepsi max 330ml')
      expect(score).toBeGreaterThan(0)
      expect(score).toBeGreaterThanOrEqual(300)
      expect(score).toBeLessThan(600)
    })

    it('matches token-level typo when token prefix fails', () => {
      // 'origino' does not prefix-match 'original'; token fuzzy matches.
      const score = scoreField('origino', 'classic original')
      expect(score).toBeGreaterThan(0)
      expect(score).toBeLessThan(600)
    })

    it('scores trigram-only match with high similarity', () => {
      // Query not prefix, not token; trigram similarity 0.75 -> fuzzy band.
      const score = scoreField('abcdefgh', 'xxabcdefghyy')
      expect(score).toBeGreaterThanOrEqual(300)
      expect(score).toBeLessThan(450)
    })

    it('scores edit-only match with low trigram similarity', () => {
      // Single internal substitution: trigram 0, edit distance 1 accepted.
      const score = scoreField('abcd', 'abxd')
      expect(score).toBeGreaterThanOrEqual(250)
      expect(score).toBeLessThan(350)
    })
  })

  describe('band ordering', () => {
    it('ensures exact > prefix > token > fuzzy', () => {
      const exact = scoreField('red bull', 'red bull')
      const prefix = scoreField('red', 'red bull')
      const token = scoreField('bull red', 'red bull')
      // True typo (not a prefix of the value): lands in the fuzzy band.
      const fuzzy = scoreField('rad bull', 'red bull')

      expect(exact).toBe(1000)
      expect(prefix).toBeGreaterThan(token)
      expect(token).toBeGreaterThan(fuzzy)
      expect(fuzzy).toBeGreaterThan(0)
    })
  })

  describe('empty input', () => {
    it('returns 0 when query is empty', () => {
      expect(scoreField('', 'red bull')).toBe(0)
    })

    it('returns 0 when value is empty', () => {
      expect(scoreField('red bull', '')).toBe(0)
    })

    it('returns 0 when both are empty', () => {
      expect(scoreField('', '')).toBe(0)
    })
  })

  describe('case handling', () => {
    it('assumes inputs are already normalized (lowercase)', () => {
      // scoreField does not normalize; it expects normalized input.
      expect(scoreField('red bull', 'red bull')).toBe(1000)
    })
  })

  describe('threshold boundary tests', () => {
    it('accepts distance 1 for query length 4', () => {
      // 'abcd' vs 'abce': length 4, distance 1.
      const score = scoreField('abcd', 'abce')
      expect(score).toBeGreaterThan(0)
    })

    it('does not accept distance 1 for query length 3', () => {
      // 'abc' vs 'abd': length 3, threshold is 0.
      const score = scoreField('abc', 'abd')
      expect(score).toBe(0)
    })

    it('accepts edit distance 1 for length 5', () => {
      // 'abcde' vs 'abcdf': length 5, distance 1, threshold 1.
      const score = scoreField('abcde', 'abcdf')
      expect(score).toBeGreaterThan(0)
    })

    it('rejects edit distance 3 for length 6', () => {
      // 'abcdef' vs 'abcxyz': length 6, threshold 1, distance 3.
      const score = scoreField('abcdef', 'abcxyz')
      expect(score).toBe(0)
    })

    it('rejects edit distance 3 for length 7', () => {
      // 'abcdefg' vs 'abcxyzg': length 7, threshold 2, distance 3.
      const score = scoreField('abcdefg', 'abcxyzg')
      expect(score).toBe(0)
    })
  })

  describe('EAN codes', () => {
    it('scores exact EAN match as 1000', () => {
      expect(scoreField('4006381333931', '4006381333931')).toBe(1000)
    })

    it('scores typo in EAN via trigram similarity', () => {
      // '4006381333932' vs '4006381333931': length 13, distance 1.
      const score = scoreField('4006381333932', '4006381333931')
      expect(score).toBeGreaterThan(0)
    })
  })
})

describe('scoreFields', () => {
  it('returns max score across raw fields', () => {
    const score = scoreFields('creme', ['Coca-Cola', 'Crème Brûlée'])
    // 'Crème Brûlée' normalizes to 'creme brulee', which matches 'creme' as a prefix.
    expect(score).toBeGreaterThan(0)
  })

  it('returns 0 when no field matches', () => {
    const score = scoreFields('xyz', ['zzz'])
    expect(score).toBe(0)
  })

  it('returns 0 for empty fields array', () => {
    const score = scoreFields('red bull', [])
    expect(score).toBe(0)
  })

  it('normalizes raw field values before scoring', () => {
    // 'Crème Brûlée' -> 'creme brulee', which has prefix match with 'creme'.
    const score = scoreFields('creme', ['Crème Brûlée'])
    expect(score).toBeGreaterThanOrEqual(800)
  })

  it('returns exact match when a field matches exactly after normalization', () => {
    const score = scoreFields('red bull', ['Red Bull', 'Coca-Cola'])
    expect(score).toBe(1000)
  })
})
