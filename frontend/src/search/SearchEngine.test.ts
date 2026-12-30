import { editionRarity, localRarity, searchCatalogue, searchEditions } from './SearchEngine'
import type { SearchEdition } from './SearchEngine'

// ---------------------------------------------------------------------------
// Helpers & fixtures
// ---------------------------------------------------------------------------

function edition(overrides: Partial<SearchEdition> & { id: string }): SearchEdition {
  return {
    name: 'Original 250ml',
    brandName: 'Red Bull',
    flavourName: 'Original',
    brandId: 'b1',
    flavourId: 'f1',
    eans: [],
    places: [],
    ownerCount: 0,
    activeMembers: 3,
    discovererId: null,
    owned: false,
    createdAt: '2026-01-01T00:00:00Z',
    discoveredAt: null,
    ...overrides,
  }
}

// Rarity values computed via localRarity so expectations stay consistent.
const RB_250 = edition({
  id: 'rb-250',
  name: 'Original 250ml',
  brandName: 'Red Bull',
  flavourName: 'Original',
  owned: true,
  discovererId: 'u1',
  ownerCount: 1,
  activeMembers: 3,
  eans: ['9002490100070'],
  places: [{ placeText: 'Zurich', placeCountry: 'CH' }],
  discoveredAt: '2026-02-01T00:00:00Z',
  points: {
    ownerCount: 1,
    activeMembers: 3,
    rarity: localRarity(1, 3),
    discovererBonus: 10,
    activeBonus: true,
  },
})

const RB_330 = edition({
  id: 'rb-330',
  name: 'Original 330ml',
  brandName: 'Red Bull',
  flavourName: 'Original',
  owned: false,
  ownerCount: 0,
})

const COKE = edition({
  id: 'coke-classic',
  name: 'Classic',
  brandName: 'Coca-Cola',
  flavourName: 'Classic',
  owned: true,
  discovererId: 'u2',
  ownerCount: 2,
  activeMembers: 3,
  eans: ['5449000000996'],
  places: [{ placeText: 'Berlin', placeCountry: 'DE' }],
})

const CLUB_MATE = edition({
  id: 'club-mate',
  name: 'Club-Mate',
  brandName: 'Club-Mate',
  flavourName: 'Mate',
  owned: false,
  discovererId: null,
  ownerCount: 1,
  activeMembers: 3,
})

const CREME = edition({
  id: 'creme-brulee',
  name: 'Crème Brûlée',
  brandName: 'Müllers',
  flavourName: 'Dessert',
  owned: false,
  ownerCount: 3,
  activeMembers: 3,
})

const CATALOGUE: SearchEdition[] = [RB_250, RB_330, COKE, CLUB_MATE, CREME]

// ---------------------------------------------------------------------------
// 1. Field coverage & typos
// ---------------------------------------------------------------------------

