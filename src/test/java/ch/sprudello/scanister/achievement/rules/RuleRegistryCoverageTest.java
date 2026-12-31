package ch.sprudello.scanister.achievement.rules;

import static org.assertj.core.api.Assertions.assertThat;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.achievement.AchievementDefinition;
import ch.sprudello.scanister.achievement.AchievementRepository;
import ch.sprudello.scanister.auth.MutableClock;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(RuleRegistryCoverageTest.RegistryTestConfiguration.class)
class RuleRegistryCoverageTest {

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

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class RegistryTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  @Autowired private RuleEngine ruleEngine;
  @Autowired private AchievementRepository repository;

  @Test
  void supportedTypesAreExactlyTheThirtyOneRuleTypes() {
    assertThat(ruleEngine.supportedTypes()).hasSize(31);
    assertThat(ruleEngine.supportedTypes()).isEqualTo(EXPECTED_RULE_TYPES);
  }

  @Test
  void everyActiveDefinitionHasASupportedRuleType() {
    List<AchievementDefinition> active = repository.findActive();
    assertThat(active).isNotEmpty();
    for (AchievementDefinition def : active) {
      assertThat(ruleEngine.supportedTypes())
          .as("ruleType %s for %s", def.ruleType(), def.code())
          .contains(def.ruleType());
    }
    Set<String> usedTypes =
        active.stream().map(AchievementDefinition::ruleType).collect(Collectors.toSet());
    assertThat(usedTypes).isEqualTo(EXPECTED_RULE_TYPES);
  }

  @Test
  void seededDefinitionsHaveFiftyActiveElevenSecretAndSevenMinActiveMembers() {
    List<AchievementDefinition> active = repository.findActive();
    assertThat(active).hasSize(50);
    assertThat(active.stream().filter(AchievementDefinition::secret)).hasSize(11);
    List<AchievementDefinition> withMin =
        active.stream().filter(d -> d.ruleConfig().containsKey("minActiveMembers")).toList();
    assertThat(withMin).hasSize(7);
    assertThat(withMin.stream().map(AchievementDefinition::code).collect(Collectors.toSet()))
        .isEqualTo(MIN_ACTIVE_MEMBERS_CODES);
    for (AchievementDefinition def : withMin) {
      assertThat(((Number) def.ruleConfig().get("minActiveMembers")).intValue()).isEqualTo(5);
    }
  }

  @Test
  void noDefinitionMentionsPerDayOrDrinkingQuantities() {
    for (AchievementDefinition def : repository.findActive()) {
      String ruleType = def.ruleType().toLowerCase(Locale.ROOT);
      assertThat(ruleType)
          .as("ruleType of %s", def.code())
          .doesNotContain("per_day")
          .doesNotContain("per-day")
          .doesNotContain("perday")
          .doesNotContain("drink")
          .doesNotContain("drinking");
      for (Map.Entry<String, Object> entry : def.ruleConfig().entrySet()) {
        String key = entry.getKey().toLowerCase(Locale.ROOT);
        String value = String.valueOf(entry.getValue()).toLowerCase(Locale.ROOT);
        assertThat(key)
            .as("ruleConfig key of %s", def.code())
            .doesNotContain("per_day")
            .doesNotContain("per-day")
            .doesNotContain("perday")
            .doesNotContain("drink")
            .doesNotContain("drinking");
        assertThat(value)
            .as("ruleConfig value of %s", def.code())
            .doesNotContain("per_day")
            .doesNotContain("per-day")
            .doesNotContain("perday")
            .doesNotContain("drink")
            .doesNotContain("drinking");
      }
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
      return Files.createTempFile("scanister-rule-registry-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-rule-registry-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
