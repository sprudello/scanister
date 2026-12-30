package ch.sprudello.scanister.catalog;

import java.text.Normalizer;
import java.util.Locale;

/** Normalizes catalogue names for duplicate detection. */
public final class NameNormalizer {

  private NameNormalizer() {}

  /**
   * Normalizes a name: Unicode NFD, drop combining marks, lowercase, replace non-letter/digit with
   * space, collapse whitespace, trim. Returns empty string if result is empty.
   */
  public static String normalize(String input) {
    if (input == null || input.isBlank()) {
      return "";
    }

    // Unicode NFD decomposition and drop combining marks (accents).
    String decomposed = Normalizer.normalize(input, Normalizer.Form.NFD);
    String withoutMarks = decomposed.replaceAll("\\p{M}", "");

    // Lowercase.
    String lower = withoutMarks.toLowerCase(Locale.ROOT);

    // Replace every code point that is not a Unicode letter or decimal digit with a space.
    // Iterate by code point (not UTF-16 char) so supplementary-plane letters survive intact.
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < lower.length(); ) {
      int cp = lower.codePointAt(i);
      i += Character.charCount(cp);
      if (Character.isLetterOrDigit(cp)) {
        sb.appendCodePoint(cp);
      } else if (sb.length() > 0 && sb.charAt(sb.length() - 1) != ' ') {
        sb.append(' ');
      }
    }

    // Collapse whitespace runs to a single space and trim.
    String collapsed = sb.toString().replaceAll("\\s+", " ").trim();

    return collapsed;
  }
}
