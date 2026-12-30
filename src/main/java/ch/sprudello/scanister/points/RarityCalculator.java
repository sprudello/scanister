package ch.sprudello.scanister.points;

/** Rarity calculator for the points engine (E4-S1). */
public final class RarityCalculator {

  private RarityCalculator() {}

  /**
   * Computes rarity (1-5) based on how many active members own an edition.
   *
   * @param owners number of distinct active owners of the edition's canonical cluster
   * @param activeMembers total number of active members in the system
   * @return rarity value 0-5, where 5 is rarest (only one owner) and 1 is most common
   */
  public static int rarity(int owners, int activeMembers) {
    int k = Math.max(0, owners);
    int M = Math.max(0, activeMembers);

    if (k == 0 || M == 0) {
      return 0;
    }

    // Denominator zero guard: when M=1, rarity is 5 only if the single member owns it (k==1);
    // otherwise clamp to 1 for the impossible k>M case.
    if (M == 1) {
      return k == 1 ? 5 : 1;
    }

    int raw = 1 + (int) Math.floor(4.0 * (M - k) / (M - 1));
    return Math.max(1, Math.min(5, raw));
  }
}
