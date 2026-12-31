/**
 * Catalogue count wording helpers (E12-S1): every number in catalogue
 * progress is labelled with what it counts, with correct singular/plural
 * forms. All user-facing strings come from `en.catalogBrowse`.
 */

import { en } from '../i18n/en'

/** "1 flavour" / "2 flavours" (also "0 flavours"). */
export function formatFlavourCount(count: number): string {
  return count === 1
    ? en.catalogBrowse.flavourCountOne
    : en.catalogBrowse.flavoursCount.replace('{count}', String(count))
}

/** "1 edition" / "2 editions" (also "0 editions"). */
export function formatEditionCount(count: number): string {
  return count === 1
    ? en.catalogBrowse.editionCountOne
    : en.catalogBrowse.editionsCount.replace('{count}', String(count))
}

/** Brand summary line, e.g. "2 flavours · 3 editions" or "1 flavour · No editions yet". */
export function brandSummaryLine(flavourCount: number, editionCount: number): string {
  return `${formatFlavourCount(flavourCount)} · ${
    editionCount === 0 ? en.catalogBrowse.noEditionsYet : formatEditionCount(editionCount)
  }`
}

/**
 * Labelled edition progress for a brand or flavour, e.g. "You have 2 of 3
 * editions", "All 3 editions collected" or "No editions yet".
 */
export function brandProgressText(owned: number, total: number): string {
  if (total <= 0) return en.catalogBrowse.noEditionsYet
  if (owned >= total) {
    return total === 1
      ? en.catalogBrowse.allEditionsCollectedOne.replace('{total}', '1')
      : en.catalogBrowse.allEditionsCollected.replace('{total}', String(total))
  }
  return total === 1
    ? en.catalogBrowse.youHaveEditionsOne.replace('{owned}', String(owned))
    : en.catalogBrowse.youHaveEditions
        .replace('{owned}', String(owned))
        .replace('{total}', String(total))
}

/** Short labelled edition progress for flavour headings, e.g. "1 of 2 editions". */
export function editionProgressShort(owned: number, total: number): string {
  if (total <= 0) return en.catalogBrowse.noEditionsYet
  return total === 1
    ? en.catalogBrowse.progressShortOne.replace('{owned}', String(owned))
    : en.catalogBrowse.progressShort
        .replace('{owned}', String(owned))
        .replace('{total}', String(total))
}
