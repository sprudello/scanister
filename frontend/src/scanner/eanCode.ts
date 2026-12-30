/**
 * EAN barcode validation shared by manual entry and camera detection.
 * Valid codes are digits only with length 8, 12 or 13 (EAN-8, UPC-A, EAN-13).
 */
export function isValidEanCode(code: string): boolean {
  return /^\d+$/.test(code) && [8, 12, 13].includes(code.length)
}