describe('searchEditions field coverage and typo tolerance', () => {
  it('finds both Red Bull editions on a brand typo without matching Coca-Cola', () => {
    const results = searchEditions(CATALOGUE, { query: 'red bul' })
    const ids = results.map((r) => r.edition.id).sort()
    expect(ids).toEqual(['rb-250', 'rb-330'])
  })

  it('finds Red Bull editions on a flavour typo', () => {
    const results = searchEditions(CATALOGUE, { query: 'origina' })
    const ids = results.map((r) => r.edition.id).sort()
    expect(ids).toEqual(['rb-250', 'rb-330'])
  })

  it('finds an edition on a name typo', () => {
    const results = searchEditions(CATALOGUE, { query: 'Original 251ml' })
    expect(results.map((r) => r.edition.id)).toContain('rb-250')
  })

  it('matches accents and case-insensitively (creme finds Crème Brûlée)', () => {
    const lower = searchEditions(CATALOGUE, { query: 'creme' })
    expect(lower.map((r) => r.edition.id)).toContain('creme-brulee')

    const upper = searchEditions(CATALOGUE, { query: 'CREME BRULEE' })
    expect(upper.map((r) => r.edition.id)).toContain('creme-brulee')
  })

  it('matches an EAN exactly', () => {
    const results = searchEditions(CATALOGUE, { query: '9002490100070' })
    expect(results).toHaveLength(1)
    expect(results[0].edition.id).toBe('rb-250')
  })

  it('matches an EAN with a single-character typo via fuzzy scoring', () => {
    const results = searchEditions(CATALOGUE, { query: '9002490100071' })
    expect(results).toHaveLength(1)
    expect(results[0].edition.id).toBe('rb-250')
  })

  it('matches place text and country codes', () => {
    const zurich = searchEditions(CATALOGUE, { query: 'zurich' })
    expect(zurich.map((r) => r.edition.id)).toContain('rb-250')

    const ch = searchEditions(CATALOGUE, { query: 'ch' })
    expect(ch.map((r) => r.edition.id)).toContain('rb-250')

    const de = searchEditions(CATALOGUE, { query: 'DE' })
    expect(de.map((r) => r.edition.id)).toContain('coke-classic')
  })

  it('returns nothing for a nonmatching query', () => {
    expect(searchEditions(CATALOGUE, { query: 'zzzzzzzz' })).toEqual([])
  })

  it('returns nothing for an empty catalogue', () => {
    expect(searchEditions([], { query: 'red bull' })).toEqual([])
  })

  it('returns all editions sorted newest-first on an empty query', () => {
    const results = searchEditions(CATALOGUE, { query: '' })
    expect(results).toHaveLength(CATALOGUE.length)
    // rb-250 discoveredAt 2026-02-01 first; the rest share createdAt 2026-01-01
    // and are ordered by name ascending (case-insensitive): Classic, Club-Mate,
    // Crème Brûlée, Original 330ml.
    expect(results.map((r) => r.edition.id)).toEqual([
      'rb-250',
      'coke-classic',
      'club-mate',
      'creme-brulee',
      'rb-330',
    ])
  })

  it('matches token-level typo within multi-word field', () => {
    const pepsi = edition({
      id: 'pepsi-max',
      brandName: 'Pepsi Max',
      flavourName: 'Zero',
      name: '330ml',
      owned: false,
      ownerCount: 1,
      activeMembers: 3,
    })
    // Query 'pepso' (typo for 'pepsi') should match via per-token fuzzy.
    const results = searchEditions([pepsi], { query: 'pepso' })
    expect(results).toHaveLength(1)
    expect(results[0].edition.id).toBe('pepsi-max')
    expect(results[0].score).toBeGreaterThan(0)
  })
})

// ---------------------------------------------------------------------------
// 2. Ranking hierarchy & stability
// ---------------------------------------------------------------------------

