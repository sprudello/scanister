import type { CollectionItem } from '../api/collection'
import { compareCollections } from './compareCollections'

function makeItem(
  editionId: string,
  findId = `find-${editionId}`,
  overrides: Partial<CollectionItem> = {},
): CollectionItem {
  return {
    findId,
    editionId,
    editionName: '330ml',
    brandId: 'b1',
    brandName: 'Red Bull',
    flavourId: 'fl1',
    flavourName: 'Original',
    photoId: 'p1',
    titlePhotoId: 'p1',
    effectiveFoundAt: '2026-01-01T10:00:00.000Z',
    placeText: 'Berlin, Germany',
    placeCountry: 'DE',
    isDiscoverer: true,
    deleted: false,
    ...overrides,
  }
}

function editionIds(items: CollectionItem[]): string[] {
  return items.map((item) => item.editionId)
}

describe('compareCollections', () => {
  it('splits collections into both, only me, and only them with an overlap', () => {
    const mine = [makeItem('e1'), makeItem('e2'), makeItem('e3')]
    const theirs = [makeItem('e2', 'theirs-e2'), makeItem('e4'), makeItem('e1', 'theirs-e1')]

    const result = compareCollections(mine, theirs)

    expect(editionIds(result.both)).toEqual(['e1', 'e2'])
    expect(editionIds(result.onlyMe)).toEqual(['e3'])
    expect(editionIds(result.onlyThem)).toEqual(['e4'])
    expect(result.counts).toEqual({ both: 2, onlyMe: 1, onlyThem: 1 })
    // `both` carries the item from `mine`.
    expect(result.both.map((item) => item.findId)).toEqual(['find-e1', 'find-e2'])
  })

  it('returns no overlap when the collections share no editions', () => {
    const result = compareCollections([makeItem('e1'), makeItem('e2')], [makeItem('e3')])

    expect(result.both).toEqual([])
    expect(editionIds(result.onlyMe)).toEqual(['e1', 'e2'])
    expect(editionIds(result.onlyThem)).toEqual(['e3'])
    expect(result.counts).toEqual({ both: 0, onlyMe: 2, onlyThem: 1 })
  })

  it('puts every edition in both for identical collections', () => {
    const mine = [makeItem('e1'), makeItem('e2')]
    const theirs = [makeItem('e1', 'theirs-e1'), makeItem('e2', 'theirs-e2')]

    const result = compareCollections(mine, theirs)

    expect(editionIds(result.both)).toEqual(['e1', 'e2'])
    expect(result.onlyMe).toEqual([])
    expect(result.onlyThem).toEqual([])
    expect(result.counts).toEqual({ both: 2, onlyMe: 0, onlyThem: 0 })
  })

  it('returns empty lists and zero counts when both collections are empty', () => {
    const result = compareCollections([], [])

    expect(result).toEqual({
      both: [],
      onlyMe: [],
      onlyThem: [],
      counts: { both: 0, onlyMe: 0, onlyThem: 0 },
    })
  })

  it('dedupes duplicate editionIds inside one input, keeping the first occurrence', () => {
    const mine = [
      makeItem('e1', 'mine-first'),
      makeItem('e1', 'mine-duplicate'),
      makeItem('e2', 'mine-e2'),
    ]
    const theirs = [
      makeItem('e1', 'theirs-first'),
      makeItem('e1', 'theirs-duplicate'),
      makeItem('e3', 'theirs-e3'),
    ]

    const result = compareCollections(mine, theirs)

    expect(result.both).toHaveLength(1)
    expect(result.both[0].findId).toBe('mine-first')
    expect(editionIds(result.onlyMe)).toEqual(['e2'])
    expect(editionIds(result.onlyThem)).toEqual(['e3'])
    expect(result.counts).toEqual({ both: 1, onlyMe: 1, onlyThem: 1 })
  })

  it('excludes deleted items from both inputs', () => {
    const mine = [makeItem('e1'), makeItem('e2', 'mine-deleted', { deleted: true }), makeItem('e3')]
    const theirs = [
      makeItem('e1', 'theirs-e1'),
      makeItem('e2', 'theirs-e2'),
      makeItem('e4', 'theirs-deleted', { deleted: true }),
    ]

    const result = compareCollections(mine, theirs)

    expect(editionIds(result.both)).toEqual(['e1'])
    expect(editionIds(result.onlyMe)).toEqual(['e3'])
    expect(editionIds(result.onlyThem)).toEqual(['e2'])
    expect(result.counts).toEqual({ both: 1, onlyMe: 1, onlyThem: 1 })
  })

  it('skips items with a blank editionId', () => {
    const result = compareCollections(
      [makeItem(''), makeItem('   '), makeItem('e1')],
      [makeItem(''), makeItem('e2')],
    )

    expect(editionIds(result.both)).toEqual([])
    expect(editionIds(result.onlyMe)).toEqual(['e1'])
    expect(editionIds(result.onlyThem)).toEqual(['e2'])
    expect(result.counts).toEqual({ both: 0, onlyMe: 1, onlyThem: 1 })
  })

  it('preserves ordering: mine order for both/onlyMe, theirs order for onlyThem', () => {
    const mine = [makeItem('e3'), makeItem('e1'), makeItem('e2'), makeItem('e5')]
    const theirs = [
      makeItem('e4'),
      makeItem('e2', 'theirs-e2'),
      makeItem('e6'),
      makeItem('e1', 'theirs-e1'),
    ]

    const result = compareCollections(mine, theirs)

    expect(editionIds(result.both)).toEqual(['e1', 'e2'])
    expect(editionIds(result.onlyMe)).toEqual(['e3', 'e5'])
    expect(editionIds(result.onlyThem)).toEqual(['e4', 'e6'])
  })

  it('does not mutate the inputs', () => {
    const mine = Object.freeze([makeItem('e1'), makeItem('e2'), makeItem('e1', 'mine-duplicate')])
    const theirs = Object.freeze([makeItem('e2', 'theirs-e2'), makeItem('e3')])
    const mineSnapshot = [...mine]
    const theirsSnapshot = [...theirs]

    const result = compareCollections(mine, theirs)

    expect(editionIds(result.both)).toEqual(['e2'])
    expect(mine).toEqual(mineSnapshot)
    expect(theirs).toEqual(theirsSnapshot)
    expect(mine).toHaveLength(3)
    expect(theirs).toHaveLength(2)
  })

  it('counts always match the list lengths', () => {
    const result = compareCollections(
      [makeItem('e1'), makeItem('e2'), makeItem('e3')],
      [makeItem('e2', 'theirs-e2'), makeItem('e4')],
    )

    expect(result.counts.both).toBe(result.both.length)
    expect(result.counts.onlyMe).toBe(result.onlyMe.length)
    expect(result.counts.onlyThem).toBe(result.onlyThem.length)
  })
})
