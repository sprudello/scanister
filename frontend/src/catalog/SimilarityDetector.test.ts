import {
  SIMILARITY_THRESHOLD,
  STRONG_TRIGRAM_THRESHOLD,
  MAX_SIMILARITY_NAME_LENGTH,
  tokenizeName,
  tokenOverlapScore,
  trigramSimilarity,
  levenshteinDistance,
  levenshteinSimilarity,
  nameSimilarity,
  findSimilarNames,
  detectSimilarBrands,
  detectSimilarFlavours,
  detectSimilarEditions,
  hasExactLocalDuplicate,
} from './SimilarityDetector'
import 'fake-indexeddb/auto'
import { openCatalogueStore } from '../offline/CatalogueStore'
import type { CatalogueStore } from '../offline/CatalogueStore'

describe('SimilarityDetector', () => {
  describe('tokenizeName', () => {
    it('returns unique tokens split on spaces after normalization', () => {
      expect(tokenizeName('Red Bull')).toEqual(['red', 'bull'])
      expect(tokenizeName('Red-Bull Edition!')).toEqual(['red', 'bull', 'edition'])
      expect(tokenizeName('Crème Brûlée')).toEqual(['creme', 'brulee'])
    })

    it('returns empty array for empty or whitespace-only input', () => {
      expect(tokenizeName('')).toEqual([])
      expect(tokenizeName('   ')).toEqual([])
      expect(tokenizeName('!!!')).toEqual([])
    })

    it('removes duplicate tokens', () => {
      expect(tokenizeName('red bull red')).toEqual(['red', 'bull'])
    })
  })

  describe('tokenOverlapScore', () => {
    it('returns 1 for identical token sets', () => {
      expect(tokenOverlapScore('Red Bull', 'red bull')).toBe(1)
      expect(tokenOverlapScore('Summer Edition', 'edition summer')).toBe(1)
    })

    it('returns correct overlap ratio', () => {
      // "red bull" vs "red bull edition": intersection = {red, bull}, min size = 2
      expect(tokenOverlapScore('Red Bull', 'Red Bull Edition')).toBeCloseTo(1.0)
      // "red bull" vs "monster energy": no overlap
      expect(tokenOverlapScore('Red Bull', 'Monster Energy')).toBe(0)
    })

    it('returns 0 when either input is empty', () => {
      expect(tokenOverlapScore('', 'Red Bull')).toBe(0)
      expect(tokenOverlapScore('Red Bull', '')).toBe(0)
      expect(tokenOverlapScore('', '')).toBe(0)
    })
  })

  describe('trigramSimilarity', () => {
    it('returns 1 for exact equal non-empty strings', () => {
      expect(trigramSimilarity('Red Bull', 'red bull')).toBe(1)
      expect(trigramSimilarity('Crème Brûlée', 'creme brulee')).toBe(1)
    })

    it('returns high similarity for very similar strings', () => {
      // Single character deletion: ~0.9714 trigram similarity
      const sim = trigramSimilarity('Summer Edition 330ml', 'Summer Edition 330m')
      expect(sim).toBeGreaterThan(STRONG_TRIGRAM_THRESHOLD)
    })

    it('returns low similarity for completely different strings', () => {
      const sim = trigramSimilarity('Coca Cola', 'Pepsi Max')
      expect(sim).toBeLessThan(SIMILARITY_THRESHOLD)
    })

    it('handles short strings (less than 3 chars)', () => {
      expect(trigramSimilarity('ab', 'ab')).toBe(1)
      expect(trigramSimilarity('a', 'b')).toBe(0)
    })

    it('returns 0 when either input is empty', () => {
      expect(trigramSimilarity('', 'Red Bull')).toBe(0)
      expect(trigramSimilarity('Red Bull', '')).toBe(0)
      expect(trigramSimilarity('', '')).toBe(0)
    })
  })

  describe('levenshteinDistance', () => {
    it('returns 0 for identical strings', () => {
      expect(levenshteinDistance('Red Bull', 'red bull')).toBe(0)
    })

    it('computes correct edit distance', () => {
      expect(levenshteinDistance('kitten', 'sitting')).toBe(3)
      expect(levenshteinDistance('', 'abc')).toBe(3)
      expect(levenshteinDistance('abc', '')).toBe(3)
    })

    it('is case and diacritics insensitive', () => {
      expect(levenshteinDistance('Crème Brûlée', 'creme brulee')).toBe(0)
    })
  })

  describe('levenshteinSimilarity', () => {
    it('returns 1 for identical strings', () => {
      expect(levenshteinSimilarity('Red Bull', 'red bull')).toBe(1)
    })

    it('returns 1 when both are empty', () => {
      expect(levenshteinSimilarity('', '')).toBe(1)
    })

    it('returns correct similarity ratio', () => {
      const sim = levenshteinSimilarity('kitten', 'sitting')
      expect(sim).toBeCloseTo(1 - 3 / 7)
    })

    it('is bounded between 0 and 1', () => {
      const sim = levenshteinSimilarity('abc', 'xyz')
      expect(sim).toBeGreaterThanOrEqual(0)
      expect(sim).toBeLessThanOrEqual(1)
    })
  })

  describe('nameSimilarity', () => {
    it('detects exact match with normalization (case/diacritics/punctuation)', () => {
      const sim = nameSimilarity('Crème  Brûlée!', 'creme brulee')
      expect(sim.exact).toBe(true)
      expect(sim.score).toBe(1)
      expect(sim.strong).toBe(true)
    })

    it('returns all zeros when either input is empty', () => {
      const sim = nameSimilarity('', 'Red Bull')
      expect(sim.exact).toBe(false)
      expect(sim.score).toBe(0)
      expect(sim.tokenOverlap).toBe(0)
      expect(sim.trigram).toBe(0)
      expect(sim.strong).toBe(false)
    })

    it('computes weighted score correctly', () => {
      const sim = nameSimilarity('Summer Edition 330ml', 'Summer Edition 330 ml')
      // Not exact, but very similar (trigram ~0.8649, so not strong)
      expect(sim.exact).toBe(false)
      expect(sim.score).toBeGreaterThanOrEqual(SIMILARITY_THRESHOLD)
      // Verify the weighted formula: 0.4*tokenOverlap + 0.35*trigram + 0.25*levenshtein
      const expectedScore = 0.4 * sim.tokenOverlap + 0.35 * sim.trigram + 0.25 * sim.levenshtein
      expect(sim.score).toBeCloseTo(expectedScore)
      // Strong should be false since trigram <= 0.9
      expect(sim.strong).toBe(sim.trigram > STRONG_TRIGRAM_THRESHOLD)
    })

    it('returns low score for completely different names', () => {
      const sim = nameSimilarity('Coca Cola', 'Pepsi Max')
      expect(sim.exact).toBe(false)
      expect(sim.score).toBeLessThan(SIMILARITY_THRESHOLD)
      expect(sim.strong).toBe(false)
    })

    it('handles "Call of Duty Edition" vs "Call of Duty Black Ops 4 Edition"', () => {
      const sim = nameSimilarity('Call of Duty Edition', 'Call of Duty Black Ops 4 Edition')
      expect(sim.exact).toBe(false)
      expect(sim.score).toBeGreaterThanOrEqual(SIMILARITY_THRESHOLD)
      // Trigram should be <= 0.9 (not strong) because the strings differ significantly
      expect(sim.trigram).toBeLessThanOrEqual(STRONG_TRIGRAM_THRESHOLD)
      expect(sim.strong).toBe(false)
    })

    it('detects single-character typo as strong match', () => {
      // Single character deletion: trigram ~0.9714 > 0.9
      const sim = nameSimilarity('Summer Edition 330ml', 'Summer Edition 330m')
      expect(sim.exact).toBe(false)
      expect(sim.trigram).toBeGreaterThan(STRONG_TRIGRAM_THRESHOLD)
      expect(sim.strong).toBe(true)
    })
  })

  describe('findSimilarNames', () => {
    it('returns empty array for empty input', () => {
      const items = [{ name: 'Red Bull' }, { name: 'Monster' }]
      const matches = findSimilarNames('', items, (item) => item.name)
      expect(matches).toEqual([])
    })

    it('skips items whose name normalizes empty', () => {
      const items = [{ name: '' }, { name: '!!!' }, { name: 'Red Bull' }]
      const matches = findSimilarNames('Red Bull', items, (item) => item.name)
      expect(matches).toHaveLength(1)
      expect(matches[0].item.name).toBe('Red Bull')
    })

    it('includes exact matches and high-scoring matches', () => {
      const items = [
        { name: 'Red Bull' },
        { name: 'red bull' }, // exact after normalization
        { name: 'Monster Energy' }, // different
      ]
      const matches = findSimilarNames('Red Bull', items, (item) => item.name)
      expect(matches.length).toBeGreaterThanOrEqual(2)
      expect(matches[0].similarity.exact).toBe(true)
    })

    it('sorts by exact first, then score desc, then name asc', () => {
      const items = [
        { name: 'Red Bull' },
        { name: 'red bull' }, // exact
        { name: 'Summer Edition 330ml' },
        { name: 'Summer Edition 330 ml' }, // very similar to input
      ]
      const matches = findSimilarNames('Summer Edition 330ml', items, (item) => item.name)

      // Exact match should be first
      expect(matches[0].similarity.exact).toBe(true)

      // Remaining should be sorted by score desc
      for (let i = 1; i < matches.length - 1; i++) {
        expect(matches[i].similarity.score).toBeGreaterThanOrEqual(matches[i + 1].similarity.score)
      }
    })

    it('applies limit correctly', () => {
      const items = Array.from({ length: 20 }, (_, i) => ({ name: `Red Bull ${i}` }))
      const matches = findSimilarNames('Red Bull', items, (item) => item.name, { limit: 5 })
      expect(matches).toHaveLength(5)
    })

    it('applies custom threshold', () => {
      const items = [
        { name: 'Red Bull' },
        { name: 'Red Ball' }, // one char different
        { name: 'Monster Energy' }, // completely different
      ]
      const matchesHighThreshold = findSimilarNames('Red Bull', items, (item) => item.name, {
        threshold: 0.9,
      })
      const matchesLowThreshold = findSimilarNames('Red Bull', items, (item) => item.name, {
        threshold: 0.3,
      })

      expect(matchesHighThreshold.length).toBeLessThanOrEqual(matchesLowThreshold.length)
    })

    it('breaks ties by normalizedB ascending when scores are equal', () => {
      // Items with identical scores: same length, one character difference each
      const items = [{ name: 'Red Bell' }, { name: 'Red Ball' }]
      // Both have same token overlap (1.0), trigram, and levenshtein similarity to 'Red'
      const matches = findSimilarNames('Red', items, (item) => item.name, { threshold: 0 })

      // Should have equal scores and be sorted by normalizedB ascending
      expect(matches.length).toBe(2)
      if (matches.length === 2) {
        // Scores should be equal
        expect(matches[0].similarity.score).toBe(matches[1].similarity.score)
        // Names should be in ascending order: 'red ball' before 'red bell'
        expect(matches[0].item.name).toBe('Red Ball')
        expect(matches[1].item.name).toBe('Red Bell')
      }
    })
  })

  describe('detectSimilarBrands', () => {
    const fakeStore = {
      listBrands: async () => [
        { id: 'b1', name: 'Red Bull' },
        { id: 'b2', name: 'Monster Energy' },
        { id: 'b3', name: 'red bull' }, // exact after normalization
      ],
    } as unknown as CatalogueStore

    it('returns empty array for empty input without calling store', async () => {
      const fakeStore = {
        listBrands: vi.fn(),
      } as unknown as CatalogueStore

      const result = await detectSimilarBrands('', { store: fakeStore })
      expect(result).toEqual([])
      expect(fakeStore.listBrands).not.toHaveBeenCalled()
    })

    it('detects similar brands and maps to DetectedBrand', async () => {
      const result = await detectSimilarBrands('Red Bull', { store: fakeStore })
      expect(result.length).toBeGreaterThanOrEqual(1)
      expect(result[0]).toHaveProperty('id')
      expect(result[0]).toHaveProperty('name')
      expect(result[0]).toHaveProperty('similarity')
    })

    it('excludes brand by excludeId', async () => {
      const result = await detectSimilarBrands('Red Bull', {
        store: fakeStore,
        excludeId: 'b1',
      })
      expect(result.find((r) => r.id === 'b1')).toBeUndefined()
    })

    it('applies threshold and limit', async () => {
      const result = await detectSimilarBrands('Red Bull', {
        store: fakeStore,
        threshold: 0.9,
        limit: 2,
      })
      expect(result.length).toBeLessThanOrEqual(2)
    })

    it('excludeId removes top match and still returns requested limit of remaining matches', async () => {
      const storeWithMore = {
        listBrands: async () => [
          { id: 'b1', name: 'Red Bull' }, // exact, would be first
          { id: 'b2', name: 'red bull' }, // exact after normalization
          { id: 'b3', name: 'Red Ball' }, // very similar
          { id: 'b4', name: 'Monster Energy' }, // different
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarBrands('Red Bull', {
        store: storeWithMore,
        excludeId: 'b1',
        limit: 2,
      })

      // b1 should be excluded
      expect(result.find((r) => r.id === 'b1')).toBeUndefined()
      // Should still return exactly the requested limit of remaining matches
      expect(result.length).toBe(2)
    })
  })

  describe('detectSimilarFlavours', () => {
    const fakeStore = {
      listFlavours: async () => [
        { id: 'f1', brandId: 'b1', name: 'Original' },
        { id: 'f2', brandId: 'b1', name: 'Summer Edition' },
        { id: 'f3', brandId: 'b2', name: 'Original' },
      ],
    } as unknown as CatalogueStore

    it('returns empty array for empty input without calling store', async () => {
      const fakeStore = {
        listFlavours: vi.fn(),
      } as unknown as CatalogueStore

      const result = await detectSimilarFlavours('', { store: fakeStore })
      expect(result).toEqual([])
      expect(fakeStore.listFlavours).not.toHaveBeenCalled()
    })

    it('detects similar flavours and maps to DetectedFlavour', async () => {
      const result = await detectSimilarFlavours('Original', { store: fakeStore })
      expect(result.length).toBeGreaterThanOrEqual(1)
      expect(result[0]).toHaveProperty('id')
      expect(result[0]).toHaveProperty('brandId')
      expect(result[0]).toHaveProperty('name')
      expect(result[0]).toHaveProperty('similarity')
    })

    it('filters by brandId when provided', async () => {
      const result = await detectSimilarFlavours('Original', {
        store: fakeStore,
        brandId: 'b1',
      })
      expect(result.every((r) => r.brandId === 'b1')).toBe(true)
    })

    it('returns empty when brandId filter matches nothing', async () => {
      const result = await detectSimilarFlavours('Original', {
        store: fakeStore,
        brandId: 'nonexistent',
      })
      expect(result).toEqual([])
    })

    it('excludes flavour by excludeId', async () => {
      const result = await detectSimilarFlavours('Original', {
        store: fakeStore,
        excludeId: 'f1',
      })
      expect(result.find((r) => r.id === 'f1')).toBeUndefined()
    })

    it('excludeId removes top match and still returns requested limit of remaining matches', async () => {
      const storeWithMore = {
        listFlavours: async () => [
          { id: 'f1', brandId: 'b1', name: 'Original' }, // exact, would be first
          { id: 'f2', brandId: 'b1', name: 'original' }, // exact after normalization
          { id: 'f3', brandId: 'b2', name: 'Origional' }, // very similar (typo)
          { id: 'f4', brandId: 'b2', name: 'Originall' }, // very similar (typo variant)
          { id: 'f5', brandId: 'b3', name: 'Summer Edition' }, // different
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarFlavours('Original', {
        store: storeWithMore,
        excludeId: 'f1',
        limit: 2,
      })

      // f1 should be excluded
      expect(result.find((r) => r.id === 'f1')).toBeUndefined()
      // Should still return exactly the requested limit of remaining matches
      expect(result.length).toBe(2)
    })
  })

  describe('detectSimilarEditions', () => {
    const fakeStore = {
      listEditions: async () => [
        {
          id: 'e1',
          name: 'Summer Edition 330ml',
          flavourId: 'f1',
          brandName: 'Red Bull',
          flavourName: 'Original',
          titlePhotoId: 'photo-1',
        },
        {
          id: 'e2',
          name: 'Summer Edition 330 ml', // very similar
          flavourId: 'f1',
          brandName: 'Red Bull',
          flavourName: 'Original',
          titlePhotoId: null,
        },
        {
          id: 'e3',
          name: 'Winter Edition',
          flavourId: 'f2',
          brandName: 'Monster',
          flavourName: 'Energy',
          titlePhotoId: 'photo-3',
        },
      ],
    } as unknown as CatalogueStore

    it('returns empty array for empty input without calling store', async () => {
      const fakeStore = {
        listEditions: vi.fn(),
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('', { store: fakeStore })
      expect(result).toEqual([])
      expect(fakeStore.listEditions).not.toHaveBeenCalled()
    })

    it('detects similar editions and maps to DetectedEdition', async () => {
      const result = await detectSimilarEditions('Summer Edition 330ml', { store: fakeStore })
      expect(result.length).toBeGreaterThanOrEqual(1)
      expect(result[0]).toHaveProperty('id')
      expect(result[0]).toHaveProperty('name')
      expect(result[0]).toHaveProperty('flavourId')
      expect(result[0]).toHaveProperty('brandName')
      expect(result[0]).toHaveProperty('flavourName')
      expect(result[0]).toHaveProperty('titlePhotoId')
      expect(result[0]).toHaveProperty('similarity')
    })

    it('sorts by exact, score, photo present first, then name', async () => {
      const result = await detectSimilarEditions('Summer Edition 330ml', { store: fakeStore })

      // Exact match should be first (e1)
      expect(result[0].id).toBe('e1')
      expect(result[0].similarity.exact).toBe(true)

      // Next should be the very similar one (e2), even though it has no photo
      if (result.length > 1) {
        expect(result[1].id).toBe('e2')
      }
    })

    it('excludes edition by excludeId', async () => {
      const result = await detectSimilarEditions('Summer Edition 330ml', {
        store: fakeStore,
        excludeId: 'e1',
      })
      expect(result.find((r) => r.id === 'e1')).toBeUndefined()
    })

    it('applies limit correctly', async () => {
      const result = await detectSimilarEditions('Summer Edition 330ml', {
        store: fakeStore,
        limit: 1,
      })
      expect(result.length).toBeLessThanOrEqual(1)
    })

    it('excludeId removes top match and still returns requested limit of remaining matches', async () => {
      const storeWithMore = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Summer Edition 330ml', // exact, would be first
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: 'photo-1',
          },
          {
            id: 'e2',
            name: 'Summer Edition 330 ml', // very similar (whitespace difference)
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null,
          },
          {
            id: 'e3',
            name: 'Summer Editon 330ml', // very similar (typo)
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: 'photo-3',
          },
          {
            id: 'e4',
            name: 'Winter Edition', // different
            flavourId: 'f2',
            brandName: 'Monster',
            flavourName: 'Energy',
            titlePhotoId: 'photo-4',
          },
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('Summer Edition 330ml', {
        store: storeWithMore,
        excludeId: 'e1',
        limit: 2,
      })

      // e1 should be excluded
      expect(result.find((r) => r.id === 'e1')).toBeUndefined()
      // Should still return exactly the requested limit of remaining matches
      expect(result.length).toBe(2)
    })

    it('photo-first ordering wins at limit boundary', async () => {
      const storeWithPhotoTie = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Summer Edition 330ml',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null, // no photo
          },
          {
            id: 'e2',
            name: 'Summer Edition 330ml',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: 'p1', // has photo, should win tie at limit boundary
          },
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('Summer Edition 330ml', {
        store: storeWithPhotoTie,
        limit: 1,
      })

      expect(result).toHaveLength(1)
      // Photo present should win even though both are exact matches with same score.
      expect(result[0].id).toBe('e2')
    })

    it('photo-first ordering before slice keeps photo match when >limit', async () => {
      const storeWithMany = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Summer Edition 330ml',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null, // no photo, but appears first in list
          },
          {
            id: 'e2',
            name: 'Summer Edition 330ml',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: 'p1', // has photo, should be first after sort
          },
          {
            id: 'e3',
            name: 'Summer Edition 330ml',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null, // no photo
          },
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('Summer Edition 330ml', {
        store: storeWithMany,
        limit: 2,
      })

      expect(result).toHaveLength(2)
      // Photo match should be first even though it appeared second in the list.
      expect(result[0].id).toBe('e2')
      expect(result[0].titlePhotoId).toBe('p1')
    })

    it('never warns across flavours: same name in another flavour yields no warning', async () => {
      const storeWithOtherFlavour = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Summer Edition',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null,
            editionType: 'SPECIAL',
          },
        ],
      } as unknown as CatalogueStore

      // Exact same name exists, but under a different flavour.
      const result = await detectSimilarEditions('Summer Edition', {
        store: storeWithOtherFlavour,
        flavourId: 'f2',
      })
      expect(result).toEqual([])
    })

    it('never warns across brands: Standard at two flavours yields no warning', async () => {
      const storeWithStandard = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Standard',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null,
            editionType: 'STANDARD',
          },
        ],
      } as unknown as CatalogueStore

      // Standard editions never produce a generic duplicate/similar warning,
      // even when the same name exists at another flavour.
      const result = await detectSimilarEditions('Standard', {
        store: storeWithStandard,
        flavourId: 'f2',
      })
      expect(result).toEqual([])

      // Also within the same flavour: Standard is still excluded.
      const sameFlavour = await detectSimilarEditions('Standard', {
        store: storeWithStandard,
        flavourId: 'f1',
      })
      expect(sameFlavour).toEqual([])
    })

    it('excludes Standard editions even without a flavourId filter', async () => {
      const storeWithStandard = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Standard',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null,
            editionType: 'STANDARD',
          },
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('Standard', { store: storeWithStandard })
      expect(result).toEqual([])
    })

    it('warns for a similar special name within the same flavour', async () => {
      const storeWithSpecial = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Summer Edition 330ml',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null,
            editionType: 'SPECIAL',
          },
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('Summer Edition 330m', {
        store: storeWithSpecial,
        flavourId: 'f1',
      })
      expect(result.length).toBeGreaterThanOrEqual(1)
      expect(result[0].id).toBe('e1')
    })

    it('still detects an exact duplicate special edition in the same flavour', async () => {
      const storeWithSpecial = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Summer Edition',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null,
            editionType: 'SPECIAL',
          },
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('Summer Edition', {
        store: storeWithSpecial,
        flavourId: 'f1',
      })
      expect(result.length).toBeGreaterThanOrEqual(1)
      expect(result[0].id).toBe('e1')
      expect(result[0].similarity.exact).toBe(true)
    })

    it('treats editions without an editionType as comparable (legacy data)', async () => {
      const storeLegacy = {
        listEditions: async () => [
          {
            id: 'e1',
            name: 'Summer Edition',
            flavourId: 'f1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            titlePhotoId: null,
            // No editionType field at all.
          },
        ],
      } as unknown as CatalogueStore

      const result = await detectSimilarEditions('Summer Edition', {
        store: storeLegacy,
        flavourId: 'f1',
      })
      expect(result.length).toBeGreaterThanOrEqual(1)
      expect(result[0].id).toBe('e1')
    })
  })

  describe('hasExactLocalDuplicate', () => {
    it('returns false for empty input without calling store', async () => {
      const fakeStore = {
        listBrands: vi.fn(),
        listFlavours: vi.fn(),
        listEditions: vi.fn(),
      } as unknown as CatalogueStore

      const result = await hasExactLocalDuplicate('', { kind: 'brand' }, { store: fakeStore })
      expect(result).toBe(false)
      expect(fakeStore.listBrands).not.toHaveBeenCalled()
    })

    it('returns false for whitespace-only input without calling store', async () => {
      const fakeStore = {
        listBrands: vi.fn(),
        listFlavours: vi.fn(),
        listEditions: vi.fn(),
      } as unknown as CatalogueStore

      const result = await hasExactLocalDuplicate('   ', { kind: 'brand' }, { store: fakeStore })
      expect(result).toBe(false)
      expect(fakeStore.listBrands).not.toHaveBeenCalled()
    })

    it('detects exact brand match after normalization (case/diacritics/punctuation)', async () => {
      const fakeStore = {
        listBrands: async () => [
          { id: 'b1', name: 'Red Bull' },
          { id: 'b2', name: 'Monster Energy' },
        ],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate('red bull', { kind: 'brand' }, { store: fakeStore }),
      ).toBe(true)
      expect(
        await hasExactLocalDuplicate('RED BULL', { kind: 'brand' }, { store: fakeStore }),
      ).toBe(true)
    })

    it('detects exact brand match with diacritics', async () => {
      const fakeStore = {
        listBrands: async () => [{ id: 'b1', name: 'Crème Brûlée' }],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate('creme brulee', { kind: 'brand' }, { store: fakeStore }),
      ).toBe(true)
    })

    it('detects exact brand match with punctuation', async () => {
      const fakeStore = {
        listBrands: async () => [{ id: 'b1', name: 'Red-Bull Edition!' }],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate('red bull edition', { kind: 'brand' }, { store: fakeStore }),
      ).toBe(true)
    })

    it('returns false for non-exact brand match', async () => {
      const fakeStore = {
        listBrands: async () => [{ id: 'b1', name: 'Red Bull' }],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate('Red Ball', { kind: 'brand' }, { store: fakeStore }),
      ).toBe(false)
    })

    it('detects exact flavour match scoped to brandId', async () => {
      const fakeStore = {
        listFlavours: async () => [
          { id: 'f1', brandId: 'b1', name: 'Original' },
          { id: 'f2', brandId: 'b2', name: 'Original' }, // same name, different brand
        ],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate(
          'original',
          { kind: 'flavour', brandId: 'b1' },
          { store: fakeStore },
        ),
      ).toBe(true)
      expect(
        await hasExactLocalDuplicate(
          'original',
          { kind: 'flavour', brandId: 'b3' },
          { store: fakeStore },
        ),
      ).toBe(false) // no flavour in b3
    })

    it('detects exact edition match scoped to flavourId', async () => {
      const fakeStore = {
        listEditions: async () => [
          { id: 'e1', flavourId: 'f1', name: 'Classic' },
          { id: 'e2', flavourId: 'f2', name: 'Classic' }, // same name, different flavour
        ],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate(
          'classic',
          { kind: 'edition', flavourId: 'f1' },
          { store: fakeStore },
        ),
      ).toBe(true)
      expect(
        await hasExactLocalDuplicate(
          'classic',
          { kind: 'edition', flavourId: 'f3' },
          { store: fakeStore },
        ),
      ).toBe(false) // no edition in f3
    })

    it('excludes Standard editions from exact edition matches (reserved-name rule)', async () => {
      const fakeStore = {
        listEditions: async () => [
          { id: 'e1', flavourId: 'f1', name: 'Standard', editionType: 'STANDARD' },
          { id: 'e2', flavourId: 'f2', name: 'Standard', editionType: 'STANDARD' },
        ],
      } as unknown as CatalogueStore

      // Reserving the name "Standard" is handled by the flow's reserved-name rule,
      // not an exact-duplicate warning.
      expect(
        await hasExactLocalDuplicate(
          'standard',
          { kind: 'edition', flavourId: 'f1' },
          { store: fakeStore },
        ),
      ).toBe(false)
    })

    it('still detects exact special edition matches within the same flavour', async () => {
      const fakeStore = {
        listEditions: async () => [
          { id: 'e1', flavourId: 'f1', name: 'Summer Edition', editionType: 'SPECIAL' },
        ],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate(
          'summer edition',
          { kind: 'edition', flavourId: 'f1' },
          { store: fakeStore },
        ),
      ).toBe(true)
    })

    it('includes pending-flagged local records', async () => {
      const fakeStore = {
        listBrands: async () => [
          { id: 'b1', name: 'Red Bull', pending: true }, // pending overlay
        ],
      } as unknown as CatalogueStore

      expect(
        await hasExactLocalDuplicate('red bull', { kind: 'brand' }, { store: fakeStore }),
      ).toBe(true)
    })

    it('propagates store errors', async () => {
      const fakeStore = {
        listBrands: async () => {
          throw new Error('store error')
        },
      } as unknown as CatalogueStore

      await expect(
        hasExactLocalDuplicate('red bull', { kind: 'brand' }, { store: fakeStore }),
      ).rejects.toThrow('store error')
    })
  })

  describe('input clamping', () => {
    it('clamps very long input to MAX_SIMILARITY_NAME_LENGTH', () => {
      const longInput = 'a'.repeat(500)
      // Exact match should still work after clamping.
      const sim = nameSimilarity(longInput, longInput)
      expect(sim.exact).toBe(true)
    })

    it('handles very long input in findSimilarNames without timeout', () => {
      const longInput = 'Red Bull ' + 'x'.repeat(500)
      const items = [{ name: 'Red Bull' }]
      // Should complete quickly (no timeout) even with 500+ char input.
      const matches = findSimilarNames(longInput, items, (item) => item.name)
      // Token overlap makes this a match by design; verify clamping worked.
      expect(matches.length).toBeGreaterThan(0)
      expect(matches[0].similarity.normalizedA.length).toBeLessThanOrEqual(120)
    })

    it('handles unrelated long input without throwing', () => {
      const longInput = 'zzz' + 'x'.repeat(500)
      const items = [{ name: 'Red Bull' }]
      // Should complete quickly and return no matches for unrelated input.
      expect(() => findSimilarNames(longInput, items, (item) => item.name)).not.toThrow()
    })

    it('exports MAX_SIMILARITY_NAME_LENGTH constant', () => {
      expect(MAX_SIMILARITY_NAME_LENGTH).toBe(120)
    })

    it('clamps by Unicode code points, not UTF-16 units (astral characters)', () => {
      // 𝐀 (U+1D400 MATHEMATICAL BOLD CAPITAL A) is a single code point but two
      // UTF-16 units. Build 120 of them: 240 UTF-16 units, 120 code points.
      const astralInput = '𝐀'.repeat(120)
      expect(astralInput.length).toBe(240) // UTF-16 length is double the code point count
      expect(Array.from(astralInput).length).toBe(120)

      const sim = nameSimilarity(astralInput, astralInput)
      // Exact match must still work after clamping.
      expect(sim.exact).toBe(true)
      // normalizeName keeps Unicode letters (\p{L}), so the bold A survives.
      // The normalized result must not contain isolated surrogates (no split pair)
      // and must stay within the 120-code-point clamp.
      expect(Array.from(sim.normalizedA).length).toBeLessThanOrEqual(120)
      expect(Array.from(sim.normalizedB).length).toBeLessThanOrEqual(120)
      // No unpaired surrogates: every code point must be outside the surrogate range.
      for (const normalized of [sim.normalizedA, sim.normalizedB]) {
        const codePoints = Array.from(normalized)
        for (const cp of codePoints) {
          const value = cp.codePointAt(0) ?? 0
          expect(value < 0xd800 || value > 0xdfff).toBe(true)
        }
      }
    })

    it('clamps astral characters at the code point boundary without splitting pairs', () => {
      // 130 astral bold A's followed by ASCII 'b'. Clamping to 120 code points
      // must keep all 120 𝐀 and drop the trailing b's (they are beyond the clamp).
      const input = '𝐀'.repeat(130) + 'bbb'
      const sim = nameSimilarity(input, 'zzz')
      // The normalized A contains only the clamped 120 code points.
      expect(Array.from(sim.normalizedA).length).toBeLessThanOrEqual(120)
      // No isolated surrogate anywhere in the result (no split pair).
      const hasIsolatedLowSurrogate = /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(sim.normalizedA)
      expect(hasIsolatedLowSurrogate).toBe(false)
    })

    it('handles astral characters in findSimilarNames without splitting surrogate pairs', () => {
      // Items with astral bold A's should not cause issues during matching.
      const items = [{ name: '𝐀'.repeat(50) }, { name: 'Red Bull' }]
      const input = '𝐀'.repeat(60) + ' test'
      // Should complete without throwing and handle surrogate pairs correctly.
      expect(() => findSimilarNames(input, items, (item) => item.name)).not.toThrow()
    })
  })

  describe('real CatalogueStore integration', () => {
    let dbCounter = 0
    function uniqueDbName(): string {
      dbCounter += 1
      return `test-similarity-${Date.now()}-${dbCounter}`
    }

    async function deleteDatabase(name: string): Promise<void> {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name)
        request.onsuccess = () => resolve()
        request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'))
        request.onblocked = () => reject(new Error('deleteDatabase blocked'))
      })
    }

    it('detects similar items from a real offline store', async () => {
      const dbName = uniqueDbName()
      let store: Awaited<ReturnType<typeof openCatalogueStore>> | null = null

      try {
        store = await openCatalogueStore({ name: dbName })

        // Apply a minimal sync response with brand/flavour/edition.
        await store.applySyncResponse({
          cursor: 1,
          serverTime: '2026-12-30T12:00:00Z',
          fullReset: true,
          hasMore: false,
          currentUser: { id: 'u1', role: 'MEMBER' },
          users: [],
          brands: [
            {
              id: 'b1',
              name: 'Red Bull',
              normalizedName: 'red bull',
              source: 'OURS',
              createdBy: 'u1',
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
              deleted: false,
              deletedAt: null,
            },
          ],
          flavours: [
            {
              id: 'f1',
              brandId: 'b1',
              name: 'Original',
              normalizedName: 'original',
              source: 'OURS',
              createdBy: 'u1',
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
              deleted: false,
              deletedAt: null,
            },
          ],
          editions: [
            {
              id: 'e1',
              flavourId: 'f1',
              name: 'Classic Edition',
              normalizedName: 'classic edition',
              source: 'OURS',
              createdBy: 'u1',
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
              mergedIntoId: null,
              deleted: false,
              deletedAt: null,
              canonicalId: 'e1',
              eans: [],
              ownerCount: 0,
              discovererId: null,
              discovererName: null,
              titlePhotoId: null,
              places: [],
            },
          ],
          eans: [],
          myFinds: [],
          wishlist: [],
        })

        // Detect similar brands.
        const brands = await detectSimilarBrands('Red Bull', { store })
        expect(brands.length).toBeGreaterThanOrEqual(1)
        expect(brands[0].name).toBe('Red Bull')

        // Detect similar editions.
        const editions = await detectSimilarEditions('Classic Edition', { store })
        expect(editions.length).toBeGreaterThanOrEqual(1)
        expect(editions[0].name).toBe('Classic Edition')
      } finally {
        if (store) {
          store.close()
        }
        await deleteDatabase(dbName)
      }
    })
  })
})
