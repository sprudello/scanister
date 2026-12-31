/**
 * Pure collection comparison (E5-S4): split two collections into the editions
 * both members have, only mine, and only theirs. No React, store, or fetch.
 */

import type { CollectionItem } from '../api/collection'

export type CollectionComparison = {
  both: CollectionItem[]
  onlyMe: CollectionItem[]
  onlyThem: CollectionItem[]
  counts: {
    both: number
    onlyMe: number
    onlyThem: number
  }
}

/**
 * Dedupe by canonical `editionId`, keeping the first occurrence, and skip
 * deleted items and items with a blank `editionId`. Returns a new array;
 * the input is not mutated.
 */
function dedupeByEditionId(items: readonly CollectionItem[]): CollectionItem[] {
  const seen = new Set<string>()
  const result: CollectionItem[] = []
  for (const item of items) {
    if (item.deleted === true) {
      continue
    }
    if (!item.editionId || item.editionId.trim() === '') {
      continue
    }
    if (seen.has(item.editionId)) {
      continue
    }
    seen.add(item.editionId)
    result.push(item)
  }
  return result
}

/**
 * Compare two collections by canonical `editionId`.
 *
 * `both` and `onlyMe` follow `mine` order; `onlyThem` follows `theirs` order.
 * `both` contains the item from `mine`. Inputs are not mutated.
 */
export function compareCollections(
  mine: readonly CollectionItem[],
  theirs: readonly CollectionItem[],
): CollectionComparison {
  const mineUnique = dedupeByEditionId(mine)
  const theirsUnique = dedupeByEditionId(theirs)

  const theirsIds = new Set(theirsUnique.map((item) => item.editionId))
  const mineIds = new Set(mineUnique.map((item) => item.editionId))

  const both = mineUnique.filter((item) => theirsIds.has(item.editionId))
  const onlyMe = mineUnique.filter((item) => !theirsIds.has(item.editionId))
  const onlyThem = theirsUnique.filter((item) => !mineIds.has(item.editionId))

  return {
    both,
    onlyMe,
    onlyThem,
    counts: {
      both: both.length,
      onlyMe: onlyMe.length,
      onlyThem: onlyThem.length,
    },
  }
}
