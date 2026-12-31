package ch.sprudello.scanister.achievement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.UserRepository;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(AchievementSeedIntegrationTest.SeedTestConfiguration.class)
class AchievementSeedIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  private static final Set<String> EXPECTED_RULE_TYPES =
      Set.of(
          "OWNED_COUNT",
          "FIRST_GROUP_FIND",
          "DISCOVERY_COUNT",
          "CREATED_EDITION_COUNT",
          "DISTINCT_DISCOVERED_FLAVOURS",
          "DISTINCT_OWNED_BRANDS",
          "SINGLE_BRAND_OWNED_COUNT",
          "SOLO_OWNED_COUNT",
          "DISCOVERED_EDITION_OWNERS",
          "DISCOVERY_RANK",
          "POINTS_RANK",
          "FLAVOUR_COMPLETE",
          "FLAVOUR_COMPLETE_COUNT",
          "BRAND_COMPLETE",
          "DIRECT_EAN_OWNED_COUNT",
          "FLAVOUR_MULTI_EAN_OWNED",
          "DISTINCT_FIND_COUNTRIES",
          "FINDS_WITH_PLACE_COUNT",
          "TIME_WINDOW",
          "EAN_CONTAINS",
          "EAN_CONTAINS_PALINDROME",
          "UPLOAD_DELAY_DAYS",
          "OFFLINE_DISCOVERY_WAIT_DAYS",
          "SOLE_OWNER_DAYS",
          "EXACT_TIME",
          "DISCOVERED_AGE_DAYS",
          "LONE_COUNTRY_FIND",
          "EAN_MAPPINGS_ADDED",
          "CORRECTIONS_MADE",
          "ACTIVE_MERGES_MADE",
          "EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT");

  private static final Set<String> MIN_ACTIVE_MEMBERS_CODES =
      Set.of(
          "RARE_FIND",
          "RARITY_HUNTER",
          "CROWN_JEWEL",
          "TRENDSETTER",
          "PODIUM",
          "LEADER_OF_THE_PACK",
          "DUST_COLLECTOR");

  @org.springframework.test.context.DynamicPropertySource
  static void dbProperties(org.springframework.test.context.DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class SeedTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  @Autowired private AchievementRepository repository;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private DataSource dataSource;
  @Autowired private UserRepository userRepository;
  private final ObjectMapper objectMapper = new ObjectMapper();
  @Autowired private MutableClock clock;

  @BeforeEach
  void resetSeededData() throws Exception {
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM achievements WHERE code = 'FOO_TEST'");
    // Restore the canonical 50 definitions so tests are independent of each other.
    repository.upsertAll(loadJsonDefinitions());
  }

  @Test
  void seedsFiftyAchievementsWithElevenSecrets() {
    assertThat(countAchievements()).isEqualTo(50);
    assertThat(repository.findActive()).hasSize(50);
    assertThat(repository.findActive().stream().filter(AchievementDefinition::secret)).hasSize(11);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM flyway_schema_history", Integer.class))
        .isEqualTo(19);
  }

  @Test
  void jsonContainsAllThirtyOneRuleTypesAndNoPerDayOrDrinkingRules() throws Exception {
    List<AchievementDefinition> defs = loadJsonDefinitions();
    assertThat(defs).hasSize(50);
    Set<String> ruleTypes =
        defs.stream()
            .map(AchievementDefinition::ruleType)
            .collect(java.util.stream.Collectors.toSet());
    assertThat(ruleTypes).isEqualTo(EXPECTED_RULE_TYPES);
    assertThat(ruleTypes)
        .noneMatch(t -> t.contains("DAY_COUNT") || t.contains("PER_DAY") || t.contains("DRINK"));
    for (AchievementDefinition def : defs) {
      String text = (def.description() + " " + def.ruleType()).toLowerCase(java.util.Locale.ROOT);
      assertThat(text).doesNotContain("per day").doesNotContain("drink").doesNotContain("drinking");
      assertThat(def.ruleConfig().keySet())
          .noneMatch(k ->
              k.toLowerCase(java.util.Locale.ROOT).contains("per_day")
                  || k.toLowerCase(java.util.Locale.ROOT).contains("perday"));
    }
    // sortOrder is exactly 1..50 in table order.
    assertThat(defs.stream().map(AchievementDefinition::sortOrder).toList())
        .containsExactly(
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
            25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46,
            47, 48, 49, 50);
    assertThat(defs.stream().map(AchievementDefinition::code).toList()).doesNotHaveDuplicates();
  }

  @Test
  void exactlySevenDefinitionsHaveMinActiveMembersFive() throws Exception {
    List<AchievementDefinition> withMin =
        loadJsonDefinitions().stream()
            .filter(d -> d.ruleConfig().containsKey("minActiveMembers"))
            .toList();
    assertThat(withMin).hasSize(7);
    assertThat(
            withMin.stream()
                .map(AchievementDefinition::code)
                .collect(java.util.stream.Collectors.toSet()))
        .isEqualTo(MIN_ACTIVE_MEMBERS_CODES);
    for (AchievementDefinition def : withMin) {
      assertThat(((Number) def.ruleConfig().get("minActiveMembers")).intValue()).isEqualTo(5);
    }
    // The same holds for the seeded rows read back through the repository.
    List<AchievementDefinition> seeded =
        repository.findActive().stream()
            .filter(d -> d.ruleConfig().containsKey("minActiveMembers"))
            .toList();
    assertThat(seeded).hasSize(7);
    assertThat(
            seeded.stream()
                .map(AchievementDefinition::code)
                .collect(java.util.stream.Collectors.toSet()))
        .isEqualTo(MIN_ACTIVE_MEMBERS_CODES);
  }

  @Test
  void spotChecksSecretTierIconAndSortOrder() {
    Map<String, AchievementDefinition> byCode =
        repository.findActive().stream()
            .collect(java.util.stream.Collectors.toMap(AchievementDefinition::code, d -> d));

    AchievementDefinition firstCan = byCode.get("FIRST_CAN");
    assertThat(firstCan.name()).isEqualTo("First Can");
    assertThat(firstCan.description()).isEqualTo("Own 1 edition");
    assertThat(firstCan.tier()).isEqualTo("BRONZE");
    assertThat(firstCan.icon()).isEqualTo("can");
    assertThat(firstCan.secret()).isFalse();
    assertThat(firstCan.sortOrder()).isEqualTo(1);
    assertThat(firstCan.active()).isTrue();

    AchievementDefinition threeAm = byCode.get("THREE_AM");
    assertThat(threeAm.secret()).isTrue();
    assertThat(threeAm.tier()).isEqualTo("BRONZE");
    assertThat(threeAm.icon()).isEqualTo("clock");
    assertThat(threeAm.sortOrder()).isEqualTo(40);

    AchievementDefinition leapDay = byCode.get("LEAP_DAY");
    assertThat(leapDay.secret()).isTrue();
    assertThat(leapDay.tier()).isEqualTo("GOLD");
    assertThat(leapDay.icon()).isEqualTo("calendar");
    assertThat(leapDay.sortOrder()).isEqualTo(41);

    AchievementDefinition loneFlag = byCode.get("LONE_FLAG");
    assertThat(loneFlag.secret()).isTrue();
    assertThat(loneFlag.tier()).isEqualTo("GOLD");
    assertThat(loneFlag.icon()).isEqualTo("flag");
    assertThat(loneFlag.sortOrder()).isEqualTo(50);
    assertThat(loneFlag.ruleConfig())
        .containsEntry("minMembers", 5)
        .containsEntry("minCountries", 2);

    AchievementDefinition podium = byCode.get("PODIUM");
    assertThat(podium.tier()).isEqualTo("SILVER");
    assertThat(podium.icon()).isEqualTo("podium");
    assertThat(podium.sortOrder()).isEqualTo(21);
    assertThat(podium.secret()).isFalse();
  }

  @Test
  void upsertAllIsIdempotentAndUpdatesModifiedNames() {
    List<AchievementDefinition> original = loadJsonDefinitionsUnchecked();
    AchievementDefinition first = original.get(0);
    AchievementDefinition modified =
        new AchievementDefinition(
            first.code(),
            "Renamed First Can",
            first.description(),
            first.icon(),
            first.tier(),
            first.secret(),
            first.ruleType(),
            first.ruleConfig(),
            first.active(),
            first.sortOrder());
    List<AchievementDefinition> modifiedAll = new java.util.ArrayList<>(original);
    modifiedAll.set(0, modified);

    repository.upsertAll(modifiedAll);
    assertThat(countAchievements()).isEqualTo(50);
    assertThat(
            repository.findActive().stream()
                .filter(d -> d.code().equals("FIRST_CAN"))
                .findFirst()
                .orElseThrow()
                .name())
        .isEqualTo("Renamed First Can");

    // Re-running with the original data restores the name and still keeps 50 rows.
    repository.upsertAll(original);
    assertThat(countAchievements()).isEqualTo(50);
    assertThat(
            repository.findActive().stream()
                .filter(d -> d.code().equals("FIRST_CAN"))
                .findFirst()
                .orElseThrow()
                .name())
        .isEqualTo("First Can");
  }

  @Test
  void dataOnlyAdditionIsReturnedByFindActive() {
    AchievementDefinition foo =
        new AchievementDefinition(
            "FOO_TEST",
            "Foo Test",
            "Own 1 edition",
            "can",
            "BRONZE",
            false,
            "OWNED_COUNT",
            Map.of("target", 1),
            true,
            999);
    repository.upsert(foo);
    assertThat(repository.findActive().stream().map(AchievementDefinition::code).toList())
        .contains("FOO_TEST");
    assertThat(countAchievements()).isEqualTo(51);
  }

  @Test
  void earnedInsertIsIdempotentAndDeleteByUserRemovesRows() {
    String userId = userRepository.insert("Seed Tester", "MEMBER", clock.instant());
    Instant earnedAt = Instant.parse("2026-01-02T10:00:00Z");
    try {
      assertThat(repository.insertEarnedIfAbsent(userId, "FIRST_CAN", earnedAt)).isTrue();
      assertThat(repository.insertEarnedIfAbsent(userId, "FIRST_CAN", earnedAt)).isFalse();
      assertThat(repository.findEarnedByUser(userId)).containsEntry("FIRST_CAN", earnedAt);
      repository.deleteByUserId(userId);
      assertThat(repository.findEarnedByUser(userId)).isEmpty();
    } finally {
      jdbcTemplate.update("DELETE FROM user_achievements WHERE user_id = ?", userId);
      jdbcTemplate.update("DELETE FROM users WHERE id = ?", userId);
    }
  }

  @Test
  void achievementsTableRejectsInvalidTier() throws Exception {
    SQLException ex =
        assertThrows(
            SQLException.class,
            () -> {
              try (var connection = dataSource.getConnection();
                  var statement =
                      connection.prepareStatement(
                          "INSERT INTO achievements (code, name, description, icon, tier, secret,"
                              + " rule_type, rule_config, active, sort_order) VALUES"
                              + " ('BAD_TIER', 'Bad', 'Bad', 'can', 'PLATINUM', 0, 'OWNED_COUNT',"
                              + " '{}', 1, 999)")) {
                statement.executeUpdate();
              }
            });
    assertThat(ex.getMessage()).contains("CHECK constraint failed");
    assertThat(countAchievements()).isEqualTo(50);
  }

  private int countAchievements() {
    return jdbcTemplate.queryForObject("SELECT COUNT(*) FROM achievements", Integer.class);
  }

  private List<AchievementDefinition> loadJsonDefinitions() throws Exception {
    try (InputStream input = new ClassPathResource("achievements.json").getInputStream()) {
      return objectMapper.readValue(input, new TypeReference<List<AchievementDefinition>>() {});
    }
  }

  private List<AchievementDefinition> loadJsonDefinitionsUnchecked() {
    try {
      return loadJsonDefinitions();
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-achievement-seed-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-achievement-seed-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
