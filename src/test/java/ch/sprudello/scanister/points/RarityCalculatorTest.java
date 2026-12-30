package ch.sprudello.scanister.points;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Unit tests for {@link RarityCalculator} (E4-S1). */
class RarityCalculatorTest {

  @ParameterizedTest
  @CsvSource({
    // M=3: k=1 -> 5, k=2 -> 3, k=3 -> 1
    "1, 3, 5",
    "2, 3, 3",
    "3, 3, 1",
    // M=5: k=1 -> 5, k=2 -> 4, k=3 -> 3, k=4 -> 2, k=5 -> 1
    "1, 5, 5",
    "2, 5, 4",
    "3, 5, 3",
    "4, 5, 2",
    "5, 5, 1",
    // M=15: k=1 -> 5, k=2..8 -> 4..3, k=9..11 -> 2, k=12..15 -> 1
    "1, 15, 5",
    "2, 15, 4",
    "3, 15, 4",
    "4, 15, 4",
    "5, 15, 3",
    "6, 15, 3",
    "7, 15, 3",
    "8, 15, 3",
    "9, 15, 2",
    "10, 15, 2",
    "11, 15, 2",
    "12, 15, 1",
    "13, 15, 1",
    "14, 15, 1",
    "15, 15, 1"
  })
  void rarityTables(int owners, int activeMembers, int expected) {
    assertThat(RarityCalculator.rarity(owners, activeMembers)).isEqualTo(expected);
  }

  @Test
  void singleMemberAlwaysRare() {
    // M=1 k=1 -> 5 (guard against division by zero)
    assertThat(RarityCalculator.rarity(1, 1)).isEqualTo(5);
  }

  @Test
  void twoMembersTable() {
    // M=2: k=1 -> 5, k=2 -> 1
    assertThat(RarityCalculator.rarity(1, 2)).isEqualTo(5);
    assertThat(RarityCalculator.rarity(2, 2)).isEqualTo(1);
  }

  @Test
  void zeroOwnersAlwaysZero() {
    // k=0 with any M -> 0
    assertThat(RarityCalculator.rarity(0, 1)).isEqualTo(0);
    assertThat(RarityCalculator.rarity(0, 5)).isEqualTo(0);
    assertThat(RarityCalculator.rarity(0, 15)).isEqualTo(0);
  }

  @Test
  void zeroMembersAlwaysZero() {
    // M=0 with any k -> 0
    assertThat(RarityCalculator.rarity(1, 0)).isEqualTo(0);
    assertThat(RarityCalculator.rarity(5, 0)).isEqualTo(0);
    assertThat(RarityCalculator.rarity(15, 0)).isEqualTo(0);
  }

  @Test
  void negativeOwnersOrMembersClampToZero() {
    // Negative owners or members -> treated as 0 -> rarity 0
    assertThat(RarityCalculator.rarity(-1, 5)).isEqualTo(0);
    assertThat(RarityCalculator.rarity(3, -1)).isEqualTo(0);
    assertThat(RarityCalculator.rarity(-5, -10)).isEqualTo(0);
  }

  @Test
  void ownersExceedingMembersClampToOne() {
    // k > M clamps to rarity 1 (most common)
    assertThat(RarityCalculator.rarity(6, 5)).isEqualTo(1);
    assertThat(RarityCalculator.rarity(20, 15)).isEqualTo(1);
    assertThat(RarityCalculator.rarity(4, 3)).isEqualTo(1);
  }

  @Test
  void ownersExceedingMembersWithSingleMemberClampsToOne() {
    // Edge case: k > M with M=1 clamps to rarity 1 (k==1 stays 5, covered above)
    assertThat(RarityCalculator.rarity(2, 1)).isEqualTo(1);
    assertThat(RarityCalculator.rarity(10, 1)).isEqualTo(1);
  }

  @Test
  void monotonicNewMemberCheck() {
    // Adding a new member should not decrease rarity for existing owners: R(2,3) <= R(2,4) <=
    // R(2,5)
    int r23 = RarityCalculator.rarity(2, 3);
    int r24 = RarityCalculator.rarity(2, 4);
    int r25 = RarityCalculator.rarity(2, 5);
    assertThat(r23).isLessThanOrEqualTo(r24);
    assertThat(r24).isLessThanOrEqualTo(r25);

    // Same for k=1: R(1,3) <= R(1,4) <= R(1,5)
    int r13 = RarityCalculator.rarity(1, 3);
    int r14 = RarityCalculator.rarity(1, 4);
    int r15 = RarityCalculator.rarity(1, 5);
    assertThat(r13).isLessThanOrEqualTo(r14);
    assertThat(r14).isLessThanOrEqualTo(r15);
  }

  @Test
  void rarityAlwaysInValidRange() {
    // For all valid inputs, rarity should be in [0, 5]
    for (int m = 1; m <= 20; m++) {
      for (int k = 0; k <= 25; k++) {
        int rarity = RarityCalculator.rarity(k, m);
        assertThat(rarity).isBetween(0, 5);
      }
    }
  }
}
