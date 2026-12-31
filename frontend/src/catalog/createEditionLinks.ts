/**
 * Create-new-edition URL helpers (E11-S5).
 *
 * The "It's a different edition" button on the known-barcode screen opens the
 * create flow with brand, flavour and barcode prefilled. These pure helpers
 * build and parse that URL without touching the router or React state.
 */

/** Marker value for `openNew` so the create flow starts in new-edition mode. */
export const CREATE_NEW_EDITION_OPEN = '1'

/**
 * A returnTo value is safe only when it is a plain relative path: it must
 * start with '/' but not '//' (protocol-relative), never an absolute URL,
 * and contain no backslash ('\'), which browsers treat like a slash and
 * could turn into a protocol-relative URL after navigation.
 */
export function isSafeReturnTo(value: string | null | undefined): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\')
  )
}

/**
 * Build the /create URL for a prefilled new edition. Parameters are added in a
 * deterministic order: flavourId, brandName, flavourName, openNew, then ean
 * (when non-blank) and returnTo (when safe). Unsafe or empty values are dropped.
 */
export function buildCreateNewEditionUrl(input: {
  flavourId: string
  brandName: string
  flavourName: string
  ean?: string | null
  returnTo?: string | null
}): string {
  const params = new URLSearchParams()
  params.set('flavourId', input.flavourId)
  params.set('brandName', input.brandName)
  params.set('flavourName', input.flavourName)
  params.set('openNew', CREATE_NEW_EDITION_OPEN)
  if (input.ean !== undefined && input.ean !== null && input.ean.trim() !== '') {
    params.set('ean', input.ean)
  }
  if (isSafeReturnTo(input.returnTo)) {
    params.set('returnTo', input.returnTo)
  }
  return `/create?${params.toString()}`
}

/** Parsed result of a create-new-edition query string. */
export type CreateNewEditionParams = {
  prefilledFlavourId?: string
  prefilledBrandName?: string
  prefilledFlavourName?: string
  openNew: boolean
  returnTo?: string
}

/**
 * Parse a create-flow query string. Values are trimmed; blank values and unsafe
 * returnTo values are ignored. `openNew` is true only when the value is exactly
 * '1'.
 */
export function parseCreateNewEditionParams(search: string): CreateNewEditionParams {
  const params = new URLSearchParams(search)

  const result: CreateNewEditionParams = {
    openNew: params.get('openNew') === CREATE_NEW_EDITION_OPEN,
  }

  const flavourId = params.get('flavourId')?.trim()
  if (flavourId) result.prefilledFlavourId = flavourId

  const brandName = params.get('brandName')?.trim()
  if (brandName) result.prefilledBrandName = brandName

  const flavourName = params.get('flavourName')?.trim()
  if (flavourName) result.prefilledFlavourName = flavourName

  const returnTo = params.get('returnTo')
  if (isSafeReturnTo(returnTo)) result.returnTo = returnTo

  return result
}
