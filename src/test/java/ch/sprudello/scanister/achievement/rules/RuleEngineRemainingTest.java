package ch.sprudello.scanister.achievement.rules;

import static org.assertj.core.api.Assertions.assertThat;

import ch.sprudello.scanister.achievement.AchievementDefinition;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class RuleEngineRemainingTest {

  private static final Instant T0 = Instant.parse("2026-01-01T10:00:00Z");
  private static final ZoneId ZURICH = ZoneId.of("Europe/Zurich");
  private static final ZoneId NEW_YORK = ZoneId.of("America/New_York");

  private final RuleEngine engine =
      new RuleEngine(
          List.of(
              new OwnedCountRule(),
              new FirstGroupFindRule(),
              new DiscoveryCountRule(),
              new CreatedEditionCountRule(),
              new DistinctDiscoveredFlavoursRule(),
              new DistinctOwnedBrandsRule(),
              new SingleBrandOwnedCountRule(),
              new SoloOwnedCountRule(),
              new DiscoveredEditionOwnersRule(),
              new DiscoveryRankRule(),
              new PointsRankRule(),
              new FlavourCompleteRule(),
              new FlavourCompleteCountRule(),
              new BrandCompleteRule(),
              new DirectEanOwnedCountRule(),
              new FlavourMultiEanOwnedRule(),
              new DistinctFindCountriesRule(),
              new FindsWithPlaceCountRule(),
              new TimeWindowRule(),
              new EanContainsRule(),
              new EanContainsPalindromeRule(),
              new UploadDelayDaysRule(),
              new OfflineDiscoveryWaitDaysRule(),
              new SoleOwnerDaysRule(),
              new ExactTimeRule(),
              new DiscoveredAgeDaysRule(),
              new LoneCountryFindRule(),
              new EanMappingsAddedRule(),
              new CorrectionsMadeRule(),
              new ActiveMergesMadeRule(),
              new ExtraPhotoOnOtherDiscoveryCountRule()));

  // --- helpers ---

  private static List<GroupSnapshot.Member> activeMembers(int count) {
    List<GroupSnapshot.Member> members = new ArrayList<>();
    for (int i = 1; i <= count; i++) {
      members.add(new GroupSnapshot.Member("u" + i, "MEMBER", T0.plusSeconds(i * 3600L), true));
    }
    return members;
  }

  private static List<GroupSnapshot.Member> membersWithInactive(
      int activeCount, int inactiveCount) {
    List<GroupSnapshot.Member> members = new ArrayList<>(activeMembers(activeCount));
    for (int i = 1; i <= inactiveCount; i++) {
      members.add(
          new GroupSnapshot.Member("inactive" + i, "MEMBER", T0.plusSeconds(1000L * i), false));
    }
    return members;
  }

  private static GroupSnapshot.Cluster cluster(
      String id, String flavourId, String brandId, List<String> ownerIds, String discovererId) {
    return cluster(id, flavourId, brandId, ownerIds, discovererId, Set.of(), null, null);
  }

  private static GroupSnapshot.Cluster cluster(
      String id,
      String flavourId,
      String brandId,
      List<String> ownerIds,
      String discovererId,
      Set<String> flavourEanCodes,
      Instant discoveredAt,
      Instant discovererReceivedAt) {
    return new GroupSnapshot.Cluster(
        id,
        flavourId,
        brandId,
        Set.of(id),
        Set.of("creator"),
        Set.of(),
        flavourEanCodes,
        ownerIds,
        discovererId,
        discoveredAt,
        discovererReceivedAt);
  }

  private static GroupSnapshot snapshot(
      List<GroupSnapshot.Member> members, List<GroupSnapshot.Cluster> clusters) {
    return new GroupSnapshot(
        members, clusters, List.of(), List.of(), Map.of(), Map.of(), Map.of(), Map.of(), Map.of());
  }

  private static GroupSnapshot snapshot(
      List<GroupSnapshot.Member> members,
      List<GroupSnapshot.Cluster> clusters,
      List<GroupSnapshot.FindRow> finds) {
    return new GroupSnapshot(
        members, clusters, finds, List.of(), Map.of(), Map.of(), Map.of(), Map.of(), Map.of());
  }

  private static GroupSnapshot snapshot(
      List<GroupSnapshot.Member> members,
      List<GroupSnapshot.Cluster> clusters,
      List<GroupSnapshot.FindRow> finds,
      List<GroupSnapshot.PhotoRow> photos,
      Map<String, Integer> eanMappings,
      Map<String, Integer> corrections,
      Map<String, Integer> merges) {
    return new GroupSnapshot(
        members, clusters, finds, photos, eanMappings, corrections, merges, Map.of(), Map.of());
  }

  private static GroupSnapshot detailedSnapshot(
      List<GroupSnapshot.Member> members,
      List<GroupSnapshot.Cluster> clusters,
      List<GroupSnapshot.FindRow> finds,
      Map<String, Set<String>> clusterEanCodes,
      Map<String, Instant> inactiveAtByUser) {
    return new GroupSnapshot(
        members,
        clusters,
        finds,
        List.of(),
        Map.of(),
        Map.of(),
        Map.of(),
        Map.of(),
        Map.of(),
        Map.of(),
        clusterEanCodes,
        null,
        inactiveAtByUser);
  }

  private static RuleContext context(GroupSnapshot snapshot, String userId) {
    return new RuleContext(snapshot, userId, T0, ZURICH);
  }

  private static RuleContext context(
      GroupSnapshot snapshot, String userId, Instant now, ZoneId zone) {
    return new RuleContext(snapshot, userId, now, zone);
  }

  private static AchievementDefinition def(String ruleType, Map<String, Object> config) {
    return new AchievementDefinition(
        "CODE", "Name", "Desc", "can", "BRONZE", false, ruleType, config, true, 1);
  }

  private static GroupSnapshot.FindRow find(
      String id, String canonicalId, String userId, Instant effective) {
    return new GroupSnapshot.FindRow(
        id, canonicalId, canonicalId, userId, null, effective, effective, null, null, effective);
  }

  private static GroupSnapshot.FindRow find(
      String id,
      String canonicalId,
      String userId,
      Instant effective,
      Instant received,
      String placeText,
      String placeCountry) {
    return new GroupSnapshot.FindRow(
        id,
        canonicalId,
        canonicalId,
        userId,
        null,
        effective,
        received,
        placeText,
        placeCountry,
        effective);
  }

  // --- 16 FLAVOUR_MULTI_EAN_OWNED ---

  @Test
  void flavourMultiEanOwnedThreshold() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster(
                    "c1", "f1", "b1", List.of("u1"), "u1", Set.of("111", "222", "333"), null, null),
                cluster("c2", "f1", "b1", List.of("u1"), "u1", Set.of("111", "222"), null, null),
                cluster(
                    "c3",
                    "f2",
                    "b2",
                    List.of("u2"),
                    "u2",
                    Set.of("111", "222", "333", "444"),
                    null,
                    null)));
    assertThat(
            engine.isEarned(
                def("FLAVOUR_MULTI_EAN_OWNED", Map.of("minEans", 3)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("FLAVOUR_MULTI_EAN_OWNED", Map.of("minEans", 4)), context(snap, "u1")))
        .isFalse();
    // u2 owns c3 with 4 EANs.
    assertThat(
            engine.isEarned(
                def("FLAVOUR_MULTI_EAN_OWNED", Map.of("minEans", 4)), context(snap, "u2")))
        .isTrue();
    assertThat(
            engine.progress(
                def("FLAVOUR_MULTI_EAN_OWNED", Map.of("minEans", 3)), context(snap, "u1")))
        .isNull();
  }

  // --- 17 DISTINCT_FIND_COUNTRIES ---

  @Test
  void distinctFindCountriesThresholdAndProgress() {
    List<GroupSnapshot.FindRow> finds =
        List.of(
            find("f1", "c1", "u1", T0, T0, null, "CH"),
            find("f2", "c2", "u1", T0, T0, null, "DE"),
            find("f3", "c3", "u1", T0, T0, null, "CH"),
            find("f4", "c4", "u1", T0, T0, null, "  "),
            find("f5", "c5", "u1", T0, T0, null, null),
            find("f6", "c6", "u2", T0, T0, null, "FR"));
    GroupSnapshot snap = snapshot(activeMembers(2), List.of(), finds);
    assertThat(
            engine.isEarned(
                def("DISTINCT_FIND_COUNTRIES", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("DISTINCT_FIND_COUNTRIES", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("DISTINCT_FIND_COUNTRIES", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
    assertThat(
            engine.progress(
                def("DISTINCT_FIND_COUNTRIES", Map.of("target", 2)), context(snap, "u2")))
        .isEqualTo(new RuleProgress(1, 2));
  }

  // --- 18 FINDS_WITH_PLACE_COUNT ---

  @Test
  void findsWithPlaceCountThresholdAndProgress() {
    List<GroupSnapshot.FindRow> finds =
        List.of(
            find("f1", "c1", "u1", T0, T0, "Bern", null),
            find("f2", "c2", "u1", T0, T0, "  ", null),
            find("f3", "c3", "u1", T0, T0, null, null),
            find("f4", "c4", "u1", T0, T0, "Zurich", null),
            find("f5", "c5", "u2", T0, T0, "Geneva", null));
    GroupSnapshot snap = snapshot(activeMembers(2), List.of(), finds);
    assertThat(
            engine.isEarned(
                def("FINDS_WITH_PLACE_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("FINDS_WITH_PLACE_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("FINDS_WITH_PLACE_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
  }

  // --- 19 TIME_WINDOW ---

  @Test
  void timeWindowEndMinuteInclusiveZurich() {
    Map<String, Object> config = Map.of("startTime", "05:00", "endTime", "07:59");
    // 04:59:59Z = 05:59:59 Zurich (CET, UTC+1) -> inside.
    GroupSnapshot inside =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T04:59:59Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(inside, "u1"))).isTrue();
    // 06:59:59Z = 07:59:59 Zurich -> end minute inclusive.
    GroupSnapshot endMinute =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T06:59:59Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(endMinute, "u1"))).isTrue();
    // 07:00:00Z = 08:00 Zurich -> outside.
    GroupSnapshot after =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T07:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(after, "u1"))).isFalse();
    // 04:00:00Z = 05:00 Zurich -> start inclusive.
    GroupSnapshot start =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T04:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(start, "u1"))).isTrue();
    // 03:59:59Z = 04:59:59 Zurich -> before start.
    GroupSnapshot before =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T03:59:59Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(before, "u1"))).isFalse();
  }

  @Test
  void timeWindowUsesContextZoneNewYork() {
    Map<String, Object> config = Map.of("startTime", "05:00", "endTime", "07:59");
    // 10:00Z = 05:00 New York (EST, UTC-5) but 11:00 Zurich.
    GroupSnapshot snap =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T10:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(snap, "u1", T0, NEW_YORK)))
        .isTrue();
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(snap, "u1", T0, ZURICH)))
        .isFalse();
    // 12:59:59Z = 07:59:59 New York -> inside; 13:00Z = 08:00 -> outside.
    GroupSnapshot endNy =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T12:59:59Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(endNy, "u1", T0, NEW_YORK)))
        .isTrue();
    GroupSnapshot afterNy =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T13:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", config), context(afterNy, "u1", T0, NEW_YORK)))
        .isFalse();
  }

  @Test
  void timeWindowLeapDayAndNewYear() {
    Map<String, Object> leap = Map.of("month", 2, "day", 29);
    GroupSnapshot leapDay =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2024-02-29T12:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", leap), context(leapDay, "u1"))).isTrue();
    GroupSnapshot feb28 =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2024-02-28T12:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", leap), context(feb28, "u1"))).isFalse();
    GroupSnapshot mar1 =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2024-03-01T12:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", leap), context(mar1, "u1"))).isFalse();
    // 04:00Z on 29 Feb = 23:00 on 28 Feb in New York -> not leap day there.
    GroupSnapshot earlyUtc =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2024-02-29T04:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", leap), context(earlyUtc, "u1", T0, NEW_YORK)))
        .isFalse();
    assertThat(engine.isEarned(def("TIME_WINDOW", leap), context(earlyUtc, "u1", T0, ZURICH)))
        .isTrue();

    Map<String, Object> newYear = Map.of("month", 1, "day", 1);
    GroupSnapshot jan1 =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-01T00:30:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", newYear), context(jan1, "u1"))).isTrue();
    // 23:30Z on 31 Dec = 00:30 on 1 Jan in Zurich (midnight boundary), 18:30 on 31 Dec in NY.
    GroupSnapshot boundary =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2025-12-31T23:30:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", newYear), context(boundary, "u1", T0, ZURICH)))
        .isTrue();
    assertThat(engine.isEarned(def("TIME_WINDOW", newYear), context(boundary, "u1", T0, NEW_YORK)))
        .isFalse();
    GroupSnapshot dec31 =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2025-12-31T12:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", newYear), context(dec31, "u1"))).isFalse();
  }

  @Test
  void timeWindowCombinedDateAndTimeMustBothMatchAndEmptyConfigIsFalse() {
    Map<String, Object> combined =
        Map.of("month", 2, "day", 29, "startTime", "05:00", "endTime", "07:59");
    GroupSnapshot both =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2024-02-29T05:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", combined), context(both, "u1"))).isTrue();
    GroupSnapshot wrongTime =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2024-02-29T12:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", combined), context(wrongTime, "u1"))).isFalse();
    GroupSnapshot wrongDate =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2024-03-01T05:00:00Z"))));
    assertThat(engine.isEarned(def("TIME_WINDOW", combined), context(wrongDate, "u1"))).isFalse();
    assertThat(engine.isEarned(def("TIME_WINDOW", Map.of()), context(both, "u1"))).isFalse();
  }

  // --- 20 EAN_CONTAINS ---

  @Test
  void eanContains() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster(
                    "c1", "f1", "b1", List.of("u1"), "u1", Set.of("123777456", "111"), null, null),
                cluster("c2", "f1", "b1", List.of("u2"), "u2", Set.of("111222"), null, null)),
            List.of(find("f1", "c1", "u1", T0), find("f2", "c2", "u2", T0)));
    assertThat(engine.isEarned(def("EAN_CONTAINS", Map.of("digits", "777")), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("EAN_CONTAINS", Map.of("digits", "777")), context(snap, "u2")))
        .isFalse();
    assertThat(engine.isEarned(def("EAN_CONTAINS", Map.of("digits", "999")), context(snap, "u1")))
        .isFalse();
    assertThat(engine.isEarned(def("EAN_CONTAINS", Map.of("digits", "222")), context(snap, "u2")))
        .isTrue();
  }

  @Test
  void eanContainsUsesClusterEanScopeNotSiblingEditionCodes() {
    // Cluster cB's flavourEanCodes contains sibling edition A's code 777, but
    // the cluster-scoped map only has B's own 111 and flavour-targeted 555.
    GroupSnapshot snap =
        detailedSnapshot(
            activeMembers(2),
            List.of(
                cluster(
                    "cB",
                    "f1",
                    "b1",
                    List.of("u1"),
                    "u1",
                    Set.of("777", "111", "555"),
                    null,
                    null)),
            List.of(find("f1", "cB", "u1", T0)),
            Map.of("cB", Set.of("111", "555")),
            Map.of());
    assertThat(engine.isEarned(def("EAN_CONTAINS", Map.of("digits", "777")), context(snap, "u1")))
        .isFalse();
    assertThat(engine.isEarned(def("EAN_CONTAINS", Map.of("digits", "111")), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("EAN_CONTAINS", Map.of("digits", "555")), context(snap, "u1")))
        .isTrue();
    // Palindrome scope: 12321 is only in flavourEanCodes, not in the scoped map.
    GroupSnapshot palindromeSnap =
        detailedSnapshot(
            activeMembers(1),
            List.of(
                cluster("cB", "f1", "b1", List.of("u1"), "u1", Set.of("12321", "111"), null, null)),
            List.of(find("f1", "cB", "u1", T0)),
            Map.of("cB", Set.of("111")),
            Map.of());
    assertThat(
            engine.isEarned(
                def("EAN_CONTAINS_PALINDROME", Map.of("minLength", 5)),
                context(palindromeSnap, "u1")))
        .isFalse();
  }

  // --- 21 EAN_CONTAINS_PALINDROME ---

  @Test
  void eanContainsPalindrome() {
    assertThat(
            engine.isEarned(
                def("EAN_CONTAINS_PALINDROME", Map.of("minLength", 5)),
                context(
                    snapshot(
                        activeMembers(1),
                        List.of(
                            cluster(
                                "c1",
                                "f1",
                                "b1",
                                List.of("u1"),
                                "u1",
                                Set.of("12321"),
                                null,
                                null)),
                        List.of(find("f1", "c1", "u1", T0))),
                    "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("EAN_CONTAINS_PALINDROME", Map.of("minLength", 5)),
                context(
                    snapshot(
                        activeMembers(1),
                        List.of(
                            cluster(
                                "c1", "f1", "b1", List.of("u1"), "u1", Set.of("1234"), null, null)),
                        List.of(find("f1", "c1", "u1", T0))),
                    "u1")))
        .isFalse();
    assertThat(
            engine.isEarned(
                def("EAN_CONTAINS_PALINDROME", Map.of("minLength", 5)),
                context(
                    snapshot(
                        activeMembers(1),
                        List.of(
                            cluster(
                                "c1",
                                "f1",
                                "b1",
                                List.of("u1"),
                                "u1",
                                Set.of("123454321"),
                                null,
                                null)),
                        List.of(find("f1", "c1", "u1", T0))),
                    "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("EAN_CONTAINS_PALINDROME", Map.of("minLength", 5)),
                context(
                    snapshot(
                        activeMembers(1),
                        List.of(
                            cluster(
                                "c1", "f1", "b1", List.of("u1"), "u1", Set.of("1111"), null, null)),
                        List.of(find("f1", "c1", "u1", T0))),
                    "u1")))
        .isFalse();
    // Embedded palindrome inside a longer code.
    assertThat(
            engine.isEarned(
                def("EAN_CONTAINS_PALINDROME", Map.of("minLength", 5)),
                context(
                    snapshot(
                        activeMembers(1),
                        List.of(
                            cluster(
                                "c1",
                                "f1",
                                "b1",
                                List.of("u1"),
                                "u1",
                                Set.of("991232199"),
                                null,
                                null)),
                        List.of(find("f1", "c1", "u1", T0))),
                    "u1")))
        .isTrue();
    // 11111 is a palindrome of length 5.
    assertThat(
            engine.isEarned(
                def("EAN_CONTAINS_PALINDROME", Map.of("minLength", 5)),
                context(
                    snapshot(
                        activeMembers(1),
                        List.of(
                            cluster(
                                "c1",
                                "f1",
                                "b1",
                                List.of("u1"),
                                "u1",
                                Set.of("11111"),
                                null,
                                null)),
                        List.of(find("f1", "c1", "u1", T0))),
                    "u1")))
        .isTrue();
  }

  // --- 22 UPLOAD_DELAY_DAYS ---

  @Test
  void uploadDelayDaysExactlyThreeDays() {
    Instant effective = Instant.parse("2026-01-01T10:00:00Z");
    GroupSnapshot exactly =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(
                find(
                    "f1",
                    "c1",
                    "u1",
                    effective,
                    effective.plusSeconds(3L * 24 * 3600),
                    null,
                    null)));
    assertThat(engine.isEarned(def("UPLOAD_DELAY_DAYS", Map.of("days", 3)), context(exactly, "u1")))
        .isTrue();
    GroupSnapshot justUnder =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(
                find(
                    "f1",
                    "c1",
                    "u1",
                    effective,
                    effective.plusSeconds(3L * 24 * 3600 - 1),
                    null,
                    null)));
    assertThat(
            engine.isEarned(def("UPLOAD_DELAY_DAYS", Map.of("days", 3)), context(justUnder, "u1")))
        .isFalse();
    GroupSnapshot twoDays =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(
                find(
                    "f1",
                    "c1",
                    "u1",
                    effective,
                    effective.plusSeconds(2L * 24 * 3600),
                    null,
                    null)));
    assertThat(engine.isEarned(def("UPLOAD_DELAY_DAYS", Map.of("days", 3)), context(twoDays, "u1")))
        .isFalse();
    assertThat(engine.isEarned(def("UPLOAD_DELAY_DAYS", Map.of("days", 2)), context(twoDays, "u1")))
        .isTrue();
  }

  // --- 23 OFFLINE_DISCOVERY_WAIT_DAYS ---

  @Test
  void offlineDiscoveryWaitDaysUsesDiscovererReceivedAt() {
    Instant discovered = Instant.parse("2026-01-01T10:00:00Z");
    GroupSnapshot exactly =
        snapshot(
            activeMembers(2),
            List.of(
                cluster(
                    "c1",
                    "f1",
                    "b1",
                    List.of("u1"),
                    "u1",
                    Set.of(),
                    discovered,
                    discovered.plusSeconds(7L * 24 * 3600))));
    assertThat(
            engine.isEarned(
                def("OFFLINE_DISCOVERY_WAIT_DAYS", Map.of("days", 7)), context(exactly, "u1")))
        .isTrue();
    GroupSnapshot justUnder =
        snapshot(
            activeMembers(2),
            List.of(
                cluster(
                    "c1",
                    "f1",
                    "b1",
                    List.of("u1"),
                    "u1",
                    Set.of(),
                    discovered,
                    discovered.plusSeconds(7L * 24 * 3600 - 1))));
    assertThat(
            engine.isEarned(
                def("OFFLINE_DISCOVERY_WAIT_DAYS", Map.of("days", 7)), context(justUnder, "u1")))
        .isFalse();
    // Not the discoverer.
    assertThat(
            engine.isEarned(
                def("OFFLINE_DISCOVERY_WAIT_DAYS", Map.of("days", 7)), context(exactly, "u2")))
        .isFalse();
    // Null discovererReceivedAt.
    GroupSnapshot nullReceived =
        snapshot(
            activeMembers(2),
            List.of(cluster("c1", "f1", "b1", List.of("u1"), "u1", Set.of(), discovered, null)));
    assertThat(
            engine.isEarned(
                def("OFFLINE_DISCOVERY_WAIT_DAYS", Map.of("days", 7)), context(nullReceived, "u1")))
        .isFalse();
  }

  // --- 24 SOLE_OWNER_DAYS ---

  @Test
  void soleOwnerDaysRequiresSoleOwnerAndElapsedTime() {
    Instant first = Instant.parse("2026-01-01T10:00:00Z");
    List<GroupSnapshot.FindRow> finds =
        List.of(
            find("f1", "c1", "u1", first),
            find("f2", "c1", "u1", first.plusSeconds(9L * 24 * 3600)),
            find("f3", "c2", "u1", first));
    GroupSnapshot snap =
        snapshot(
            activeMembers(5),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f2", "b2", List.of("u1", "u2"), "u1")),
            finds);
    // Earliest find on c1 is `first`; now exactly 30 days later -> earned.
    assertThat(
            engine.isEarned(
                def("SOLE_OWNER_DAYS", Map.of("days", 30)),
                context(snap, "u1", first.plusSeconds(30L * 24 * 3600), ZURICH)))
        .isTrue();
    // 29 days -> not yet.
    assertThat(
            engine.isEarned(
                def("SOLE_OWNER_DAYS", Map.of("days", 30)),
                context(snap, "u1", first.plusSeconds(29L * 24 * 3600), ZURICH)))
        .isFalse();
    // Only the shared cluster c2 (ownerIds size 2) would be long enough for u1 if sole
    // ownership were ignored; with only c2 present it must not earn.
    GroupSnapshot sharedOnly =
        snapshot(
            activeMembers(5),
            List.of(cluster("c2", "f2", "b2", List.of("u1", "u2"), "u1")),
            List.of(find("f3", "c2", "u1", first)));
    assertThat(
            engine.isEarned(
                def("SOLE_OWNER_DAYS", Map.of("days", 30)),
                context(sharedOnly, "u1", first.plusSeconds(60L * 24 * 3600), ZURICH)))
        .isFalse();
  }

  @Test
  void soleOwnerDaysMinActiveMembersPreconditionBlocksBelowFive() {
    Instant first = Instant.parse("2026-01-01T10:00:00Z");
    List<GroupSnapshot.Cluster> clusters = List.of(cluster("c1", "f1", "b1", List.of("u1"), "u1"));
    List<GroupSnapshot.FindRow> finds = List.of(find("f1", "c1", "u1", first));
    Map<String, Object> config = Map.of("days", 30, "minActiveMembers", 5);
    Instant now = first.plusSeconds(30L * 24 * 3600);
    GroupSnapshot four = snapshot(activeMembers(4), clusters, finds);
    assertThat(engine.isEarned(def("SOLE_OWNER_DAYS", config), context(four, "u1", now, ZURICH)))
        .isFalse();
    GroupSnapshot five = snapshot(activeMembers(5), clusters, finds);
    assertThat(engine.isEarned(def("SOLE_OWNER_DAYS", config), context(five, "u1", now, ZURICH)))
        .isTrue();
  }

  @Test
  void soleOwnerDaysWaitsForInactiveCoOwner() {
    Instant first = Instant.parse("2026-01-01T10:00:00Z");
    Instant now = first.plusSeconds(30L * 24 * 3600);
    // u1 is the only active owner; u2 (inactive) found the same cluster a day
    // after u1 and was disabled 5 days before `now`. Sole ownership only
    // starts at the later of u2's find and u2's inactivation (now - 5 days).
    List<GroupSnapshot.Member> members =
        List.of(
            new GroupSnapshot.Member("u1", "MEMBER", T0, true),
            new GroupSnapshot.Member("u2", "MEMBER", T0, false),
            new GroupSnapshot.Member("u3", "MEMBER", T0, true),
            new GroupSnapshot.Member("u4", "MEMBER", T0, true),
            new GroupSnapshot.Member("u5", "MEMBER", T0, true));
    GroupSnapshot snap =
        detailedSnapshot(
            members,
            List.of(cluster("c1", "f1", "b1", List.of("u1"), "u1")),
            List.of(
                find("f1", "c1", "u1", first),
                find("f2", "c1", "u2", first.plusSeconds(24 * 3600L))),
            Map.of(),
            Map.of("u2", now.minusSeconds(5L * 24 * 3600)));
    assertThat(
            engine.isEarned(
                def("SOLE_OWNER_DAYS", Map.of("days", 30)), context(snap, "u1", now, ZURICH)))
        .isFalse();
    // 26 more days: now is 31 days after u2's inactivation, so 30 days of
    // sole ownership have elapsed.
    assertThat(
            engine.isEarned(
                def("SOLE_OWNER_DAYS", Map.of("days", 30)),
                context(snap, "u1", now.plusSeconds(26L * 24 * 3600), ZURICH)))
        .isTrue();
    // An active co-owner find blocks the cluster entirely.
    GroupSnapshot activeCoOwner =
        detailedSnapshot(
            activeMembers(5),
            List.of(cluster("c1", "f1", "b1", List.of("u1"), "u1")),
            List.of(
                find("f1", "c1", "u1", first),
                find("f2", "c1", "u2", first.plusSeconds(24 * 3600L))),
            Map.of(),
            Map.of());
    assertThat(
            engine.isEarned(
                def("SOLE_OWNER_DAYS", Map.of("days", 30)),
                context(activeCoOwner, "u1", first.plusSeconds(90L * 24 * 3600), ZURICH)))
        .isFalse();
  }

  // --- 25 EXACT_TIME ---

  @Test
  void exactTimeMatchesMinuteNotNextMinute() {
    Map<String, Object> config = Map.of("time", "12:34");
    // 11:34:45Z = 12:34:45 Zurich -> matches.
    GroupSnapshot match =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T11:34:45Z"))));
    assertThat(engine.isEarned(def("EXACT_TIME", config), context(match, "u1"))).isTrue();
    // 11:35:00Z = 12:35 Zurich -> no.
    GroupSnapshot nextMinute =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T11:35:00Z"))));
    assertThat(engine.isEarned(def("EXACT_TIME", config), context(nextMinute, "u1"))).isFalse();
    // 17:34:xxZ = 12:34 New York, 18:34 Zurich.
    GroupSnapshot ny =
        snapshot(
            activeMembers(1),
            List.of(),
            List.of(find("f1", "c1", "u1", Instant.parse("2026-01-15T17:34:30Z"))));
    assertThat(engine.isEarned(def("EXACT_TIME", config), context(ny, "u1", T0, NEW_YORK)))
        .isTrue();
    assertThat(engine.isEarned(def("EXACT_TIME", config), context(ny, "u1", T0, ZURICH))).isFalse();
  }

  // --- 26 DISCOVERED_AGE_DAYS ---

  @Test
  void discoveredAgeDaysThreshold() {
    Instant discovered = Instant.parse("2025-01-01T10:00:00Z");
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u2", Set.of(), discovered, discovered),
                cluster("c2", "f2", "b2", List.of("u1"), "u1", Set.of(), null, null)),
            List.of(
                find("f1", "c1", "u1", Instant.parse("2026-01-01T10:00:00Z")),
                find("f2", "c2", "u1", Instant.parse("2026-06-01T10:00:00Z"))));
    // Exactly 365 days after discovery.
    assertThat(
            engine.isEarned(def("DISCOVERED_AGE_DAYS", Map.of("days", 365)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(def("DISCOVERED_AGE_DAYS", Map.of("days", 366)), context(snap, "u1")))
        .isFalse();
    GroupSnapshot justUnder =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u2", Set.of(), discovered, discovered)),
            List.of(find("f1", "c1", "u1", Instant.parse("2025-12-31T10:00:00Z"))));
    assertThat(
            engine.isEarned(
                def("DISCOVERED_AGE_DAYS", Map.of("days", 365)), context(justUnder, "u1")))
        .isFalse();
  }

  // --- 27 LONE_COUNTRY_FIND ---

  @Test
  void loneCountryFind() {
    Map<String, Object> config = Map.of("minMembers", 5, "minCountries", 2);
    List<GroupSnapshot.FindRow> finds =
        List.of(
            find("f1", "c1", "u1", T0, T0, null, "CH"), find("f2", "c2", "u2", T0, T0, null, "DE"));
    GroupSnapshot snap = snapshot(activeMembers(5), List.of(), finds);
    assertThat(engine.isEarned(def("LONE_COUNTRY_FIND", config), context(snap, "u1"))).isTrue();
    assertThat(engine.isEarned(def("LONE_COUNTRY_FIND", config), context(snap, "u2"))).isTrue();
    // Another member also from CH -> u1 no longer lone (u2 still lone via DE).
    GroupSnapshot shared =
        snapshot(
            activeMembers(5),
            List.of(),
            List.of(
                find("f1", "c1", "u1", T0, T0, null, "CH"),
                find("f2", "c2", "u2", T0, T0, null, "DE"),
                find("f3", "c3", "u3", T0, T0, null, "CH")));
    assertThat(engine.isEarned(def("LONE_COUNTRY_FIND", config), context(shared, "u1"))).isFalse();
    assertThat(engine.isEarned(def("LONE_COUNTRY_FIND", config), context(shared, "u2"))).isTrue();
    // Below minMembers.
    GroupSnapshot four = snapshot(activeMembers(4), List.of(), finds);
    assertThat(engine.isEarned(def("LONE_COUNTRY_FIND", config), context(four, "u1"))).isFalse();
    // Below minCountries: only CH present.
    GroupSnapshot oneCountry =
        snapshot(activeMembers(5), List.of(), List.of(find("f1", "c1", "u1", T0, T0, null, "CH")));
    assertThat(engine.isEarned(def("LONE_COUNTRY_FIND", config), context(oneCountry, "u1")))
        .isFalse();
    // An inactive member's find does not block lone status.
    GroupSnapshot inactiveOther =
        snapshot(
            membersWithInactive(5, 1),
            List.of(),
            List.of(
                find("f1", "c1", "u1", T0, T0, null, "CH"),
                find("f2", "c2", "u2", T0, T0, null, "DE"),
                find("f3", "c3", "inactive1", T0, T0, null, "CH")));
    assertThat(engine.isEarned(def("LONE_COUNTRY_FIND", config), context(inactiveOther, "u1")))
        .isTrue();
  }

  // --- 28 EAN_MAPPINGS_ADDED ---

  @Test
  void eanMappingsAddedThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2), List.of(), List.of(), List.of(), Map.of("u1", 5), Map.of(), Map.of());
    assertThat(engine.isEarned(def("EAN_MAPPINGS_ADDED", Map.of("target", 5)), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("EAN_MAPPINGS_ADDED", Map.of("target", 6)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.progress(def("EAN_MAPPINGS_ADDED", Map.of("target", 6)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(5, 6));
    assertThat(engine.progress(def("EAN_MAPPINGS_ADDED", Map.of("target", 1)), context(snap, "u2")))
        .isEqualTo(new RuleProgress(0, 1));
  }

  // --- 29 CORRECTIONS_MADE ---

  @Test
  void correctionsMadeThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2), List.of(), List.of(), List.of(), Map.of(), Map.of("u1", 3), Map.of());
    assertThat(engine.isEarned(def("CORRECTIONS_MADE", Map.of("target", 3)), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("CORRECTIONS_MADE", Map.of("target", 4)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.progress(def("CORRECTIONS_MADE", Map.of("target", 4)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(3, 4));
    assertThat(engine.progress(def("CORRECTIONS_MADE", Map.of("target", 1)), context(snap, "u2")))
        .isEqualTo(new RuleProgress(0, 1));
  }

  // --- 30 ACTIVE_MERGES_MADE ---

  @Test
  void activeMergesMadeThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2), List.of(), List.of(), List.of(), Map.of(), Map.of(), Map.of("u1", 1));
    assertThat(engine.isEarned(def("ACTIVE_MERGES_MADE", Map.of("target", 1)), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("ACTIVE_MERGES_MADE", Map.of("target", 2)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.progress(def("ACTIVE_MERGES_MADE", Map.of("target", 2)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(1, 2));
    assertThat(engine.progress(def("ACTIVE_MERGES_MADE", Map.of("target", 1)), context(snap, "u2")))
        .isEqualTo(new RuleProgress(0, 1));
  }

  // --- 31 EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT ---

  @Test
  void extraPhotoOnOtherDiscoveryExcludesOwnAndNullDiscoverer() {
    List<GroupSnapshot.PhotoRow> photos =
        List.of(
            new GroupSnapshot.PhotoRow("p1", "c1", "c1", "u1"),
            new GroupSnapshot.PhotoRow("p2", "c1", "c1", "u1"),
            new GroupSnapshot.PhotoRow("p3", "c2", "c2", "u1"),
            new GroupSnapshot.PhotoRow("p4", "c3", "c3", "u1"),
            new GroupSnapshot.PhotoRow("p5", "c4", "c4", "u1"),
            new GroupSnapshot.PhotoRow("p6", "c1", "c1", "u2"));
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u2"), "u2"),
                cluster("c2", "f2", "b2", List.of("u1"), "u1"),
                cluster("c3", "f3", "b3", List.of("u1"), null),
                cluster("c4", "f4", "b4", List.of("u2"), "u2")),
            List.of(),
            photos,
            Map.of(),
            Map.of(),
            Map.of());
    // Only c1 and c4 count (distinct canonicalIds, discoverer other than u1);
    // c2 is u1's own discovery, c3 has null discoverer, duplicate p2 counts once.
    assertThat(
            engine.isEarned(
                def("EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT", Map.of("target", 2)),
                context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT", Map.of("target", 3)),
                context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT", Map.of("target", 3)),
                context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
    // u2 has one photo on c1, discovered by u2 itself -> 0.
    assertThat(
            engine.progress(
                def("EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT", Map.of("target", 1)),
                context(snap, "u2")))
        .isEqualTo(new RuleProgress(0, 1));
  }
}
