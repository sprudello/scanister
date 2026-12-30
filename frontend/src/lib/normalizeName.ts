/**
 * Normalize a catalogue name for duplicate detection.
 *
 * Algorithm (must match backend NameNormalizer.normalize):
 * 1. Unicode NFD decomposition
 * 2. Strip combining marks (\p{M})
 * 3. Lowercase
 * 4. Replace every character that is not a Unicode letter or digit with a space
 * 5. Collapse runs of whitespace to a single space
 * 6. Trim
 *
 * Examples: "Red Bull" -> "red bull"; "Red-Bull  Edition!" -> "red bull edition";
 * "Crème Brûlée" -> "creme brulee"; "Coca-Cola" -> "coca cola".
 */
export function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{Nd}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
