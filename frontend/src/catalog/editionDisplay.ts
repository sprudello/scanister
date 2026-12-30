/**
 * Edition display helpers (E11-S3): how an edition is named in the UI.
 *
 * A Standard edition is the default edition of a flavour and is displayed with
 * the flavour's name; every other edition (Special) keeps its own name. When
 * the edition type is missing or unknown, treat it as Special so custom names
 * are never hidden behind a flavour name.
 */

import type { EditionType } from '../api/catalog'

export type DisplayEdition = {
  name: string
  editionType?: EditionType | null
  flavourName?: string | null
}

/**
 * Resolve the effective edition type. Returns 'STANDARD' only when the value is
 * exactly 'STANDARD'; anything else (missing, null, or an unknown string) is
 * treated as 'SPECIAL'.
 */
export function editionTypeOf(edition: { editionType?: EditionType | null }): EditionType {
  return edition.editionType === 'STANDARD' ? 'STANDARD' : 'SPECIAL'
}

/** Shared naming logic for {@link editionDisplayName} and its parts variant. */
function displayNameFrom(
  name: string,
  editionType: EditionType | null | undefined,
  ownFlavourName: string | null | undefined,
  explicitFlavourName?: string | null,
): string {
  if (editionTypeOf({ editionType }) === 'STANDARD') {
    const candidate = (explicitFlavourName ?? ownFlavourName ?? '').trim()
    return candidate !== '' ? candidate : name
  }
  return name
}

/**
 * Display name of an edition. A Standard edition shows the flavour name (the
 * explicit `flavourName` argument wins over `edition.flavourName`, trimmed, and
 * falls back to the edition's own name when no non-empty flavour name exists).
 * A Special edition always shows its own name.
 */
export function editionDisplayName(edition: DisplayEdition, flavourName?: string | null): string {
  return displayNameFrom(edition.name, edition.editionType, edition.flavourName, flavourName)
}

/**
 * Convenience variant of {@link editionDisplayName} for merge/history objects
 * that carry the parts as separate fields instead of an edition object.
 */
export function editionDisplayNameFromParts(
  name: string,
  editionType: EditionType | null | undefined,
  flavourName?: string | null,
): string {
  return displayNameFrom(name, editionType, flavourName)
}
