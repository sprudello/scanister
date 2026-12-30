/**
 * EAN/UPC barcode validation shared by manual entry and camera detection.
 *
 * Two layers:
 * - `isValidEanCode` (legacy): digits only with length 8, 12 or 13. Used for
 *   manual entry and cached codes; it does not verify check digits.
 * - `validateScanCode`: strict per-symbology validation for camera frames.
 *   Verifies the GS1 mod-10 check digit (and UPC-E zero-suppression expansion)
 *   and rejects unsupported detector formats.
 */

/** Symbologies supported by the camera scanner. */
export type ScanSymbology = 'EAN_13' | 'EAN_8' | 'UPC_A' | 'UPC_E'

/** Detector formats we accept, mapped to their symbology. */
const FORMAT_MAP: Record<string, ScanSymbology> = {
  ean_13: 'EAN_13',
  ean13: 'EAN_13',
  ean_8: 'EAN_8',
  ean8: 'EAN_8',
  upc_a: 'UPC_A',
  upca: 'UPC_A',
  upc_e: 'UPC_E',
  upce: 'UPC_E',
}

/** All symbologies the scanner supports. */
export const SUPPORTED_SCAN_SYMBOLOGIES: readonly ScanSymbology[] = [
  'EAN_13',
  'EAN_8',
  'UPC_A',
  'UPC_E',
] as const

/** Exact digit length required per symbology (strict; no cross-format leniency). */
const SYMBOLOGY_LENGTH: Record<ScanSymbology, number> = {
  EAN_13: 13,
  EAN_8: 8,
  UPC_A: 12,
  UPC_E: 8,
}

/** Result of validating a single scanned frame. */
export type ScanValidation =
  | { valid: true; code: string; symbology: ScanSymbology }
  | { valid: false; reason: 'unsupported_symbology' | 'invalid_format' | 'invalid_check_digit' }

/**
 * Legacy manual-entry validation: digits only with length 8, 12 or 13.
 * Kept backward compatible; does NOT verify check digits.
 */
export function isValidEanCode(code: string): boolean {
  return /^\d+$/.test(code) && [8, 12, 13].includes(code.length)
}

/**
 * GS1 mod-10 check digit over `digits` (which must NOT include the check digit).
 * Weights alternate 3, 1 starting from the rightmost payload digit.
 */
function gs1Mod10Check(payload: string): number {
  let sum = 0
  for (let i = 0; i < payload.length; i++) {
    const weight = i % 2 === 0 ? 3 : 1
    sum += Number(payload[payload.length - 1 - i]) * weight
  }
  return (10 - (sum % 10)) % 10
}

/**
 * Expand an 8-digit UPC-E to its 12-digit UPC-A equivalent.
 * Returns null if the number system is invalid or the payload does not fit
 * any zero-suppression rule. The check digit is NOT verified here; the caller
 * compares it against the expanded UPC-A body.
 *
 * Rules (GS1 General Specifications 5.2.2.4, Terry Burton pattern mapping):
 *   UPC-E = S a b c d e N X  (S=number system, N=last payload digit, X=check)
 *   N in {0,1,2}: UPC-A = S a b N 0000 c d e X
 *   N = 3:        UPC-A = S a b c 00000 d e X
 *   N = 4:        UPC-A = S a b c d 00000 e X
 *   N in {5..9}:  UPC-A = S a b c d e 0000 N X
 */
function expandUpcE(code: string): string | null {
  const s = code[0]
  if (s !== '0' && s !== '1') return null
  const [a, b, c, d, e, n] = code.slice(1, 7)
  const x = code[7]
  const nNum = Number(n)

  if (nNum <= 2) return `${s}${a}${b}${n}0000${c}${d}${e}${x}`
  if (nNum === 3) return `${s}${a}${b}${c}00000${d}${e}${x}`
  if (nNum === 4) return `${s}${a}${b}${c}${d}00000${e}${x}`
  return `${s}${a}${b}${c}${d}${e}0000${n}${x}`
}

/** Normalize a detector format string to a symbology, or null if unsupported. */
function normalizeFormat(format: string): ScanSymbology | null {
  // Accept lower/upper case, underscores and hyphens as separators.
  const key = format
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '_')
  return FORMAT_MAP[key] ?? null
}

/**
 * Validate a raw camera-detected barcode against its reported format.
 *
 * - Trims whitespace from `rawValue`; any remaining non-digit character is
 *   rejected as `invalid_format`.
 * - Rejects formats outside the four supported symbologies before inspecting
 *   digits (`unsupported_symbology`).
 * - Enforces the exact digit length per symbology (a 13-digit UPC_A read is
 *   rejected, not silently treated as EAN-13).
 * - Verifies the GS1 mod-10 check digit; UPC-E is expanded to UPC-A first.
 *   On success, `code` for a UPC-E read is the canonical expanded 12-digit
 *   UPC-A (not the raw 8 digits), so lookups use the GTIN canonical value and
 *   cannot collide with an EAN-8 sharing the same digits. Other symbologies
 *   return the trimmed input unchanged.
 */
export function validateScanCode(rawValue: string, format: string): ScanValidation {
  const symbology = normalizeFormat(format)
  if (symbology === null) {
    return { valid: false, reason: 'unsupported_symbology' }
  }

  const trimmed = rawValue.trim()
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, reason: 'invalid_format' }
  }

  const expectedLength = SYMBOLOGY_LENGTH[symbology]
  if (trimmed.length !== expectedLength) {
    return { valid: false, reason: 'invalid_format' }
  }

  let checkPayload: string
  let checkDigit: number
  // Canonical code returned on success. For UPC-E this is the expanded 12-digit
  // UPC-A (GTIN canonical value) so downstream lookup/OFF never collides with an
  // EAN-8 that happens to share the raw 8 digits; for all other symbologies it is
  // the trimmed input unchanged.
  let canonicalCode = trimmed

  if (symbology === 'UPC_E') {
    const expanded = expandUpcE(trimmed)
    if (expanded === null) {
      // Number system or payload pattern does not expand to a valid UPC-A.
      return { valid: false, reason: 'invalid_format' }
    }
    checkPayload = expanded.slice(0, 11)
    checkDigit = Number(expanded[11])
    canonicalCode = expanded
  } else {
    checkPayload = trimmed.slice(0, -1)
    checkDigit = Number(trimmed[trimmed.length - 1])
  }

  if (gs1Mod10Check(checkPayload) !== checkDigit) {
    return { valid: false, reason: 'invalid_check_digit' }
  }

  return { valid: true, code: canonicalCode, symbology }
}