describe('searchEditions ranking hierarchy and tie-breaking', () => {
  it('orders results exact > prefix > token > fuzzy', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'fuzzy-e', brandName: 'Red Bul', name: 'Fuzzy', flavourName: 'X' }),
      edition({ id: 'token-e', brandName: 'Bull Red', name: 'Token', flavourName: 'X' }),
      edition({ id: 'prefix-e', brandName: 'Red Bull Extra', name: 'Prefix', flavourName: 'X' }),
      edition({ id: 'exact-e', brandName: 'Red Bull', name: 'Exact', flavourName: 'X' }),
    ]
    const results = searchEditions(editions, { query: 'red bull' })
    expect(results.map((r) => r.edition.id)).toEqual(['exact-e', 'prefix-e', 'token-e', 'fuzzy-e'])

    const scores = results.map((r) => r.score)
    expect(scores[0]).toBe(1000) // exact
    expect(scores[1]).toBeGreaterThanOrEqual(800) // prefix band 800..850
    expect(scores[1]).toBeLessThan(900)
    expect(scores[2]).toBeGreaterThanOrEqual(600) // token band 600..<700
    expect(scores[2]).toBeLessThan(700)
    expect(scores[3]).toBeGreaterThan(0) // fuzzy band >0 but <600
    expect(scores[3]).toBeLessThan(600)
  })

  it('breaks equal-score ties by name case-insensitively, then id', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'z-brand', brandName: 'SameBrand', name: 'Beta' }),
      edition({ id: 'a-brand', brandName: 'SameBrand', name: 'Alpha' }),
    ]
    const results = searchEditions(editions, { query: 'samebrand' })
    expect(results.map((r) => r.edition.id)).toEqual(['a-brand', 'z-brand'])

    const sameName: SearchEdition[] = [
      edition({ id: 'zzz', brandName: 'Brand', name: 'Same Name' }),
      edition({ id: 'aaa', brandName: 'Brand', name: 'same name' }),
    ]
    const tieResults = searchEditions(sameName, { query: 'same name' })
    expect(tieResults.map((r) => r.edition.id)).toEqual(['aaa', 'zzz'])
  })

  it('exposes score, rarity, owned, discoveredByMe and the edition reference', () => {
    const results = searchEditions(CATALOGUE, { query: 'red bull', currentUserId: 'u1' })
    for (const result of results) {
      expect(result.score).toBeGreaterThan(0)
      expect(result.rarity).toBe(
        localRarity(
          result.edition.points?.ownerCount ?? result.edition.ownerCount ?? 0,
          result.edition.points?.activeMembers ?? result.edition.activeMembers ?? 0,
        ),
      )
      expect(typeof result.owned).toBe('boolean')
      expect(typeof result.discoveredByMe).toBe('boolean')
      expect(result.edition).toBeDefined()
    }
    const rb250 = results.find((r) => r.edition.id === 'rb-250')
    expect(rb250?.owned).toBe(true)
    expect(rb250?.discoveredByMe).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 3. Rarity helpers
// ---------------------------------------------------------------------------

describe('localRarity', () => {
  it('computes rarity per the documented table', () => {
    expect(localRarity(0, 3)).toBe(0)
    expect(localRarity(1, 0)).toBe(0)
    expect(localRarity(1, 1)).toBe(5)
    expect(localRarity(2, 1)).toBe(1)
    // k=1, M=3: 1 + floor(4*2/2) = 5
    expect(localRarity(1, 3)).toBe(5)
    // k=2, M=3: 1 + floor(4*1/2) = 3
    expect(localRarity(2, 3)).toBe(3)
    // k=3, M=3: 1 + floor(0/2) = 1
    expect(localRarity(3, 3)).toBe(1)
    // k=5, M=15: 1 + floor(4*10/14) = 3
    expect(localRarity(5, 15)).toBe(3)
    // k=15, M=15: 1 + floor(0/14) = 1
    expect(localRarity(15, 15)).toBe(1)
  })

  it('clamps negative owner counts and active members to zero rarity', () => {
    expect(localRarity(-1, 3)).toBe(0)
    expect(localRarity(1, -3)).toBe(0)
    expect(localRarity(-2, -2)).toBe(0)
  })
})

describe('editionRarity', () => {
  it('prefers points.ownerCount and points.activeMembers over edition fields', () => {
    const ed = edition({ id: 'x', ownerCount: 3, activeMembers: 3, points: { ownerCount: 1 } })
    // k=1, M=3 -> 5 (edition alone would give localRarity(3,3)=1)
    expect(editionRarity(ed)).toBe(localRarity(1, 3))
    expect(editionRarity(ed)).not.toBe(localRarity(3, 3))
  })

  it('prefers points.activeMembers over edition.activeMembers', () => {
    const ed = edition({
      id: 'x',
      ownerCount: 2,
      activeMembers: 5,
      points: { ownerCount: 2, activeMembers: 3 },
    })
    // k=2, M=3 -> 3 (edition alone would give localRarity(2,5)=4)
    expect(editionRarity(ed)).toBe(localRarity(2, 3))
    expect(editionRarity(ed)).not.toBe(localRarity(2, 5))
  })

  it('uses the fallback activeMembers when the edition lacks them', () => {
    const ed = edition({ id: 'x', ownerCount: 1, activeMembers: undefined })
    expect(editionRarity(ed, 3)).toBe(localRarity(1, 3))
    expect(editionRarity(ed)).toBe(localRarity(1, 0))
  })

  it('uses the fallback activeMembers when neither edition nor points provide them', () => {
    const ed = edition({
      id: 'fallback',
      name: 'F',
      brandName: 'B',
      flavourName: 'Fl',
      ownerCount: 1,
      activeMembers: undefined,
    })
    // k=1, M=3 -> 5 via the fallback; without it M defaults to 0 -> rarity 0.
    expect(editionRarity(ed, 3)).toBe(5)
    expect(editionRarity(ed, 3)).toBe(localRarity(1, 3))
    expect(editionRarity(ed)).toBe(0)

    // searchEditions applies the same options.activeMembers fallback.
    const results = searchEditions([ed], { query: 'f', activeMembers: 3 })
    expect(results).toHaveLength(1)
    expect(results[0].rarity).toBe(localRarity(1, 3))
    expect(results[0].rarity).toBe(5)
  })

  it('falls back to edition fields when points lacks them', () => {
    const ed = edition({ id: 'x', ownerCount: 2, activeMembers: 3, points: {} })
    expect(editionRarity(ed)).toBe(localRarity(2, 3))
  })

  it('returns 0 when no owner data exists at all', () => {
    const ed = edition({ id: 'x', ownerCount: undefined, activeMembers: undefined })
    expect(editionRarity(ed)).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 4. Filters
// ---------------------------------------------------------------------------

describe('searchEditions filters', () => {
  it('have returns only owned editions', () => {
    const results = searchEditions(CATALOGUE, { query: '', filters: { have: true } })
    expect(results.map((r) => r.edition.id).sort()).toEqual(['coke-classic', 'rb-250'])
    for (const r of results) expect(r.owned).toBe(true)
  })

  it('miss returns only non-owned editions', () => {
    const results = searchEditions(CATALOGUE, { query: '', filters: { miss: true } })
    expect(results.map((r) => r.edition.id).sort()).toEqual(
      ['club-mate', 'creme-brulee', 'rb-330'].sort(),
    )
    for (const r of results) expect(r.owned).toBe(false)
  })

  it('nobody returns editions with zero effective owner count', () => {
    const results = searchEditions(CATALOGUE, { query: '', filters: { nobody: true } })
    expect(results.map((r) => r.edition.id)).toEqual(['rb-330'])
  })

  it('nobody uses points.ownerCount as the effective owner count', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'a', ownerCount: 2, points: { ownerCount: 0 } }),
      edition({ id: 'b', ownerCount: 0 }),
    ]
    const results = searchEditions(editions, { query: '', filters: { nobody: true } })
    expect(results.map((r) => r.edition.id).sort()).toEqual(['a', 'b'])

    const editions2: SearchEdition[] = [
      edition({ id: 'c', ownerCount: 0, points: { ownerCount: 1 } }),
      edition({ id: 'd', ownerCount: 0 }),
    ]
    const results2 = searchEditions(editions2, { query: '', filters: { nobody: true } })
    expect(results2.map((r) => r.edition.id)).toEqual(['d'])
  })

  it('nobody treats negative ownerCount as zero', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'neg', ownerCount: -1, activeMembers: 3 }),
      edition({ id: 'zero', ownerCount: 0 }),
      edition({ id: 'pos', ownerCount: 1, activeMembers: 3 }),
    ]
    const results = searchEditions(editions, { query: '', filters: { nobody: true } })
    // Both neg (-1 clamped to 0) and zero are included; pos is excluded.
    expect(results.map((r) => r.edition.id).sort()).toEqual(['neg', 'zero'])
    for (const r of results) {
      expect(r.rarity).toBe(0)
    }
  })

  it('rare returns editions with rarity >= 4 (boundary at 3 excluded, 5 included)', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'rare-5', ownerCount: 1, activeMembers: 3 }), // localRarity(1,3)=5
      edition({ id: 'not-rare-3', ownerCount: 2, activeMembers: 3 }), // localRarity(2,3)=3
    ]
    const results = searchEditions(editions, { query: '', filters: { rare: true } })
    expect(results.map((r) => r.edition.id)).toEqual(['rare-5'])

    // With the options.activeMembers fallback for editions without activeMembers.
    const fallback: SearchEdition[] = [
      edition({ id: 'fb-rare', ownerCount: 1, activeMembers: undefined }),
      edition({ id: 'fb-not', ownerCount: 2, activeMembers: undefined }),
    ]
    const fbResults = searchEditions(fallback, {
      query: '',
      filters: { rare: true },
      activeMembers: 3,
    })
    expect(fbResults.map((r) => r.edition.id)).toEqual(['fb-rare'])

    // options.activeMembers fallback can also push an edition over the rare
    // boundary: localRarity(2,5)=4 is included, while localRarity(2,3)=3 is not.
    const boundary: SearchEdition[] = [
      edition({ id: 'boundary', ownerCount: 2, activeMembers: undefined }),
    ]
    const boundaryResults = searchEditions(boundary, {
      query: '',
      filters: { rare: true },
      activeMembers: 5,
    })
    expect(boundaryResults).toHaveLength(1)
    expect(boundaryResults[0].rarity).toBe(localRarity(2, 5))
    expect(boundaryResults[0].rarity).toBe(4)

    const boundaryExcluded = searchEditions(boundary, {
      query: '',
      filters: { rare: true },
      activeMembers: 3,
    })
    expect(boundaryExcluded).toEqual([])
  })

  it('discoveredByMe matches discovererId against currentUserId', () => {
    const results = searchEditions(CATALOGUE, {
      query: '',
      filters: { discoveredByMe: true },
      currentUserId: 'u1',
    })
    expect(results.map((r) => r.edition.id)).toEqual(['rb-250'])

    const none = searchEditions(CATALOGUE, { query: '', filters: { discoveredByMe: true } })
    expect(none).toEqual([])
  })

  it('combines multiple filters with AND semantics', () => {
    // rare + have: rb-250 is owned and localRarity(1,3)=5 so it qualifies.
    const rareHave = searchEditions(CATALOGUE, { query: '', filters: { rare: true, have: true } })
    expect(rareHave.map((r) => r.edition.id)).toEqual(['rb-250'])

    // have + miss -> empty (mutually exclusive)
    const haveMiss = searchEditions(CATALOGUE, { query: '', filters: { have: true, miss: true } })
    expect(haveMiss).toEqual([])

    // rare + nobody -> empty (rarity 0 when nobody owns it)
    const rareNobody = searchEditions(CATALOGUE, {
      query: '',
      filters: { rare: true, nobody: true },
    })
    expect(rareNobody).toEqual([])

    // miss + nobody -> rb-330 only
    const missNobody = searchEditions(CATALOGUE, {
      query: '',
      filters: { miss: true, nobody: true },
    })
    expect(missNobody.map((r) => r.edition.id)).toEqual(['rb-330'])
  })

  it('ignores false and undefined filter keys', () => {
    const results = searchEditions(CATALOGUE, {
      query: '',
      filters: { have: false, miss: undefined },
    })
    expect(results).toHaveLength(CATALOGUE.length)
  })

  it('applies a query together with filters', () => {
    const results = searchEditions(CATALOGUE, {
      query: 'red bull',
      filters: { miss: true },
    })
    expect(results.map((r) => r.edition.id)).toEqual(['rb-330'])
  })
})

