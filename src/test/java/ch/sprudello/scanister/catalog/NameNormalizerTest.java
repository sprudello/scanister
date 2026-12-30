package ch.sprudello.scanister.catalog;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Unit tests for {@link NameNormalizer}. */
class NameNormalizerTest {

  @Test
  void normalizesSimpleNames() {
    assertThat(NameNormalizer.normalize("Red Bull")).isEqualTo("red bull");
    assertThat(NameNormalizer.normalize("Coca-Cola")).isEqualTo("coca cola");
  }

  @Test
  void removesAccentsAndPunctuation() {
    assertThat(NameNormalizer.normalize("Crème Brûlée")).isEqualTo("creme brulee");
    assertThat(NameNormalizer.normalize("Red-Bull  Edition!")).isEqualTo("red bull edition");
  }

  @Test
  void collapsesWhitespaceAndTrims() {
    assertThat(NameNormalizer.normalize("  Red   Bull  ")).isEqualTo("red bull");
    assertThat(NameNormalizer.normalize("A\tB\nC")).isEqualTo("a b c");
  }

  @Test
  void returnsEmptyStringForBlankOrNull() {
    assertThat(NameNormalizer.normalize(null)).isEqualTo("");
    assertThat(NameNormalizer.normalize("")).isEqualTo("");
    assertThat(NameNormalizer.normalize("   ")).isEqualTo("");
    assertThat(NameNormalizer.normalize("---")).isEqualTo("");
    assertThat(NameNormalizer.normalize("!!!")).isEqualTo("");
  }

  @Test
  void handlesMixedCaseAndDigits() {
    assertThat(NameNormalizer.normalize("PEPSI MAX 2024")).isEqualTo("pepsi max 2024");
    assertThat(NameNormalizer.normalize("10.5 oz")).isEqualTo("10 5 oz");
  }

  @Test
  void handlesUnicodeLetters() {
    assertThat(NameNormalizer.normalize("Ürün")).isEqualTo("urun");
    assertThat(NameNormalizer.normalize("日本語")).isEqualTo("日本語");
  }

  @Test
  void dropsFractionAndRomanNumeralCharacters() {
    // ½ (U+00BD) and Roman numeral Ⅳ (U+2163) are not letters or decimal digits.
    assertThat(NameNormalizer.normalize("500 ml ½ l")).isEqualTo("500 ml l");
    assertThat(NameNormalizer.normalize("Ⅳ")).isEqualTo("");
  }

  @Test
  void preservesSupplementaryPlaneLetters() {
    // U+10400 DESERET CAPITAL LETTER LONG I is a letter (Lo); iterating by code point keeps it,
    // but normalization lowercases it to U+10428 DESERET SMALL LETTER LONG I.
    String input = new String(Character.toChars(0x10400));
    String expected = new String(Character.toChars(0x10428));
    assertThat(NameNormalizer.normalize(input)).isEqualTo(expected);
  }
}
