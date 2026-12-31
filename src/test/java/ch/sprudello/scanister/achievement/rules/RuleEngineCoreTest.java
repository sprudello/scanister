package ch.sprudello.scanister.achievement.rules;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.sprudello.scanister.achievement.AchievementDefinition;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class RuleEngineCoreTest {

  private static final Instant T0 = Instant.parse("2026-01-01T10:00:00Z");
  private static final ZoneId ZONE = ZoneId.of("Europe/Zurich");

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
              new DirectEanOwnedCountRule()));

  // --- helpers ---

  private static GroupSnapshot.Member member(String id, int hourOffset, boolean active) {
    return new GroupSnapshot.Member(id, "MEMBER", T0.plusSeconds(hourOffset * 3600L), active);
  }

  private static List<GroupSnapshot.Member> activeMembers(int count) {
    List<GroupSnapshot.Member> members = new ArrayList<>();
    for (int i = 1; i <= count; i++) {
      members.add(member("u" + i, i, true));
    }
    return members;
  }

  private static GroupSnapshot.Cluster cluster(
      String id, String flavourId, String brandId, List<String> ownerIds, String discovererId) {
    return new GroupSnapshot.Cluster(
        id,
        flavourId,
        brandId,
        Set.of(id),
        Set.of("creator"),
        Set.of(),
        Set.of(),
        ownerIds,
        discovererId,
        null,
        null);
  }

  private static GroupSnapshot.Cluster cluster(
      String id,
      String flavourId,
      String brandId,
      List<String> ownerIds,
      String discovererId,
      Set<String> createdBy,
      Set<String> ownEans,
      Set<String> flavourEans) {
    return new GroupSnapshot.Cluster(
        id,
        flavourId,
        brandId,
        Set.of(id),
        createdBy,
        ownEans,
        flavourEans,
        ownerIds,
        discovererId,
        null,
        null);
  }

  private static GroupSnapshot snapshot(
      List<GroupSnapshot.Member> members, List<GroupSnapshot.Cluster> clusters) {
    return new GroupSnapshot(
        members, clusters, List.of(), List.of(), Map.of(), Map.of(), Map.of(), Map.of(), Map.of());
  }

  private static GroupSnapshot snapshot(
      List<GroupSnapshot.Member> members,
      List<GroupSnapshot.Cluster> clusters,
      List<GroupSnapshot.FindRow> finds,
      Map<String, Integer> pointsRank,
      Map<String, Integer> discoveryRank) {
    return new GroupSnapshot(
        members,
        clusters,
        finds,
        List.of(),
        Map.of(),
        Map.of(),
        Map.of(),
        pointsRank,
        discoveryRank);
  }

  private static RuleContext context(GroupSnapshot snapshot, String userId) {
    return new RuleContext(snapshot, userId, T0, ZONE);
  }

  private static AchievementDefinition def(String ruleType, Map<String, Object> config) {
    return new AchievementDefinition(
        "CODE", "Name", "Desc", "can", "BRONZE", false, ruleType, config, true, 1);
  }

  private static GroupSnapshot.FindRow find(
      String id, String editionId, String canonicalId, String userId, Instant effective) {
    return new GroupSnapshot.FindRow(
        id, editionId, canonicalId, userId, null, effective, effective, null, null, effective);
  }

  // --- RuleConfig ---

  @Test
  void ruleConfigAccessorsAndInvalidTypes() {
    RuleConfig config = new RuleConfig(Map.of("target", 5, "name", "x", "bad", "not-a-number"));
    assertThat(config.has("target")).isTrue();
    assertThat(config.has("missing")).isFalse();
    assertThat(config.raw("target")).isEqualTo(5);
    assertThat(config.string("name")).isEqualTo("x");
    assertThat(config.intValue("target")).isEqualTo(5);
    assertThat(config.optionalInt("target")).isEqualTo(5);
    assertThat(config.optionalInt("missing")).isNull();
    assertThatThrownBy(() -> config.string("target")).isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> config.string("missing")).isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> config.intValue("name")).isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> config.intValue("missing")).isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> config.optionalInt("bad")).isInstanceOf(IllegalStateException.class);
  }

  // --- RuleEngine ---

  @Test
  void duplicateRuleTypeThrows() {
    assertThatThrownBy(() -> new RuleEngine(List.of(new OwnedCountRule(), new OwnedCountRule())))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void unknownRuleTypeReturnsFalseAndNullProgress() {
    GroupSnapshot snap = snapshot(activeMembers(2), List.of());
    assertThat(engine.isEarned(def("NO_SUCH_TYPE", Map.of("target", 1)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.progress(def("NO_SUCH_TYPE", Map.of("target", 1)), context(snap, "u1")))
        .isNull();
    assertThat(engine.supportedTypes())
        .contains("OWNED_COUNT", "SOLO_OWNED_COUNT", "BRAND_COMPLETE");
    assertThat(engine.supportedTypes()).hasSize(15);
  }

  @Test
  void progressWithNonPositiveTargetIsNull() {
    GroupSnapshot snap =
        snapshot(activeMembers(1), List.of(cluster("c1", "f1", "b1", List.of("u1"), "u1")));
    assertThat(engine.progress(def("OWNED_COUNT", Map.of("target", 0)), context(snap, "u1")))
        .isNull();
  }

  // --- 1 OWNED_COUNT ---

  @Test
  void ownedCountThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f1", "b1", List.of("u1", "u2"), "u2"),
                cluster("c3", "f2", "b2", List.of("u2"), "u2")));
    assertThat(engine.isEarned(def("OWNED_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("OWNED_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.isEarned(def("OWNED_COUNT", Map.of("target", 1)), context(snap, "u2")))
        .isTrue();
    assertThat(engine.progress(def("OWNED_COUNT", Map.of("target", 5)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 5));
  }

  // --- 2 FIRST_GROUP_FIND ---

  @Test
  void firstGroupFind() {
    List<GroupSnapshot.FindRow> finds =
        List.of(
            find("f2", "c2", "c2", "u2", T0.plusSeconds(3600)), find("f1", "c1", "c1", "u1", T0));
    GroupSnapshot snap = snapshot(activeMembers(2), List.of(), finds, Map.of(), Map.of());
    assertThat(engine.isEarned(def("FIRST_GROUP_FIND", Map.of()), context(snap, "u1"))).isTrue();
    assertThat(engine.isEarned(def("FIRST_GROUP_FIND", Map.of()), context(snap, "u2"))).isFalse();
    assertThat(engine.progress(def("FIRST_GROUP_FIND", Map.of()), context(snap, "u1"))).isNull();
    GroupSnapshot empty = snapshot(activeMembers(1), List.of());
    assertThat(engine.isEarned(def("FIRST_GROUP_FIND", Map.of()), context(empty, "u1"))).isFalse();
  }

  @Test
  void firstGroupFindUsesExplicitOverrideOverActiveClusterFallback() {
    // allFindsOnActiveClusters starts with u1, but the whole-history override says u2.
    List<GroupSnapshot.FindRow> finds = List.of(find("f1", "c1", "c1", "u1", T0));
    GroupSnapshot snap =
        GroupSnapshot.withDetails(
            activeMembers(2),
            List.of(),
            finds,
            List.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            "u2",
            Map.of());
    assertThat(snap.firstFindUserId()).isEqualTo("u2");
    assertThat(engine.isEarned(def("FIRST_GROUP_FIND", Map.of()), context(snap, "u2"))).isTrue();
    assertThat(engine.isEarned(def("FIRST_GROUP_FIND", Map.of()), context(snap, "u1"))).isFalse();
  }

  // --- 3 DISCOVERY_COUNT ---

  @Test
  void discoveryCountThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f1", "b1", List.of("u2"), "u1"),
                cluster("c3", "f2", "b2", List.of("u2"), "u2")));
    assertThat(engine.isEarned(def("DISCOVERY_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("DISCOVERY_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.progress(def("DISCOVERY_COUNT", Map.of("target", 4)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 4));
  }

  // --- 4 CREATED_EDITION_COUNT ---

  @Test
  void createdEditionCountThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1", Set.of("u1"), Set.of(), Set.of()),
                cluster(
                    "c2", "f1", "b1", List.of("u2"), "u2", Set.of("u1", "u2"), Set.of(), Set.of()),
                cluster("c3", "f2", "b2", List.of("u2"), "u2", Set.of("u2"), Set.of(), Set.of())));
    assertThat(
            engine.isEarned(def("CREATED_EDITION_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(def("CREATED_EDITION_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(def("CREATED_EDITION_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
  }

  @Test
  void createdEditionCountUsesDetailMapCountingMergedAliases() {
    // Only one cluster is visible (merged aliases collapsed), but the detail
    // map counts both editions created by u1, so target 2 is met.
    GroupSnapshot snap =
        GroupSnapshot.withDetails(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1", Set.of("u1"), Set.of(), Set.of())),
            List.of(),
            List.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            Map.of(),
            Map.of("u1", 2),
            Map.of(),
            null,
            Map.of());
    assertThat(
            engine.isEarned(def("CREATED_EDITION_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.progress(def("CREATED_EDITION_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
    // A user absent from the detail map falls back to the cluster count (0 here).
    assertThat(
            engine.progress(def("CREATED_EDITION_COUNT", Map.of("target", 1)), context(snap, "u2")))
        .isEqualTo(new RuleProgress(0, 1));
  }

  // --- 5 DISTINCT_DISCOVERED_FLAVOURS ---

  @Test
  void distinctDiscoveredFlavoursThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f1", "b1", List.of("u1"), "u1"),
                cluster("c3", "f2", "b2", List.of("u1"), "u1"),
                cluster("c4", "f3", "b2", List.of("u2"), "u2")));
    assertThat(
            engine.isEarned(
                def("DISTINCT_DISCOVERED_FLAVOURS", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("DISTINCT_DISCOVERED_FLAVOURS", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("DISTINCT_DISCOVERED_FLAVOURS", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
  }

  // --- 6 DISTINCT_OWNED_BRANDS ---

  @Test
  void distinctOwnedBrandsThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f2", "b1", List.of("u1"), "u1"),
                cluster("c3", "f3", "b2", List.of("u1"), "u1"),
                cluster("c4", "f4", "b3", List.of("u2"), "u2")));
    assertThat(
            engine.isEarned(def("DISTINCT_OWNED_BRANDS", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(def("DISTINCT_OWNED_BRANDS", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(def("DISTINCT_OWNED_BRANDS", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
  }

  // --- 7 SINGLE_BRAND_OWNED_COUNT ---

  @Test
  void singleBrandOwnedCountThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f2", "b1", List.of("u1"), "u1"),
                cluster("c3", "f3", "b2", List.of("u1"), "u1")));
    assertThat(
            engine.isEarned(
                def("SINGLE_BRAND_OWNED_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("SINGLE_BRAND_OWNED_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("SINGLE_BRAND_OWNED_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
    assertThat(
            engine.progress(
                def("SINGLE_BRAND_OWNED_COUNT", Map.of("target", 3)), context(snap, "u2")))
        .isEqualTo(new RuleProgress(0, 3));
  }

  // --- 8 SOLO_OWNED_COUNT + minActiveMembers precondition ---

  @Test
  void soloOwnedCountThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(5),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f1", "b1", List.of("u1", "u2"), "u1"),
                cluster("c3", "f2", "b2", List.of("u1"), "u2")));
    assertThat(engine.isEarned(def("SOLO_OWNED_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("SOLO_OWNED_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.progress(def("SOLO_OWNED_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
  }

  @Test
  void soloOwnedCountMinActiveMembersBlocksBelowFiveAndPassesAtFive() {
    List<GroupSnapshot.Cluster> clusters = List.of(cluster("c1", "f1", "b1", List.of("u1"), "u1"));
    Map<String, Object> config = Map.of("target", 1, "minActiveMembers", 5);
    GroupSnapshot four = snapshot(activeMembers(4), clusters);
    assertThat(engine.isEarned(def("SOLO_OWNED_COUNT", config), context(four, "u1"))).isFalse();
    assertThat(engine.progress(def("SOLO_OWNED_COUNT", config), context(four, "u1"))).isNull();
    GroupSnapshot five = snapshot(activeMembers(5), clusters);
    assertThat(engine.isEarned(def("SOLO_OWNED_COUNT", config), context(five, "u1"))).isTrue();
    assertThat(engine.progress(def("SOLO_OWNED_COUNT", config), context(five, "u1")))
        .isEqualTo(new RuleProgress(1, 1));
  }

  // --- 9 DISCOVERED_EDITION_OWNERS ---

  @Test
  void discoveredEditionOwnersThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(3),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1", "u2", "u3"), "u1"),
                cluster("c2", "f1", "b1", List.of("u1"), "u1"),
                cluster("c3", "f2", "b2", List.of("u2"), "u2")));
    assertThat(
            engine.isEarned(
                def("DISCOVERED_EDITION_OWNERS", Map.of("target", 3)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("DISCOVERED_EDITION_OWNERS", Map.of("target", 4)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("DISCOVERED_EDITION_OWNERS", Map.of("target", 4)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(3, 4));
    assertThat(
            engine.progress(
                def("DISCOVERED_EDITION_OWNERS", Map.of("target", 2)), context(snap, "u3")))
        .isEqualTo(new RuleProgress(0, 2));
  }

  // --- 10 DISCOVERY_RANK + minActiveMembers ---

  @Test
  void discoveryRankAndNullRank() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(3),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f1", "b1", List.of("u2"), "u2")),
            List.of(),
            Map.of(),
            Map.of("u1", 1, "u2", 2));
    assertThat(engine.isEarned(def("DISCOVERY_RANK", Map.of("rank", 1)), context(snap, "u1")))
        .isTrue();
    assertThat(engine.isEarned(def("DISCOVERY_RANK", Map.of("rank", 1)), context(snap, "u2")))
        .isFalse();
    assertThat(engine.isEarned(def("DISCOVERY_RANK", Map.of("rank", 2)), context(snap, "u2")))
        .isTrue();
    // u3 has no rank entry -> false.
    assertThat(engine.isEarned(def("DISCOVERY_RANK", Map.of("rank", 3)), context(snap, "u3")))
        .isFalse();
    assertThat(engine.progress(def("DISCOVERY_RANK", Map.of("rank", 1)), context(snap, "u1")))
        .isNull();
  }

  @Test
  void discoveryRankMinActiveMembersBlocksBelowFiveAndPassesAtFive() {
    Map<String, Object> config = Map.of("rank", 1, "minActiveMembers", 5);
    List<GroupSnapshot.Cluster> clusters = List.of(cluster("c1", "f1", "b1", List.of("u1"), "u1"));
    GroupSnapshot four = snapshot(activeMembers(4), clusters, List.of(), Map.of(), Map.of("u1", 1));
    assertThat(engine.isEarned(def("DISCOVERY_RANK", config), context(four, "u1"))).isFalse();
    GroupSnapshot five = snapshot(activeMembers(5), clusters, List.of(), Map.of(), Map.of("u1", 1));
    assertThat(engine.isEarned(def("DISCOVERY_RANK", config), context(five, "u1"))).isTrue();
  }

  @Test
  void rankRulesRequireActivity() {
    // Five active zero-activity members: earliest member has rank 1 in both
    // rankings but owns/discovered nothing, so neither rank rule earns.
    GroupSnapshot snap =
        snapshot(
            activeMembers(5),
            List.of(),
            List.of(),
            Map.of("u1", 1, "u2", 2, "u3", 3, "u4", 4, "u5", 5),
            Map.of("u1", 1, "u2", 2, "u3", 3, "u4", 4, "u5", 5));
    assertThat(engine.isEarned(def("POINTS_RANK", Map.of("rank", 1)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.isEarned(def("DISCOVERY_RANK", Map.of("rank", 1)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.isEarned(
                def("POINTS_RANK", Map.of("rank", 1, "minActiveMembers", 5)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.isEarned(
                def("DISCOVERY_RANK", Map.of("rank", 1, "minActiveMembers", 5)),
                context(snap, "u1")))
        .isFalse();
  }

  // --- 11 POINTS_RANK ---

  @Test
  void pointsRankAndNullRank() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(3),
            List.of(
                cluster("c1", "f1", "b1", List.of("u2"), "u2"),
                cluster("c2", "f1", "b1", List.of("u1"), "u1")),
            List.of(),
            Map.of("u2", 1, "u1", 2),
            Map.of());
    assertThat(engine.isEarned(def("POINTS_RANK", Map.of("rank", 1)), context(snap, "u2")))
        .isTrue();
    assertThat(engine.isEarned(def("POINTS_RANK", Map.of("rank", 1)), context(snap, "u1")))
        .isFalse();
    assertThat(engine.isEarned(def("POINTS_RANK", Map.of("rank", 2)), context(snap, "u1")))
        .isTrue();
    // u3 has no rank entry -> false.
    assertThat(engine.isEarned(def("POINTS_RANK", Map.of("rank", 3)), context(snap, "u3")))
        .isFalse();
  }

  // --- 12 FLAVOUR_COMPLETE ---

  @Test
  void flavourComplete() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f1", "b1", List.of("u1", "u2"), "u2"),
                cluster("c3", "f2", "b2", List.of("u2"), "u2")));
    assertThat(
            engine.isEarned(def("FLAVOUR_COMPLETE", Map.of("minEditions", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(def("FLAVOUR_COMPLETE", Map.of("minEditions", 2)), context(snap, "u2")))
        .isFalse();
    assertThat(
            engine.isEarned(def("FLAVOUR_COMPLETE", Map.of("minEditions", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(def("FLAVOUR_COMPLETE", Map.of("minEditions", 2)), context(snap, "u1")))
        .isNull();
  }

  // --- 13 FLAVOUR_COMPLETE_COUNT ---

  @Test
  void flavourCompleteCountThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f1", "b1", List.of("u1"), "u1"),
                cluster("c3", "f2", "b2", List.of("u1"), "u1"),
                cluster("c4", "f2", "b2", List.of("u1"), "u1"),
                cluster("c5", "f3", "b3", List.of("u2"), "u2"),
                cluster("c6", "f3", "b3", List.of("u1", "u2"), "u2")));
    Map<String, Object> config = Map.of("target", 2, "minEditions", 2);
    assertThat(engine.isEarned(def("FLAVOUR_COMPLETE_COUNT", config), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("FLAVOUR_COMPLETE_COUNT", Map.of("target", 3, "minEditions", 2)),
                context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("FLAVOUR_COMPLETE_COUNT", Map.of("target", 3, "minEditions", 2)),
                context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
    // minEditions 3: no flavour qualifies.
    assertThat(
            engine.progress(
                def("FLAVOUR_COMPLETE_COUNT", Map.of("target", 1, "minEditions", 3)),
                context(snap, "u1")))
        .isEqualTo(new RuleProgress(0, 1));
  }

  // --- 14 BRAND_COMPLETE ---

  @Test
  void brandComplete() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster("c1", "f1", "b1", List.of("u1"), "u1"),
                cluster("c2", "f2", "b1", List.of("u1"), "u1"),
                cluster("c3", "f3", "b1", List.of("u1"), "u1"),
                cluster("c4", "f4", "b2", List.of("u1"), "u1"),
                cluster("c5", "f5", "b2", List.of("u2"), "u2")));
    assertThat(
            engine.isEarned(def("BRAND_COMPLETE", Map.of("minEditions", 3)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(def("BRAND_COMPLETE", Map.of("minEditions", 3)), context(snap, "u2")))
        .isFalse();
    assertThat(
            engine.isEarned(def("BRAND_COMPLETE", Map.of("minEditions", 4)), context(snap, "u1")))
        .isFalse();
  }

  // --- 15 DIRECT_EAN_OWNED_COUNT ---

  @Test
  void directEanOwnedCountThresholdAndProgress() {
    GroupSnapshot snap =
        snapshot(
            activeMembers(2),
            List.of(
                cluster(
                    "c1",
                    "f1",
                    "b1",
                    List.of("u1"),
                    "u1",
                    Set.of("creator"),
                    Set.of("12345678"),
                    Set.of()),
                cluster(
                    "c2",
                    "f1",
                    "b1",
                    List.of("u1"),
                    "u1",
                    Set.of("creator"),
                    Set.of(),
                    Set.of("12345678")),
                cluster(
                    "c3",
                    "f2",
                    "b2",
                    List.of("u1"),
                    "u1",
                    Set.of("creator"),
                    Set.of("87654321"),
                    Set.of()),
                cluster(
                    "c4",
                    "f2",
                    "b2",
                    List.of("u2"),
                    "u2",
                    Set.of("creator"),
                    Set.of("11111111"),
                    Set.of())));
    assertThat(
            engine.isEarned(
                def("DIRECT_EAN_OWNED_COUNT", Map.of("target", 2)), context(snap, "u1")))
        .isTrue();
    assertThat(
            engine.isEarned(
                def("DIRECT_EAN_OWNED_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isFalse();
    assertThat(
            engine.progress(
                def("DIRECT_EAN_OWNED_COUNT", Map.of("target", 3)), context(snap, "u1")))
        .isEqualTo(new RuleProgress(2, 3));
  }
}