// ---------------------------------------------------------------------------
// 5. Sorts
// ---------------------------------------------------------------------------

describe('searchEditions sorts', () => {
  it('newest: discoveredAt overrides createdAt, missing dates fall back or sort last', () => {
    const editions: SearchEdition[] = [
      // discoveredAt older than createdAt -> uses discoveredAt (2026-01-15)
      edition({ id: 'a', createdAt: '2026-03-01T00:00:00Z', discoveredAt: '2026-01-15T00:00:00Z' }),
      // no discoveredAt -> falls back to createdAt (2026-02-01)
      edition({ id: 'b', createdAt: '2026-02-01T00:00:00Z', discoveredAt: null }),
      // missing both dates -> last
      edition({ id: 'c', createdAt: null, discoveredAt: null }),
      // newest by discoveredAt (2026-04-01)
      edition({ id: 'd', createdAt: '2025-01-01T00:00:00Z', discoveredAt: '2026-04-01T00:00:00Z' }),
    ]
    const results = searchEditions(editions, { query: '', sort: 'newest' })
    expect(results.map((r) => r.edition.id)).toEqual(['d', 'b', 'a', 'c'])
  })

  it('newest ties break by name ascending then id', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'zzz', name: 'Beta', createdAt: '2026-01-01T00:00:00Z' }),
      edition({ id: 'aaa', name: 'alpha', createdAt: '2026-01-01T00:00:00Z' }),
    ]
    const results = searchEditions(editions, { query: '', sort: 'newest' })
    expect(results.map((r) => r.edition.id)).toEqual(['aaa', 'zzz'])
  })

  it('rarest: rarity desc, ownerCount asc (points.ownerCount used), name asc, id', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'mid', ownerCount: 2, activeMembers: 3 }), // rarity 3
      edition({ id: 'top', ownerCount: 1, activeMembers: 3 }), // rarity 5
      edition({ id: 'low', ownerCount: 3, activeMembers: 3 }), // rarity 1
    ]
    const rarest = searchEditions(editions, { query: '', sort: 'rarest' })
    expect(rarest.map((r) => r.edition.id)).toEqual(['top', 'mid', 'low'])

    // Same rarity and ownerCount -> name asc then id.
    const tie: SearchEdition[] = [
      edition({ id: 'zzz', name: 'Beta', ownerCount: 1, activeMembers: 3 }),
      edition({ id: 'aaa', name: 'alpha', ownerCount: 1, activeMembers: 3 }),
    ]
    const tieResults = searchEditions(tie, { query: '', sort: 'rarest' })
    expect(tieResults.map((r) => r.edition.id)).toEqual(['aaa', 'zzz'])

    // points.ownerCount drives the ownerCount tie-break.
    const pointsTie: SearchEdition[] = [
      edition({ id: 'p-high', ownerCount: 0, activeMembers: 3, points: { ownerCount: 5 } }),
      edition({ id: 'p-low', ownerCount: 0, activeMembers: 3, points: { ownerCount: 1 } }),
    ]
    const pointsResults = searchEditions(pointsTie, { query: '', sort: 'rarest' })
    expect(pointsResults.map((r) => r.edition.id)).toEqual(['p-low', 'p-high'])
  })

  it('name: brandName, flavourName, name case-insensitive ascending, then id', () => {
    const editions: SearchEdition[] = [
      edition({ id: 'e1', brandName: 'beta', flavourName: 'Zest', name: 'N' }),
      edition({ id: 'e2', brandName: 'Alpha', flavourName: 'zest', name: 'M' }),
    ]
    const results = searchEditions(editions, { query: '', sort: 'name' })
    expect(results.map((r) => r.edition.id)).toEqual(['e2', 'e1'])

    // Same brand and flavour -> name ascending (case-insensitive), then id.
    const sameBrand: SearchEdition[] = [
      edition({ id: 'zzz', brandName: 'Same', flavourName: 'Same', name: 'Beta' }),
      edition({ id: 'aaa', brandName: 'Same', flavourName: 'Same', name: 'alpha' }),
    ]
    const sameBrandResults = searchEditions(sameBrand, { query: '', sort: 'name' })
    expect(sameBrandResults.map((r) => r.edition.id)).toEqual(['aaa', 'zzz'])
  })

  it('default sort is relevance for non-empty queries and newest otherwise', () => {
    // Non-empty query -> relevance ordering.
    const byRelevance = searchEditions(CATALOGUE, { query: 'red bull' })
    expect(byRelevance.map((r) => r.edition.id)).toEqual(['rb-250', 'rb-330'])

    // Empty query -> all editions sorted newest (same as explicit newest).
    const emptyDefault = searchEditions(CATALOGUE, { query: '' })
    const emptyNewest = searchEditions(CATALOGUE, { query: '', sort: 'newest' })
    expect(emptyDefault.map((r) => r.edition.id)).toEqual(emptyNewest.map((r) => r.edition.id))

    // Punctuation-only query normalizes to empty -> all editions sorted newest.
    const punct = searchEditions(CATALOGUE, { query: '!!!' })
    expect(punct).toHaveLength(CATALOGUE.length)
    expect(punct.map((r) => r.edition.id)).toEqual(emptyNewest.map((r) => r.edition.id))

    // Explicit sort is respected even for an empty query.
    const explicitName = searchEditions(CATALOGUE, { query: '', sort: 'name' })
    expect(explicitName.map((r) => r.edition.brandName.toLowerCase())).toEqual([
      'club-mate',
      'coca-cola',
      'müllers',
      'red bull',
      'red bull',
    ])
  })
})

