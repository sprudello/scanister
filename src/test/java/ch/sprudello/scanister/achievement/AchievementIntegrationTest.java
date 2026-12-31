package ch.sprudello.scanister.achievement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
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
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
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
import org.springframework.mock.web.MockMultipartFile;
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
@Import(AchievementIntegrationTest.AchievementTestConfiguration.class)
class AchievementIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class AchievementTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }

    @Bean
    RecordingAchievementHook recordingAchievementHook() {
      return new RecordingAchievementHook();
    }
  }

  static class RecordingAchievementHook implements AchievementEarnedHook {

    static final AtomicBoolean THROWING = new AtomicBoolean(false);

    final List<String> userIds = new CopyOnWriteArrayList<>();
    final List<List<EarnedAchievement>> calls = new CopyOnWriteArrayList<>();

    @Override
    public void onAchievementsEarned(String userId, List<EarnedAchievement> newlyEarned) {
      if (THROWING.get()) {
        throw new RuntimeException("hook failure for test");
      }
      userIds.add(userId);
      calls.add(List.copyOf(newlyEarned));
    }

    void clear() {
      userIds.clear();
      calls.clear();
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
  @Autowired private RecordingAchievementHook recordingHook;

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

    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update(
        "DELETE FROM achievements WHERE code IN ('SECRET_TEST', 'DATA_ONLY_TEST',"
            + " 'BAD_CONFIG_TEST')");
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
    recordingHook.clear();

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
  }

  @AfterEach
  void resetHookThrowingFlag() {
    RecordingAchievementHook.THROWING.set(false);
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void authHeadersAndEmptyState() throws Exception {
    mockMvc
        .perform(get("/api/achievements"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
    mockMvc
        .perform(get("/api/achievements/me"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(get("/api/achievements").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.length()").value(50))
        .andExpect(jsonPath("$[0].code").value("FIRST_CAN"))
        .andExpect(jsonPath("$[0].sortOrder").value(1));

    List<Map<String, Object>> all = getAll(aliceCookie);
    assertThat(all).hasSize(50);
    // Array order is still definition (sortOrder) order; locked secrets hide sortOrder.
    List<Object> visibleSortOrders =
        all.stream().map(e -> e.get("sortOrder")).filter(v -> v != null).toList();
    assertThat(visibleSortOrders)
        .containsExactly(
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
            25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39);

    mockMvc
        .perform(get("/api/achievements/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.earnedCount").value(0))
        .andExpect(jsonPath("$.totalCount").value(50))
        .andExpect(jsonPath("$.achievements.length()").value(50));
  }

  @Test
  void lockedSecretPlaceholders() throws Exception {
    List<Map<String, Object>> all = getAll(aliceCookie);
    List<Map<String, Object>> secrets =
        all.stream().filter(e -> Boolean.TRUE.equals(e.get("secret"))).toList();
    assertThat(secrets).hasSize(11);
    for (Map<String, Object> entry : secrets) {
      assertThat(entry.get("code")).isNull();
      assertThat(entry.get("name")).isNull();
      assertThat(entry.get("description")).isNull();
      assertThat(entry.get("icon")).isNull();
      assertThat(entry.get("ruleType")).isNull();
      assertThat(entry.get("tier")).isNull();
      assertThat(entry.get("earned")).isEqualTo(false);
      assertThat(entry.get("earnedAt")).isNull();
      assertThat(entry.get("locked")).isEqualTo(true);
      assertThat(entry.get("progress")).isNull();
      assertThat(entry.get("sortOrder")).isNull();
    }
    List<Map<String, Object>> nonSecrets =
        all.stream().filter(e -> Boolean.FALSE.equals(e.get("secret"))).toList();
    assertThat(nonSecrets).hasSize(39);
    for (Map<String, Object> entry : nonSecrets) {
      assertThat(entry.get("code")).isNotNull();
      assertThat(entry.get("name")).isNotNull();
      assertThat(entry.get("description")).isNotNull();
      assertThat(entry.get("icon")).isNotNull();
      assertThat(entry.get("ruleType")).isNotNull();
      assertThat(entry.get("tier")).isNotNull();
      assertThat(entry.get("sortOrder")).isNotNull();
      assertThat(entry.get("locked")).isEqualTo(false);
    }
  }

  @Test
  void earnProgressAndReveal() throws Exception {
    String brandId = createBrand(aliceCookie, "Progress Brand");
    String flavour1 = createFlavour(aliceCookie, brandId, "Flavour One");
    String flavour2 = createFlavour(aliceCookie, brandId, "Flavour Two");
    String edition1 = createEdition(aliceCookie, flavour1, "Edition One");
    String edition2 = createEdition(aliceCookie, flavour2, "Edition Two");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(aliceCookie, edition2, insertPhoto(edition2, aliceId), "2026-01-01T09:30:00Z");

    Map<String, Object> me = getMe(aliceCookie);
    assertThat(me.get("totalCount")).isEqualTo(50);
    List<Map<String, Object>> achievements = achievementsOf(me);
    Map<String, Object> firstCan = byCode(achievements, "FIRST_CAN");
    assertThat(firstCan.get("earned")).isEqualTo(true);
    assertThat(firstCan.get("earnedAt")).isEqualTo(Timestamps.format(clock.instant()));
    assertThat(firstCan.get("progress")).isNull();
    assertThat(firstCan.get("locked")).isEqualTo(false);

    Map<String, Object> starter = byCode(achievements, "STARTER_SHELF");
    assertThat(starter.get("earned")).isEqualTo(false);
    assertThat(starter.get("progress")).isEqualTo(Map.of("current", 2, "target", 5));
    Map<String, Object> wall = byCode(achievements, "COLLECTORS_WALL");
    assertThat(wall.get("progress")).isEqualTo(Map.of("current", 2, "target", 100));

    long earnedInList =
        achievements.stream().filter(e -> Boolean.TRUE.equals(e.get("earned"))).count();
    assertThat(me.get("earnedCount")).isEqualTo((int) earnedInList);

    List<Map<String, Object>> all = getAll(aliceCookie);
    assertThat(byCode(all, "FIRST_CAN").get("earned")).isEqualTo(true);
    assertThat(byCode(all, "STARTER_SHELF").get("progress"))
        .isEqualTo(Map.of("current", 2, "target", 5));
  }

  @Test
  void secretHidingAndReveal() throws Exception {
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

    List<Map<String, Object>> before = getAll(aliceCookie);
    // sortOrder 999 sorts last in array order, but locked secrets hide sortOrder.
    Map<String, Object> hidden = before.get(before.size() - 1);
    assertThat(hidden.get("code")).isNull();
    assertThat(hidden.get("name")).isNull();
    assertThat(hidden.get("description")).isNull();
    assertThat(hidden.get("icon")).isNull();
    assertThat(hidden.get("ruleType")).isNull();
    assertThat(hidden.get("tier")).isNull();
    assertThat(hidden.get("sortOrder")).isNull();
    assertThat(hidden.get("secret")).isEqualTo(true);
    assertThat(hidden.get("locked")).isEqualTo(true);
    assertThat(hidden.get("earned")).isEqualTo(false);

    String brandId = createBrand(aliceCookie, "Secret Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");

    List<Map<String, Object>> after = getAll(aliceCookie);
    Map<String, Object> revealed = byCode(after, "SECRET_TEST");
    assertThat(revealed.get("name")).isEqualTo("Secret Test");
    assertThat(revealed.get("description")).isEqualTo("Secret test description");
    assertThat(revealed.get("icon")).isEqualTo("star");
    assertThat(revealed.get("ruleType")).isEqualTo("OWNED_COUNT");
    assertThat(revealed.get("tier")).isEqualTo("GOLD");
    assertThat(revealed.get("sortOrder")).isEqualTo(999);
    assertThat(revealed.get("earned")).isEqualTo(true);
    assertThat(revealed.get("earnedAt")).isEqualTo(Timestamps.format(clock.instant()));
    assertThat(revealed.get("locked")).isEqualTo(false);
    assertThat(revealed.get("progress")).isNull();
  }

  @Test
  void dataOnlyDefinitionEarnsWithoutJavaChange() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "DATA_ONLY_TEST",
            "Data Only Test",
            "Own 2 editions (data only)",
            "can",
            "BRONZE",
            false,
            "OWNED_COUNT",
            Map.of("target", 2),
            true,
            998));

    String brandId = createBrand(aliceCookie, "Data Only Brand");
    String flavour1 = createFlavour(aliceCookie, brandId, "Flavour One");
    String flavour2 = createFlavour(aliceCookie, brandId, "Flavour Two");
    String edition1 = createEdition(aliceCookie, flavour1, "Edition One");
    String edition2 = createEdition(aliceCookie, flavour2, "Edition Two");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(aliceCookie, edition2, insertPhoto(edition2, aliceId), "2026-01-01T09:30:00Z");

    Map<String, Object> me = getMe(aliceCookie);
    // 50 seeded definitions plus this one data-only definition.
    assertThat(me.get("totalCount")).isEqualTo(51);
    assertThat(achievementsOf(me)).hasSize(51);
    Map<String, Object> dataOnly = byCode(achievementsOf(me), "DATA_ONLY_TEST");
    assertThat(dataOnly.get("earned")).isEqualTo(true);
    assertThat(dataOnly.get("progress")).isNull();
  }

  @Test
  void minActiveMembersPreconditionAndNeverRevoked() throws Exception {
    String brandId = createBrand(aliceCookie, "Rare Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Solo Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");

    // Only 2 active users: RARE_FIND (minActiveMembers 5) must not be earned.
    Map<String, Object> before = getMe(aliceCookie);
    assertThat(byCode(achievementsOf(before), "RARE_FIND").get("earned")).isEqualTo(false);

    List<String> extraIds = new ArrayList<>();
    for (int i = 0; i < 4; i++) {
      extraIds.add(userRepository.insert("Extra " + i, "MEMBER", clock.instant()));
    }

    Map<String, Object> after = getMe(aliceCookie);
    assertThat(byCode(achievementsOf(after), "RARE_FIND").get("earned")).isEqualTo(true);

    for (String id : extraIds) {
      userRepository.markDeleted(id, clock.instant());
    }
    Map<String, Object> still = getMe(aliceCookie);
    assertThat(byCode(achievementsOf(still), "RARE_FIND").get("earned")).isEqualTo(true);
    assertThat(earnedRowCount(aliceId, "RARE_FIND")).isEqualTo(1);
  }

  @Test
  void evaluationFailureDoesNotRollBackCoreMutation() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "BAD_CONFIG_TEST",
            "Bad Config",
            "Invalid target config",
            "can",
            "BRONZE",
            false,
            "OWNED_COUNT",
            Map.of("target", "oops"),
            true,
            997));
    try {
      String brandId = createBrand(aliceCookie, "Bad Config Brand");
      String flavourId = createFlavour(aliceCookie, brandId, "Original");
      String editionId = createEdition(aliceCookie, flavourId, "Edition");
      String photoId = insertPhoto(editionId, aliceId);
      mockMvc
          .perform(
              post("/api/finds")
                  .cookie(aliceCookie)
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(
                      "{\"editionId\":\""
                          + editionId
                          + "\",\"photoId\":\""
                          + photoId
                          + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}"))
          .andExpect(status().isOk());
      assertThat(
              jdbcTemplate.queryForObject(
                  "SELECT COUNT(*) FROM finds WHERE edition_id = ? AND user_id = ?",
                  Integer.class,
                  editionId,
                  aliceId))
          .isEqualTo(1);
      mockMvc.perform(get("/api/achievements/me").cookie(aliceCookie)).andExpect(status().isOk());
    } finally {
      jdbcTemplate.update("DELETE FROM achievements WHERE code = 'BAD_CONFIG_TEST'");
    }
  }

  @Test
  void mergeUndoAndSoftDeleteDoNotRevoke() throws Exception {
    String brandId = createBrand(aliceCookie, "Merge Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionA = createEdition(aliceCookie, flavourId, "Edition A");
    String editionB = createEdition(aliceCookie, flavourId, "Edition B");
    createFindViaApi(aliceCookie, editionA, insertPhoto(editionA, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, editionB, insertPhoto(editionB, bobId), "2026-01-01T09:15:00Z");
    getMe(aliceCookie);
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);

    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionA + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionB + "\"}"))
        .andExpect(status().isOk());
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);

    String mergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, editionA);
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);

    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);
  }

  @Test
  void disabledAccountKeepsAchievements() throws Exception {
    String brandId = createBrand(bobCookie, "Disabled Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Edition");
    createFindViaApi(bobCookie, editionId, insertPhoto(editionId, bobId), "2026-01-01T09:00:00Z");
    getMe(bobCookie);
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);

    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);

    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":false}"))
        .andExpect(status().isOk());
    assertThat(earnedRowCount(bobId, "FIRST_CAN")).isEqualTo(1);
  }

  @Test
  void lazyCatchUpOnRead() throws Exception {
    String brandId = createBrand(aliceCookie, "Lazy Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    insertFindSql(editionId, aliceId, null, START);
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(0);

    Map<String, Object> me = getMe(aliceCookie);
    Map<String, Object> firstCan = byCode(achievementsOf(me), "FIRST_CAN");
    assertThat(firstCan.get("earned")).isEqualTo(true);
    assertThat(firstCan.get("earnedAt")).isEqualTo(Timestamps.format(clock.instant()));
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);
  }

  @Test
  void dustCollectorLazyCatchUpAfterTimePasses() throws Exception {
    // Five active users: alice, bob plus three more.
    for (int i = 0; i < 3; i++) {
      userRepository.insert("Dust Extra " + i, "MEMBER", clock.instant());
    }
    String brandId = createBrand(aliceCookie, "Dust Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Dust Edition");
    String photoId = insertPhoto(editionId, aliceId);
    insertFindSql(editionId, aliceId, photoId, START);

    clock.advance(Duration.ofDays(31));
    jdbcTemplate.update(
        "DELETE FROM user_achievements WHERE user_id = ? AND achievement_code = 'DUST_COLLECTOR'",
        aliceId);
    // The original session has expired with the clock advance; use a fresh owner session.
    aliceCookie = sessionCookie(aliceId);

    Map<String, Object> me = getMe(aliceCookie);
    Map<String, Object> dust = byCode(achievementsOf(me), "DUST_COLLECTOR");
    assertThat(dust.get("earned")).isEqualTo(true);
    assertThat(dust.get("locked")).isEqualTo(false);
    assertThat(dust.get("name")).isEqualTo("Dust Collector");
    assertThat(dust.get("earnedAt")).isEqualTo(Timestamps.format(clock.instant()));
  }

  @Test
  void hookInvokedWithNewlyEarnedOnReadEvaluation() throws Exception {
    String brandId = createBrand(aliceCookie, "Hook Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    insertFindSql(editionId, aliceId, null, START);
    recordingHook.clear();

    getMe(aliceCookie);

    assertThat(recordingHook.userIds).contains(aliceId);
    List<String> codes =
        recordingHook.calls.stream().flatMap(List::stream).map(EarnedAchievement::code).toList();
    assertThat(codes).contains("FIRST_CAN");
  }

  @Test
  void hookFailureRollsBackEvaluationButNotCoreMutation() throws Exception {
    String brandId = createBrand(aliceCookie, "Hook Failure Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition");
    String photoId = insertPhoto(editionId, aliceId);
    RecordingAchievementHook.THROWING.set(true);
    try {
      createFindViaApi(aliceCookie, editionId, photoId, "2026-01-01T09:00:00Z");
      assertThat(
              jdbcTemplate.queryForObject(
                  "SELECT COUNT(*) FROM finds WHERE edition_id = ? AND user_id = ?",
                  Integer.class,
                  editionId,
                  aliceId))
          .isEqualTo(1);
      assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(0);
    } finally {
      RecordingAchievementHook.THROWING.set(false);
    }

    Map<String, Object> me = getMe(aliceCookie);
    Map<String, Object> firstCan = byCode(achievementsOf(me), "FIRST_CAN");
    assertThat(firstCan.get("earned")).isEqualTo(true);
    assertThat(firstCan.get("earnedAt")).isEqualTo(Timestamps.format(clock.instant()));
    assertThat(earnedRowCount(aliceId, "FIRST_CAN")).isEqualTo(1);
  }

  @Test
  void secondOpinionStagingPhotoDoesNotCountButRealExtraPhotoDoes() throws Exception {
    String brandId = createBrand(aliceCookie, "Second Opinion Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    List<String> editions = new ArrayList<>();
    for (int i = 0; i < 5; i++) {
      editions.add(createEdition(aliceCookie, flavourId, "Second Opinion Edition " + i));
    }

    // Alice discovers the first four editions; bob finds each one and adds an eligible
    // extra photo (unlinked, non-title, bob already owns the cluster).
    for (int i = 0; i < 4; i++) {
      String editionId = editions.get(i);
      createFindViaApi(
          aliceCookie,
          editionId,
          insertPhoto(editionId, aliceId),
          String.format("2026-01-01T09:%02d:00Z", i));
      createFindViaApi(
          bobCookie,
          editionId,
          insertPhoto(editionId, bobId),
          String.format("2026-01-01T09:%02d:00Z", 30 + i));
      insertPhoto(editionId, bobId);
    }
    // Alice discovers the fifth edition; bob has no find on it yet.
    createFindViaApi(
        aliceCookie,
        editions.get(4),
        insertPhoto(editions.get(4), aliceId),
        "2026-01-01T09:04:00Z");

    Map<String, Object> secondOpinion = byCode(achievementsOf(getMe(bobCookie)), "SECOND_OPINION");
    assertThat(secondOpinion.get("earned")).isEqualTo(false);
    assertThat(secondOpinion.get("progress")).isEqualTo(Map.of("current", 4, "target", 5));

    // Staging a photo via POST /api/photos for the fifth edition (no find yet) must not count.
    String stagedPhotoId = uploadPhotoViaHttp(bobCookie, editions.get(4));
    secondOpinion = byCode(achievementsOf(getMe(bobCookie)), "SECOND_OPINION");
    assertThat(secondOpinion.get("earned")).isEqualTo(false);
    assertThat(secondOpinion.get("progress")).isEqualTo(Map.of("current", 4, "target", 5));

    // Linking that photo as bob's find makes it a find photo, not an extra photo.
    createFindViaApi(bobCookie, editions.get(4), stagedPhotoId, "2026-01-01T09:34:00Z");
    secondOpinion = byCode(achievementsOf(getMe(bobCookie)), "SECOND_OPINION");
    assertThat(secondOpinion.get("earned")).isEqualTo(false);
    assertThat(secondOpinion.get("progress")).isEqualTo(Map.of("current", 4, "target", 5));

    // A real extra photo via the sync ADD_EDITION_PHOTO mutation earns the achievement.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "ADD_EDITION_PHOTO",
                        "{\"editionId\":\"" + editions.get(4) + "\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("applied"));

    secondOpinion = byCode(achievementsOf(getMe(bobCookie)), "SECOND_OPINION");
    assertThat(secondOpinion.get("earned")).isEqualTo(true);
    assertThat(secondOpinion.get("earnedAt")).isEqualTo(Timestamps.format(clock.instant()));
    assertThat(secondOpinion.get("progress")).isNull();
    assertThat(earnedRowCount(bobId, "SECOND_OPINION")).isEqualTo(1);
  }

  // --- Helpers ---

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

  private String uploadPhotoViaHttp(Cookie cookie, String editionId) throws Exception {
    String body =
        mockMvc
            .perform(
                multipart("/api/photos")
                    .cookie(cookie)
                    .param("editionId", editionId)
                    .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                    .file(
                        new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String mutationBody(
      String clientMutationId, String type, String payloadJson, String photoJson) {
    StringBuilder body = new StringBuilder("{");
    body.append("\"clientMutationId\":\"").append(clientMutationId).append("\",");
    body.append("\"type\":\"").append(type).append("\",");
    if (payloadJson != null) {
      body.append("\"payload\":").append(payloadJson).append(",");
    }
    if (photoJson != null) {
      body.append("\"photo\":").append(photoJson);
    } else if (body.charAt(body.length() - 1) == ',') {
      body.deleteCharAt(body.length() - 1);
    }
    body.append("}");
    return body.toString();
  }

  private String photoJson(int fullWidth, int fullHeight, int previewWidth, int previewHeight)
      throws IOException {
    return "{\"fullBase64\":\""
        + Base64.getEncoder().encodeToString(jpegBytes(fullWidth, fullHeight))
        + "\",\"previewBase64\":\""
        + Base64.getEncoder().encodeToString(jpegBytes(previewWidth, previewHeight))
        + "\"}";
  }

  /** Writes a JPEG of the given dimensions using ImageIO (no EXIF segments). */
  private static byte[] jpegBytes(int width, int height) throws IOException {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    Random random = new Random(width * 31L + height);
    for (int x = 0; x < width; x++) {
      for (int y = 0; y < height; y++) {
        image.setRGB(x, y, random.nextInt());
      }
    }
    ByteArrayOutputStream baos = new ByteArrayOutputStream();
    ImageIO.write(image, "jpg", baos);
    return baos.toByteArray();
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

  private List<Map<String, Object>> getAll(Cookie cookie) throws Exception {
    String body =
        mockMvc
            .perform(get("/api/achievements").cookie(cookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$");
  }

  private Map<String, Object> getMe(Cookie cookie) throws Exception {
    String body =
        mockMvc
            .perform(get("/api/achievements/me").cookie(cookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$");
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

  private Map<String, Object> bySortOrder(List<Map<String, Object>> list, int sortOrder) {
    return list.stream()
        .filter(e -> Integer.valueOf(sortOrder).equals(e.get("sortOrder")))
        .findFirst()
        .orElseThrow(() -> new AssertionError("No achievement with sortOrder " + sortOrder));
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

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-achievements-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-achievements-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
