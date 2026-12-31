package ch.sprudello.scanister.achievement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(AchievementPersistenceIntegrationTest.PersistenceTestConfiguration.class)
class AchievementPersistenceIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class PersistenceTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  private MockMvc mockMvc;
  @Autowired private WebApplicationContext webApplicationContext;
  @Autowired private RequestLoggingFilter requestLoggingFilter;
  @Autowired private AuthFilter authFilter;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private MutableClock clock;
  @Autowired private UserRepository userRepository;
  @Autowired private SessionService sessionService;
  @Autowired private AchievementRepository achievementRepository;
  @Autowired private AchievementService achievementService;

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;

  @BeforeEach
  void setUp() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM achievements WHERE code IN ('SECRET_TEST', 'PERSIST_TWO')");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM users");

    clock.set(START);

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void earnedRowsSurviveMergeThenUndoWithEarnedAtUnchanged() throws Exception {
    String brandId = createBrand(aliceCookie, "Merge Persist Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionA = createEdition(aliceCookie, flavourId, "Edition A");
    String editionB = createEdition(aliceCookie, flavourId, "Edition B");
    createFindViaApi(aliceCookie, editionA, insertPhoto(editionA, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, editionB, insertPhoto(editionB, bobId), "2026-01-01T09:15:00Z");
    getMe(aliceCookie);
    Map<String, String> before = earnedRows(aliceId);
    assertThat(before).containsKey("FIRST_CAN");
    String firstCanEarnedAt = before.get("FIRST_CAN");

    // Advance so any re-insert would carry a different earned_at.
    clock.advance(Duration.ofHours(1));

    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionA + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionB + "\"}"))
        .andExpect(status().isOk());
    // A merge may legitimately earn new achievements (e.g. TIDIER), but every
    // pre-existing row must survive with its original earned_at.
    Map<String, String> afterMerge = earnedRows(aliceId);
    assertPreserved(before, afterMerge);
    // TIDIER (ACTIVE_MERGES_MADE, target 1) qualifies for the merging user.
    assertThat(afterMerge).containsKey("TIDIER");
    assertThat(earnedAt(aliceId, "FIRST_CAN")).isEqualTo(firstCanEarnedAt);
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);

    String mergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, editionA);
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertPreserved(before, earnedRows(aliceId));
    // Rows earned by the merge itself (e.g. TIDIER) must also survive undo unchanged.
    assertPreserved(afterMerge, earnedRows(aliceId));
    assertThat(earnedAt(aliceId, "FIRST_CAN")).isEqualTo(firstCanEarnedAt);
  }

  private static void assertPreserved(Map<String, String> before, Map<String, String> after) {
    for (Map.Entry<String, String> entry : before.entrySet()) {
      assertThat(after).containsEntry(entry.getKey(), entry.getValue());
    }
  }

  @Test
  void earnedRowsSurviveEditionSoftDeleteThenRestore() throws Exception {
    String brandId = createBrand(aliceCookie, "Soft Delete Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    getMe(aliceCookie);
    Map<String, String> before = earnedRows(aliceId);
    assertThat(before).containsKey("FIRST_CAN");

    clock.advance(Duration.ofHours(1));

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(earnedRows(aliceId)).isEqualTo(before);

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(earnedRows(aliceId)).isEqualTo(before);
  }

  @Test
  void earnedRowsUnchangedByCorrectionsAndEanAddAndReassign() throws Exception {
    String brandId = createBrand(aliceCookie, "Correction Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    getMe(aliceCookie);
    Map<String, String> before = earnedRows(aliceId);
    assertThat(before).containsKey("FIRST_CAN");

    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Correction Brand Renamed\"}"))
        .andExpect(status().isOk());
    assertThat(earnedRows(aliceId)).isEqualTo(before);

    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Original Renamed\"}"))
        .andExpect(status().isOk());
    assertThat(earnedRows(aliceId)).isEqualTo(before);

    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Edition Renamed\"}"))
        .andExpect(status().isOk());
    assertThat(earnedRows(aliceId)).isEqualTo(before);

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"12345678\",\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isOk());
    assertThat(earnedRows(aliceId)).isEqualTo(before);

    mockMvc
        .perform(
            post("/api/eans/12345678/reassign")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isOk());
    assertThat(earnedRows(aliceId)).isEqualTo(before);
  }

  @Test
  void disablePreservesRowsAndDisabledUserIsNotEvaluated() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "PERSIST_TWO",
            "Persist Two",
            "Own 2 editions",
            "can",
            "BRONZE",
            false,
            "OWNED_COUNT",
            Map.of("target", 2),
            true,
            998));

    String brandId = createBrand(bobCookie, "Disabled Persist Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String edition1 = createEdition(bobCookie, flavourId, "Edition One");
    createFindViaApi(bobCookie, edition1, insertPhoto(edition1, bobId), "2026-01-01T09:00:00Z");
    getMe(bobCookie);
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);
    assertThat(earnedRowCount(bobId, "PERSIST_TWO")).isEqualTo(0);
    String firstCanEarnedAt = earnedAt(bobId, "FIRST_CAN");

    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);
    assertThat(earnedAt(bobId, "FIRST_CAN")).isEqualTo(firstCanEarnedAt);

    // A disabled user's old session is invalidated, so the lazy read path rejects it.
    mockMvc
        .perform(get("/api/achievements/me").cookie(bobCookie))
        .andExpect(status().isUnauthorized());
    assertThat(earnedRowCount(bobId, "PERSIST_TWO")).isEqualTo(0);

    // Qualifying data for PERSIST_TWO arrives while Bob is disabled (direct SQL, no evaluation),
    // then another user's mutation triggers evaluateAfterMutation, which must skip Bob.
    String edition2 = createEdition(aliceCookie, flavourId, "Edition Two");
    insertFindSql(edition2, bobId, insertPhoto(edition2, bobId), START);
    createBrand(aliceCookie, "Trigger Brand");
    assertThat(earnedRowCount(bobId, "PERSIST_TWO")).isEqualTo(0);
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);
    assertThat(earnedAt(bobId, "FIRST_CAN")).isEqualTo(firstCanEarnedAt);

    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":false}"))
        .andExpect(status().isOk());
    // Re-enabling keeps the pre-disable rows with their original earned_at, and Bob now
    // qualifies for PERSIST_TWO (proving he would have earned it while active).
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);
    assertThat(earnedAt(bobId, "FIRST_CAN")).isEqualTo(firstCanEarnedAt);
    assertThat(earnedRowCount(bobId, "PERSIST_TWO")).isEqualTo(1);
  }

  @Test
  void inactiveUsersAreNotEvaluatedAtServiceLevel() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "PERSIST_TWO",
            "Persist Two",
            "Own 2 editions",
            "can",
            "BRONZE",
            false,
            "OWNED_COUNT",
            Map.of("target", 2),
            true,
            998));

    String brandId = createBrand(bobCookie, "Inactive Service Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String edition1 = createEdition(bobCookie, flavourId, "Edition One");
    createFindViaApi(bobCookie, edition1, insertPhoto(edition1, bobId), "2026-01-01T09:00:00Z");
    getMe(bobCookie);
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);
    assertThat(earnedRowCount(bobId, "PERSIST_TWO")).isEqualTo(0);

    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());

    String edition2 = createEdition(aliceCookie, flavourId, "Edition Two");
    insertFindSql(edition2, bobId, insertPhoto(edition2, bobId), START);
    // Direct service calls for a disabled user must not insert rows.
    assertThat(achievementService.evaluateUser(bobId)).isEmpty();
    achievementService.me(bobId);
    assertThat(earnedRowCount(bobId, "PERSIST_TWO")).isEqualTo(0);
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);

    mockMvc
        .perform(delete("/api/admin/users/" + bobId).cookie(aliceCookie))
        .andExpect(status().isNoContent());
    assertThat(earnedRows(bobId)).isEmpty();
    // Direct service calls for an admin-deleted user must not re-insert rows.
    assertThat(achievementService.evaluateUser(bobId)).isEmpty();
    achievementService.me(bobId);
    assertThat(earnedRows(bobId)).isEmpty();
  }

  @Test
  void canonicalMergedEvaluationCannotRevokeOrOverwrite() throws Exception {
    String brandId = createBrand(aliceCookie, "Canonical Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionA = createEdition(aliceCookie, flavourId, "Edition A");
    String editionB = createEdition(aliceCookie, flavourId, "Edition B");
    createFindViaApi(aliceCookie, editionA, insertPhoto(editionA, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(aliceCookie, editionB, insertPhoto(editionB, aliceId), "2026-01-01T09:30:00Z");
    getMe(aliceCookie);
    String firstCanEarnedAt = earnedAt(aliceId, "FIRST_CAN");
    assertThat(firstCanEarnedAt).isNotNull();

    clock.advance(Duration.ofHours(2));

    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionA + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionB + "\"}"))
        .andExpect(status().isOk());

    List<EarnedAchievement> newly = achievementService.evaluateUser(aliceId);
    assertThat(newly).noneMatch(e -> "FIRST_CAN".equals(e.code()));
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);
    assertThat(earnedAt(aliceId, "FIRST_CAN")).isEqualTo(firstCanEarnedAt);

    // Duplicate earn attempt via ON CONFLICT DO NOTHING keeps the original row.
    assertThat(achievementRepository.insertEarnedIfAbsent(aliceId, "FIRST_CAN", clock.instant()))
        .isFalse();
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);
    assertThat(earnedAt(aliceId, "FIRST_CAN")).isEqualTo(firstCanEarnedAt);
  }

  @Test
  void accountDeletionRemovesOnlyDeletedUsersAchievements() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "SECRET_TEST",
            "Secret Deletion Test",
            "Secret deletion test description",
            "star",
            "GOLD",
            true,
            "OWNED_COUNT",
            Map.of("target", 1),
            true,
            999));

    String brandId = createBrand(aliceCookie, "Deletion Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionAlice = createEdition(aliceCookie, flavourId, "Alice Edition");
    String editionBob = createEdition(aliceCookie, flavourId, "Bob Edition");
    createFindViaApi(
        aliceCookie, editionAlice, insertPhoto(editionAlice, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, editionBob, insertPhoto(editionBob, bobId), "2026-01-01T09:15:00Z");
    getMe(aliceCookie);
    Map<String, Object> bobMe = getMe(bobCookie);
    Map<String, String> aliceBefore = earnedRows(aliceId);
    assertThat(aliceBefore).containsKey("FIRST_CAN");
    assertThat(earnedRows(bobId)).containsKey("FIRST_CAN");
    // The secret is fully revealed for Bob once earned.
    Map<String, Object> revealed = byCode(achievementsOf(bobMe), "SECRET_TEST");
    assertThat(revealed.get("name")).isEqualTo("Secret Deletion Test");
    assertThat(revealed.get("description")).isEqualTo("Secret deletion test description");
    assertThat(revealed.get("tier")).isEqualTo("GOLD");
    assertThat(revealed.get("earned")).isEqualTo(true);
    assertThat(revealed.get("locked")).isEqualTo(false);
    assertThat(revealed.get("secret")).isEqualTo(true);

    mockMvc
        .perform(delete("/api/admin/users/" + bobId).cookie(aliceCookie))
        .andExpect(status().isNoContent());

    assertThat(earnedRows(bobId)).isEmpty();
    assertThat(totalEarnedRowCount(bobId)).isEqualTo(0);
    assertThat(earnedRows(aliceId)).isEqualTo(aliceBefore);

    // A new, different user (same-name re-registration is not possible until E9-S1's
    // partial unique index) sees no earned achievements and locked secret placeholders.
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);
    String raw = getMeRaw(carolCookie);
    Map<String, Object> me = JsonPath.read(raw, "$");
    assertThat(me.get("earnedCount")).isEqualTo(0);
    assertThat(me.get("totalCount")).isEqualTo(51);
    List<Map<String, Object>> achievements = achievementsOf(me);
    List<Map<String, Object>> secrets =
        achievements.stream().filter(e -> Boolean.TRUE.equals(e.get("secret"))).toList();
    assertThat(secrets).hasSize(12);
    for (Map<String, Object> entry : secrets) {
      assertSecretPlaceholderHidden(entry);
    }
    assertRawHidesAllSecrets(raw);
  }

  @Test
  void concurrentDuplicateEvaluationInsertsOnce() throws Exception {
    // Hikari maximumPoolSize=1 serializes transactions, so this verifies duplicate
    // evaluation returns one newly earned; the raw-JDBC race test below exercises the
    // primary-key conflict directly.
    String brandId = createBrand(aliceCookie, "Concurrent Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    insertFindSql(editionId, aliceId, insertPhoto(editionId, aliceId), START);
    jdbcTemplate.update(
        "DELETE FROM user_achievements WHERE user_id = ? AND achievement_code = 'FIRST_CAN'",
        aliceId);
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(0);

    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);
    Callable<List<EarnedAchievement>> task =
        () -> {
          ready.countDown();
          start.await(30, TimeUnit.SECONDS);
          return achievementService.evaluateUser(aliceId);
        };

    ExecutorService executor = Executors.newFixedThreadPool(2);
    try {
      Future<List<EarnedAchievement>> first = executor.submit(task);
      Future<List<EarnedAchievement>> second = executor.submit(task);
      assertThat(ready.await(30, TimeUnit.SECONDS)).isTrue();
      start.countDown();
      List<EarnedAchievement> firstResult = first.get(30, TimeUnit.SECONDS);
      List<EarnedAchievement> secondResult = second.get(30, TimeUnit.SECONDS);
      long firstCanNewly =
          firstResult.stream().filter(e -> "FIRST_CAN".equals(e.code())).count()
              + secondResult.stream().filter(e -> "FIRST_CAN".equals(e.code())).count();
      assertThat(firstCanNewly).isEqualTo(1);
    } finally {
      executor.shutdownNow();
    }
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);
  }

  @Test
  void concurrentRawInsertOnConflictInsertsOnce() throws Exception {
    String code = "RAW_CONFLICT_TEST";
    achievementRepository.upsert(
        new AchievementDefinition(
            code,
            "Raw Conflict Test",
            "Raw conflict test description",
            "can",
            "BRONZE",
            false,
            "OWNED_COUNT",
            Map.of("target", 999),
            true,
            997));
    String firstEarnedAt = Timestamps.format(START);
    String secondEarnedAt = Timestamps.format(START.plusSeconds(3600));
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);
    Callable<Integer> firstTask = rawInsertTask(code, firstEarnedAt, ready, start);
    Callable<Integer> secondTask = rawInsertTask(code, secondEarnedAt, ready, start);
    ExecutorService executor = Executors.newFixedThreadPool(2);
    try {
      Future<Integer> first = executor.submit(firstTask);
      Future<Integer> second = executor.submit(secondTask);
      assertThat(ready.await(30, TimeUnit.SECONDS)).isTrue();
      start.countDown();
      int total = first.get(30, TimeUnit.SECONDS) + second.get(30, TimeUnit.SECONDS);
      assertThat(total).isEqualTo(1);
    } finally {
      executor.shutdownNow();
    }
    try {
      assertThat(earnedRowCount(aliceId, code)).isEqualTo(1);
      String stored = earnedAt(aliceId, code);
      assertThat(stored).isIn(firstEarnedAt, secondEarnedAt);
      // A repeat insert changes nothing and keeps the stored earned_at.
      assertThat(achievementRepository.insertEarnedIfAbsent(aliceId, code, START.plusSeconds(7200)))
          .isFalse();
      assertThat(earnedAt(aliceId, code)).isEqualTo(stored);
    } finally {
      jdbcTemplate.update("DELETE FROM user_achievements WHERE achievement_code = ?", code);
      jdbcTemplate.update("DELETE FROM achievements WHERE code = ?", code);
    }
  }

  private Callable<Integer> rawInsertTask(
      String code, String earnedAt, CountDownLatch ready, CountDownLatch start) {
    return () -> {
      Connection connection = DriverManager.getConnection("jdbc:sqlite:" + DB_FILE);
      try {
        try (var statement = connection.createStatement()) {
          statement.execute("PRAGMA busy_timeout=5000");
        }
        try (PreparedStatement ps =
            connection.prepareStatement(
                "INSERT INTO user_achievements"
                    + " (user_id, achievement_code, earned_at, trigger_event_id)"
                    + " VALUES (?, ?, ?, NULL)"
                    + " ON CONFLICT(user_id, achievement_code) DO NOTHING")) {
          ps.setString(1, aliceId);
          ps.setString(2, code);
          ps.setString(3, earnedAt);
          // Both connections/statements are open and prepared before either
          // thread signals ready or waits for the start latch.
          ready.countDown();
          start.await(30, TimeUnit.SECONDS);
          return ps.executeUpdate();
        }
      } finally {
        connection.close();
      }
    };
  }

  @Test
  void secretRemainsHiddenUntilEarned() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "SECRET_TEST",
            "Secret Test",
            "Secret test description",
            "star",
            "GOLD",
            true,
            "OWNED_COUNT",
            Map.of("target", 1),
            true,
            999));

    String beforeRaw = getMeRaw(aliceCookie);
    assertThat(beforeRaw).doesNotContain("SECRET_TEST");
    assertThat(beforeRaw).doesNotContain("Secret Test");
    Map<String, Object> before = JsonPath.read(beforeRaw, "$");
    List<Map<String, Object>> beforeSecrets =
        achievementsOf(before).stream().filter(e -> Boolean.TRUE.equals(e.get("secret"))).toList();
    assertThat(beforeSecrets).hasSize(12);
    for (Map<String, Object> entry : beforeSecrets) {
      assertSecretPlaceholderHidden(entry);
    }
    assertRawHidesAllSecrets(beforeRaw);

    String brandId = createBrand(aliceCookie, "Secret Persist Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");

    Map<String, Object> after = getMe(aliceCookie);
    Map<String, Object> revealed = byCode(achievementsOf(after), "SECRET_TEST");
    assertThat(revealed.get("name")).isEqualTo("Secret Test");
    assertThat(revealed.get("description")).isEqualTo("Secret test description");
    assertThat(revealed.get("tier")).isEqualTo("GOLD");
    assertThat(revealed.get("icon")).isEqualTo("star");
    assertThat(revealed.get("ruleType")).isEqualTo("OWNED_COUNT");
    assertThat(revealed.get("sortOrder")).isEqualTo(999);
    assertThat(revealed.get("earned")).isEqualTo(true);
    assertThat(revealed.get("earnedAt")).isEqualTo(Timestamps.format(clock.instant()));
    assertThat(revealed.get("locked")).isEqualTo(false);
    assertThat(revealed.get("secret")).isEqualTo(true);
  }

  @Test
  void earnedRowsUnchangedByBrandAndFlavourSoftDeleteThenRestore() throws Exception {
    // There are no admin endpoints for brand/flavour delete, so soft-delete directly
    // via SQL and then clear deleted_at again.
    String brandId = createBrand(aliceCookie, "Brand Soft Delete Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    getMe(aliceCookie);
    Map<String, String> before = earnedRows(aliceId);
    assertThat(before).containsKey("FIRST_CAN");

    String now = Timestamps.format(clock.instant());
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ?, deleted_by = ? WHERE id = ?", now, aliceId, brandId);
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ?, deleted_by = ? WHERE id = ?", now, aliceId, flavourId);
    // Exercise snapshot loading/evaluation while brand/flavour are soft-deleted.
    getMe(aliceCookie);
    assertThat(earnedRows(aliceId)).isEqualTo(before);

    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = NULL, deleted_by = NULL WHERE id = ?", brandId);
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = NULL, deleted_by = NULL WHERE id = ?", flavourId);
    // Exercise snapshot loading/evaluation again after restoring brand/flavour.
    getMe(aliceCookie);
    assertThat(earnedRows(aliceId)).isEqualTo(before);
  }

  // --- Helpers ---

  private static void assertSecretPlaceholderHidden(Map<String, Object> entry) {
    assertThat(entry.get("secret")).isEqualTo(true);
    assertThat(entry.get("code")).isNull();
    assertThat(entry.get("name")).isNull();
    assertThat(entry.get("description")).isNull();
    assertThat(entry.get("icon")).isNull();
    assertThat(entry.get("tier")).isNull();
    assertThat(entry.get("ruleType")).isNull();
    assertThat(entry.get("sortOrder")).isNull();
    assertThat(entry.get("progress")).isNull();
    assertThat(entry.get("earnedAt")).isNull();
    assertThat(entry.get("locked")).isEqualTo(true);
    assertThat(entry.get("earned")).isEqualTo(false);
  }

  private void assertRawHidesAllSecrets(String raw) {
    List<String> secretCodes =
        jdbcTemplate.query(
            "SELECT code FROM achievements WHERE secret = 1", (rs, rowNum) -> rs.getString("code"));
    List<String> secretNames =
        jdbcTemplate.query(
            "SELECT name FROM achievements WHERE secret = 1", (rs, rowNum) -> rs.getString("name"));
    List<String> secretDescriptions =
        jdbcTemplate.query(
            "SELECT description FROM achievements WHERE secret = 1",
            (rs, rowNum) -> rs.getString("description"));
    for (String code : secretCodes) {
      assertThat(raw).doesNotContain(code);
    }
    for (String name : secretNames) {
      assertThat(raw).doesNotContain(name);
    }
    for (String description : secretDescriptions) {
      assertThat(raw).doesNotContain(description);
    }
  }

  private Cookie sessionCookie(String userId) {
    return new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(userId));
  }

  private String createBrand(Cookie cookie, String name) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/brands")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String createFlavour(Cookie cookie, String brandId, String name) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/flavours")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"brandId\":\"" + brandId + "\",\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String createEdition(Cookie cookie, String flavourId, String name) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String insertPhoto(String editionId, String userId) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, 'a.jpg',"
            + " 'a-prev.jpg', 1000, 500, 800, 600, 0, ?)",
        id,
        editionId,
        userId,
        Timestamps.format(clock.instant()));
    return id;
  }

  private void createFindViaApi(
      Cookie cookie, String editionId, String photoId, String clientFoundAt) throws Exception {
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photoId
                        + "\",\"clientFoundAt\":\""
                        + clientFoundAt
                        + "\"}"))
        .andExpect(status().isOk());
  }

  private void insertFindSql(String editionId, String userId, String photoId, Instant effective) {
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
        UUID.randomUUID().toString(),
        editionId,
        userId,
        photoId,
        Timestamps.format(effective),
        Timestamps.format(effective),
        Timestamps.format(effective),
        Timestamps.format(effective));
  }

  private String getMeRaw(Cookie cookie) throws Exception {
    return mockMvc
        .perform(get("/api/achievements/me").cookie(cookie))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getContentAsString();
  }

  private Map<String, Object> getMe(Cookie cookie) throws Exception {
    return JsonPath.read(getMeRaw(cookie), "$");
  }

  @SuppressWarnings("unchecked")
  private List<Map<String, Object>> achievementsOf(Map<String, Object> me) {
    return (List<Map<String, Object>>) me.get("achievements");
  }

  private Map<String, Object> byCode(List<Map<String, Object>> list, String code) {
    return list.stream()
        .filter(e -> code.equals(e.get("code")))
        .findFirst()
        .orElseThrow(() -> new AssertionError("No achievement with code " + code));
  }

  private int earnedRowCount(String userId, String code) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM user_achievements WHERE user_id = ? AND achievement_code = ?",
            Integer.class,
            userId,
            code);
    return count == null ? 0 : count;
  }

  private int totalEarnedRowCount(String userId) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM user_achievements WHERE user_id = ?", Integer.class, userId);
    return count == null ? 0 : count;
  }

  private String earnedAt(String userId, String code) {
    List<String> values =
        jdbcTemplate.query(
            "SELECT earned_at FROM user_achievements WHERE user_id = ? AND achievement_code = ?",
            (rs, rowNum) -> rs.getString("earned_at"),
            userId,
            code);
    return values.isEmpty() ? null : values.get(0);
  }

  private Map<String, String> earnedRows(String userId) {
    Map<String, String> rows = new TreeMap<>();
    jdbcTemplate.query(
        "SELECT achievement_code, earned_at FROM user_achievements WHERE user_id = ?"
            + " ORDER BY achievement_code",
        (rs, rowNum) -> {
          rows.put(rs.getString("achievement_code"), rs.getString("earned_at"));
          return null;
        },
        userId);
    return rows;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-achievements-persistence-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-achievements-persistence-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