// ---------------------------------------------------------------------------
// 6. Edge cases, alias, performance & no-network
// ---------------------------------------------------------------------------

describe('searchEditions edge cases', () => {
  it('caps a 500-character query at 200 characters and still matches by prefix', () => {
    const longName = 'a'.repeat(250)
    const editions: SearchEdition[] = [edition({ id: 'long', name: longName })]

    // Query of 500 'a' is capped to 200 'a'; the normalized value starts with
    // it, so this is a prefix match.
    const results = searchEditions(editions, { query: 'a'.repeat(500) })
    expect(results.map((r) => r.edition.id)).toEqual(['long'])

    // 500 'z' characters find nothing and do not crash.
    expect(searchEditions(editions, { query: 'z'.repeat(500) })).toEqual([])
  })

  it('searchCatalogue is an alias of searchEditions', () => {
    const options = { query: 'red bull', filters: { have: true }, sort: 'relevance' as const }
    expect(searchCatalogue(CATALOGUE, options)).toEqual(searchEditions(CATALOGUE, options))
  })

  it('reports owned and discoveredByMe flags correctly', () => {
    const results = searchEditions(CATALOGUE, { query: '', currentUserId: 'u2' })
    const byId = new Map(results.map((r) => [r.edition.id, r]))
    expect(byId.get('rb-250')?.owned).toBe(true)
    expect(byId.get('rb-250')?.discoveredByMe).toBe(false)
    expect(byId.get('coke-classic')?.owned).toBe(true)
    expect(byId.get('coke-classic')?.discoveredByMe).toBe(true)
    expect(byId.get('rb-330')?.owned).toBe(false)
    expect(byId.get('rb-330')?.discoveredByMe).toBe(false)
  })

  it('does not call fetch (pure in-memory engine)', () => {
    const fetchSpy = vi.fn()
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchSpy as unknown as typeof fetch
    try {
      searchEditions(CATALOGUE, { query: 'red bull' })
    } finally {
      globalThis.fetch = originalFetch
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('produces deterministic results regardless of input order', () => {
    // Reverse the catalogue.
    const reversed = [...CATALOGUE].reverse()
    const rarestOriginal = searchEditions(CATALOGUE, { query: '', sort: 'rarest' })
    const rarestReversed = searchEditions(reversed, { query: '', sort: 'rarest' })
    expect(rarestReversed.map((r) => r.edition.id)).toEqual(rarestOriginal.map((r) => r.edition.id))

    // Deterministic shuffle (Fisher-Yates with fixed seed pattern).
    const shuffled = [...CATALOGUE]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = (i * 7 + 3) % (i + 1)
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    const rarestShuffled = searchEditions(shuffled, { query: '', sort: 'rarest' })
    expect(rarestShuffled.map((r) => r.edition.id)).toEqual(rarestOriginal.map((r) => r.edition.id))

    // Relevance sort also deterministic.
    const relevanceOriginal = searchEditions(CATALOGUE, { query: 'red bull' })
    const relevanceShuffled = searchEditions(shuffled, { query: 'red bull' })
    expect(relevanceShuffled.map((r) => r.edition.id)).toEqual(
      relevanceOriginal.map((r) => r.edition.id),
    )
  })
})

describe('searchEditions performance', () => {
  function buildCatalogue(count: number): SearchEdition[] {
    const editions: SearchEdition[] = []
    for (let i = 0; i < count; i++) {
      editions.push(
        edition({
          id: `perf-${i}`,
          name: `Red Bull Edition ${i}`,
          brandName: 'Red Bull',
          flavourName: i % 2 === 0 ? 'Original' : 'Sugarfree',
          eans: [`400000000${String(i).padStart(4, '0')}`],
          ownerCount: i % 7,
          activeMembers: 3 + (i % 12),
          owned: i % 3 === 0,
          discovererId: i % 5 === 0 ? `user-${i % 10}` : null,
          createdAt: new Date(Date.UTC(2025, 0, 1 + (i % 300))).toISOString(),
          discoveredAt:
            i % 4 === 0 ? new Date(Date.UTC(2026, 0, 1 + (i % 200))).toISOString() : null,
        }),
      )
    }
    return editions
  }

  it('searches 1500 editions with filters and rarest sort under 3000ms', () => {
    const big = buildCatalogue(1500)
    const start = performance.now()
    const results = searchEditions(big, {
      query: 'red bull',
      filters: { rare: true },
      sort: 'rarest',
    })
    const elapsed = performance.now() - start

    // Deterministic expectation: rarity >= 4 requires localRarity(k, M) >= 4.
    const expected = big.filter((e) => {
      const k = e.ownerCount ?? 0
      const M = e.activeMembers ?? 0
      return localRarity(k, M) >= 4
    })
    expect(results).toHaveLength(expected.length)
    for (const r of results) {
      expect(r.rarity).toBeGreaterThanOrEqual(4)
      expect(r.score).toBeGreaterThan(0)
    }
    // Deterministic ordering: rarity desc, ownerCount asc.
    for (let i = 1; i < results.length; i++) {
      const prev = results[i - 1]
      const curr = results[i]
      const prevOwners = prev.edition.points?.ownerCount ?? prev.edition.ownerCount ?? 0
      const currOwners = curr.edition.points?.ownerCount ?? curr.edition.ownerCount ?? 0
      expect(prev.rarity >= curr.rarity).toBe(true)
      if (prev.rarity === curr.rarity) {
        expect(prevOwners <= currOwners).toBe(true)
      }
    }
    expect(elapsed).toBeLessThan(3000)
  })

  it('lists all 1500 editions sorted newest under 3000ms', () => {
    const big = buildCatalogue(1500)
    const start = performance.now()
    const results = searchEditions(big, { query: '', sort: 'newest' })
    const elapsed = performance.now() - start

    expect(results).toHaveLength(1500)
    for (let i = 1; i < results.length; i++) {
      const dateA = results[i - 1].edition.discoveredAt || results[i - 1].edition.createdAt || ''
      const dateB = results[i].edition.discoveredAt || results[i].edition.createdAt || ''
      expect(dateA >= dateB).toBe(true)
    }
    expect(elapsed).toBeLessThan(3000)
  })

  it('handles fuzzy worst-case (200-char non-matching query) under 3000ms', () => {
    const big = buildCatalogue(1500)
    // 200-character query that doesn't match anything exercises all fuzzy paths.
    const longQuery = 'q'.repeat(200) + 'zz'
    const start = performance.now()
    const results = searchEditions(big, {
      query: longQuery,
      filters: { rare: true },
      sort: 'rarest',
    })
    const elapsed = performance.now() - start

    // Non-matching query should return empty.
    expect(results).toEqual([])
    expect(elapsed).toBeLessThan(3000)
  })
})
