package ch.sprudello.scanister.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.Crypto;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import ch.sprudello.scanister.photos.PhotoRepository;
import ch.sprudello.scanister.photos.PhotoService;
import ch.sprudello.scanister.push.NotificationPreferencesRepository;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for the admin wipe-all-data endpoint (E9-S3). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import({
  AdminWipeIntegrationTest.AdminWipeTestConfiguration.class,
  AdminWipeIntegrationTest.RollbackTestConfiguration.class
})
class AdminWipeIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();
  private static final List<String> WIPED_TABLES =
      List.of(
          "feed_events",
          "wrapped_snapshots",
          "user_achievements",
          "wishlist_items",
          "catalog_admin_audit",
          "edition_merges",
          "content_revisions",
          "edition_standard_migration_report",
          "eans",
          "finds",
          "photos",
          "editions",
          "flavours",
          "brands",
          "client_mutations");

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class AdminWipeTestConfiguration {
    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  @TestConfiguration
  static class RollbackTestConfiguration {
    @Bean
    RollbackHelper rollbackHelper(AdminWipeService wipeService) {
      return new RollbackHelper(wipeService);
    }
  }

  /** Calls the wipe inside a transaction that then rolls back, to prove files survive. */
  static class RollbackHelper {
    private final AdminWipeService wipeService;

    RollbackHelper(AdminWipeService wipeService) {
      this.wipeService = wipeService;
    }

    @Transactional
    void wipeAndFail(String actorUserId) {
      wipeService.wipe(actorUserId);
      throw new RuntimeException("forced rollback");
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
  @Autowired private PhotoRepository photoRepository;
  @Autowired private NotificationPreferencesRepository notificationPreferencesRepository;
  @Autowired private RollbackHelper rollbackHelper;
  @MockitoSpyBean private PhotoService photoService;

  @AfterEach
  void resetPhotoServiceSpy() {
    Mockito.reset(photoService);
  }

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;

  @BeforeEach
  void setUp() throws IOException {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    // Child-first reset, including the sync sequence, then preserved user tables.
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM wrapped_snapshots");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM edition_standard_migration_report");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");
    jdbcTemplate.update("DELETE FROM app_metadata WHERE key = 'off_app_uuid_salt'");
    try (var stream = Files.list(PHOTOS_DIR)) {
      for (Path path : stream.toList()) {
        Files.deleteIfExists(path);
      }
    }

    clock.set(START);
    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);
    // User inserts record sync changes; start each test with an empty change log.
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
    try (var stream = Files.list(PHOTOS_DIR)) {
      for (Path path : stream.toList()) {
        Files.deleteIfExists(path);
      }
    }
    Files.deleteIfExists(PHOTOS_DIR);
  }

  @Test
  void unauthenticatedAndMemberRequestsAreRejectedWithoutDeleting() throws Exception {
    String brandId = createBrand(bobCookie, "Guard Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Guard Edition");
    Map<String, Integer> before = wipedCounts();

    mockMvc
        .perform(
            post("/api/admin/wipe")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    // Auth is checked before the body is read or parsed: a member with a malformed
    // or oversized body still gets 403, not 400.
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{not json"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    assertThat(wipedCounts()).isEqualTo(before);
    assertThat(count("SELECT COUNT(*) FROM brands WHERE id = ?", brandId)).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM editions WHERE id = ?", editionId)).isEqualTo(1);
  }

  @Test
  void invalidBodiesAndPhrasesAreRejectedWithoutDeleting() throws Exception {
    Fixture fixture = seedComplex();
    Map<String, Integer> before = wipedCounts();
    long maxSeqBefore = maxSeq();
    int syncCountBefore = count("SELECT COUNT(*) FROM sync_changes");

    // Missing / blank / malformed / non-object bodies.
    mockMvc
        .perform(post("/api/admin/wipe").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(""))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{not json"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("[1, 2]"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("\"WIPE ALL DATA\""))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"} trailing"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));

    // Missing key, non-string, wrong / lowercase / whitespace-padded phrase.
    for (String body :
        List.of(
            "{}",
            "{\"confirmPhrase\":42}",
            "{\"confirmPhrase\":\"WIPE ALL\"}",
            "{\"confirmPhrase\":\"wipe all data\"}",
            "{\"confirmPhrase\":\" WIPE ALL DATA\"}",
            "{\"confirmPhrase\":\"WIPE ALL DATA \"}")) {
      mockMvc
          .perform(
              post("/api/admin/wipe")
                  .cookie(aliceCookie)
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(body))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.error.code").value("CONFIRMATION_MISMATCH"));
    }

    assertThat(wipedCounts()).isEqualTo(before);
    assertThat(maxSeq()).isEqualTo(maxSeqBefore);
    assertThat(count("SELECT COUNT(*) FROM sync_changes")).isEqualTo(syncCountBefore);
    for (String key : fixture.photoKeys()) {
      assertThat(Files.exists(PHOTOS_DIR.resolve(key))).as(key).isTrue();
    }
  }

  @Test
  void successfulWipeEmptiesCatalogueAndKeepsUserData() throws Exception {
    Fixture fixture = seedComplex();
    // Non-vacuous preconditions: every wiped table is populated and every photo
    // file exists before the wipe, so the post-wipe zero/gone assertions mean something.
    for (String table : WIPED_TABLES) {
      assertThat(count("SELECT COUNT(*) FROM " + table)).as(table).isGreaterThan(0);
    }
    for (String key : fixture.photoKeys()) {
      assertThat(Files.exists(PHOTOS_DIR.resolve(key))).as(key).isTrue();
    }
    // Self-referential edition FK: one edition merged into the other must not
    // block deleting all editions.
    List<String> editionIds =
        jdbcTemplate.queryForList("SELECT id FROM editions ORDER BY id", String.class);
    assertThat(editionIds).hasSize(2);
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?",
        editionIds.get(0),
        editionIds.get(1));
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT merged_into_id FROM editions WHERE id = ?",
                String.class,
                editionIds.get(1)))
        .isEqualTo(editionIds.get(0));

    long oldHigh = maxSeq();
    int achievementsBefore = count("SELECT COUNT(*) FROM achievements");
    int metadataBefore = count("SELECT COUNT(*) FROM app_metadata");
    assertThat(achievementsBefore).isGreaterThan(0);
    assertThat(metadataBefore).isGreaterThanOrEqualTo(2);

    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.ok").value(true));

    for (String table : WIPED_TABLES) {
      assertThat(count("SELECT COUNT(*) FROM " + table)).as(table).isZero();
    }

    // Exactly one fence row, seq = oldHigh + 2, actor = admin.
    assertThat(count("SELECT COUNT(*) FROM sync_changes")).isEqualTo(1);
    List<Map<String, Object>> fence =
        jdbcTemplate.queryForList(
            "SELECT seq, entity_type, entity_id, changed_at FROM sync_changes");
    assertThat(fence).hasSize(1);
    assertThat(((Number) fence.get(0).get("seq")).longValue()).isEqualTo(oldHigh + 2);
    assertThat(fence.get(0).get("entity_type")).isEqualTo("USER");
    assertThat(fence.get(0).get("entity_id")).isEqualTo(aliceId);
    assertThat(fence.get(0).get("changed_at")).isEqualTo(Timestamps.format(START));

    // Preserved tables intact.
    assertThat(count("SELECT COUNT(*) FROM users")).isEqualTo(2);
    assertThat(count("SELECT COUNT(*) FROM user_sessions")).isEqualTo(2);
    assertThat(count("SELECT COUNT(*) FROM passkeys")).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM user_invites")).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM recovery_tokens")).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM push_subscriptions")).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM webauthn_challenges")).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM achievements")).isEqualTo(achievementsBefore);
    assertThat(count("SELECT COUNT(*) FROM app_metadata")).isEqualTo(metadataBefore);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT value FROM app_metadata WHERE key = 'off_app_uuid_salt'", String.class))
        .isEqualTo("test-salt-value");
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT value FROM app_metadata WHERE key = 'schema_version'", String.class))
        .isEqualTo("1");
    List<Map<String, Object>> prefs =
        jdbcTemplate.queryForList(
            "SELECT discoveries, finds, achievements, ranking, last_notified_at,"
                + " last_notified_rowid FROM notification_preferences WHERE user_id = ?",
            aliceId);
    assertThat(prefs).hasSize(1);
    assertThat(prefs.get(0).get("discoveries")).isEqualTo(1);
    assertThat(prefs.get(0).get("finds")).isEqualTo(1);
    assertThat(prefs.get(0).get("achievements")).isEqualTo(0);
    assertThat(prefs.get(0).get("ranking")).isEqualTo(1);
    // Dispatch bookkeeping is reset: feed_events rowids restart at 1 after the wipe,
    // so a kept watermark (42) would hide every new event forever.
    assertThat(prefs.get(0).get("last_notified_at")).isNull();
    assertThat(prefs.get(0).get("last_notified_rowid")).isNull();

    // Admin session still valid.
    mockMvc
        .perform(get("/api/auth/status").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(true));
    mockMvc
        .perform(get("/api/admin/users").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2));

    // Derived endpoints are empty.
    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.events.length()").value(0));
    mockMvc
        .perform(get("/api/collections/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));
    mockMvc
        .perform(get("/api/wrapped/years").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));
    mockMvc
        .perform(get("/api/achievements/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.earnedCount").value(0));

    // Photo files removed after commit.
    for (String key : fixture.photoKeys()) {
      assertThat(Files.exists(PHOTOS_DIR.resolve(key))).as(key).isFalse();
    }
  }

  @Test
  void rollbackKeepsWipedRowsAndPhotoFiles() throws Exception {
    Fixture fixture = seedComplex();
    Map<String, Integer> before = wipedCounts();
    int syncCountBefore = count("SELECT COUNT(*) FROM sync_changes");
    long maxSeqBefore = maxSeq();
    for (String key : fixture.photoKeys()) {
      assertThat(Files.exists(PHOTOS_DIR.resolve(key))).as(key).isTrue();
    }

    assertThatThrownBy(() -> rollbackHelper.wipeAndFail(aliceId))
        .isInstanceOf(RuntimeException.class)
        .hasMessage("forced rollback");

    // DB rolled back: wiped tables and the sync log are unchanged.
    assertThat(wipedCounts()).isEqualTo(before);
    assertThat(count("SELECT COUNT(*) FROM sync_changes")).isEqualTo(syncCountBefore);
    assertThat(maxSeq()).isEqualTo(maxSeqBefore);
    assertThat(count("SELECT COUNT(*) FROM users")).isEqualTo(2);
    // File deletion is after-commit only, so every photo file survives the rollback.
    for (String key : fixture.photoKeys()) {
      assertThat(Files.exists(PHOTOS_DIR.resolve(key))).as(key).isTrue();
    }
  }

  @Test
  @ExtendWith(OutputCaptureExtension.class)
  void photoFileDeletionFailureDoesNotFailWipe(CapturedOutput output) throws Exception {
    Fixture fixture = seedComplex();
    List<PhotoRepository.PhotoRecord> photos = photoRepository.findAll();
    assertThat(photos).hasSize(2);
    PhotoRepository.PhotoRecord failing = photos.get(0);
    PhotoRepository.PhotoRecord surviving = photos.get(1);
    assertThat(fixture.photoKeys())
        .containsExactlyInAnyOrder(
            failing.fileKey(), failing.previewKey(), surviving.fileKey(), surviving.previewKey());
    for (String key : fixture.photoKeys()) {
      assertThat(Files.exists(PHOTOS_DIR.resolve(key))).as(key).isTrue();
    }

    Mockito.doAnswer(
            invocation -> {
              PhotoRepository.PhotoRecord record = invocation.getArgument(0);
              if (record.id().equals(failing.id())) {
                throw new RuntimeException("boom");
              }
              return invocation.callRealMethod();
            })
        .when(photoService)
        .discardUploadedFiles(Mockito.any(PhotoRepository.PhotoRecord.class));
    try {
      mockMvc
          .perform(
              post("/api/admin/wipe")
                  .cookie(aliceCookie)
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.ok").value(true));
    } finally {
      Mockito.reset(photoService);
    }

    // The wipe itself succeeded and the other photo's files were deleted.
    assertThat(count("SELECT COUNT(*) FROM photos")).isZero();
    assertThat(Files.exists(PHOTOS_DIR.resolve(surviving.fileKey()))).isFalse();
    assertThat(Files.exists(PHOTOS_DIR.resolve(surviving.previewKey()))).isFalse();
    // The failing photo's files remain (its deletion threw), but the wipe did not fail.
    assertThat(Files.exists(PHOTOS_DIR.resolve(failing.fileKey()))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(failing.previewKey()))).isTrue();
    // Only the exception class name is logged: no file keys, no photos-dir path.
    assertThat(output.getOut()).contains("java.lang.RuntimeException");
    for (String key : fixture.photoKeys()) {
      assertThat(output.getOut()).doesNotContain(key);
    }
    assertThat(output.getOut()).doesNotContain(PHOTOS_DIR.toString());
  }

  @Test
  void newFeedEventAfterWipeIsCountableForRecipient() throws Exception {
    seedComplex();
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
        .andExpect(status().isOk());

    // Alice's preserved preferences keep their category flags but the dispatch
    // bookkeeping is reset, so she is still a recipient with no watermark.
    var stored = notificationPreferencesRepository.findByUserId(aliceId);
    assertThat(stored).isPresent();
    assertThat(stored.get().lastNotifiedAt()).isNull();
    assertThat(stored.get().lastNotifiedRowid()).isNull();
    var recipient =
        notificationPreferencesRepository.findRecipients().stream()
            .filter(r -> r.userId().equals(aliceId))
            .findFirst();
    assertThat(recipient).isPresent();
    assertThat(recipient.get().lastNotifiedAt()).isNull();
    assertThat(recipient.get().lastNotifiedRowid()).isNull();

    // A new event after the wipe reuses rowid 1 (feed_events has no AUTOINCREMENT);
    // with the old watermark 42 it would be invisible (rowid 1 <= 42).
    jdbcTemplate.update(
        "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
            + " created_at) VALUES (?, 'FIND', ?, 'Bob', NULL, ?)",
        UUID.randomUUID().toString(),
        bobId,
        Timestamps.format(START.plus(Duration.ofHours(1))));
    assertThat(notificationPreferencesRepository.maxFeedEventRowid()).isEqualTo(1L);

    Map<String, Integer> counts =
        notificationPreferencesRepository.countPendingByType(
            recipient.get(), notificationPreferencesRepository.maxFeedEventRowid());
    assertThat(counts.get("FIND")).isEqualTo(1);
  }

  @Test
  void oldSyncCursorGetsFullResetAndNewMutationsSync() throws Exception {
    seedComplex();
    MvcResult before =
        mockMvc
            .perform(get("/api/sync/catalog").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn();
    Map<String, Object> beforeJson = JsonPath.read(before.getResponse().getContentAsString(), "$");
    long oldCursor = ((Number) beforeJson.get("cursor")).longValue();
    assertThat(beforeJson.get("fullReset")).isEqualTo(true);
    assertThat(oldCursor).isEqualTo(maxSeq());

    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
        .andExpect(status().isOk());

    long fenceSeq = oldCursor + 2;

    MvcResult reset =
        mockMvc
            .perform(
                get("/api/sync/catalog")
                    .cookie(aliceCookie)
                    .param("cursor", String.valueOf(oldCursor)))
            .andExpect(status().isOk())
            .andReturn();
    Map<String, Object> resetJson = JsonPath.read(reset.getResponse().getContentAsString(), "$");
    assertThat(resetJson.get("fullReset")).isEqualTo(true);
    assertThat(((Number) resetJson.get("cursor")).longValue()).isEqualTo(fenceSeq);
    assertThat(resetJson.get("brands")).isEqualTo(List.of());
    assertThat(resetJson.get("flavours")).isEqualTo(List.of());
    assertThat(resetJson.get("editions")).isEqualTo(List.of());
    assertThat(resetJson.get("eans")).isEqualTo(List.of());
    assertThat(resetJson.get("myFinds")).isEqualTo(List.of());
    assertThat(resetJson.get("wishlist")).isEqualTo(List.of());
    assertThat(((List<?>) resetJson.get("users")).size()).isEqualTo(2);

    // A mutation after the wipe is visible to old clients as a full snapshot and to
    // fence-cursor clients as a delta.
    String newBrandId = createBrand(bobCookie, "After Wipe Brand");
    long newMaxSeq = maxSeq();
    assertThat(newMaxSeq).isGreaterThan(fenceSeq);

    MvcResult oldClient =
        mockMvc
            .perform(
                get("/api/sync/catalog")
                    .cookie(aliceCookie)
                    .param("cursor", String.valueOf(oldCursor)))
            .andExpect(status().isOk())
            .andReturn();
    Map<String, Object> oldJson = JsonPath.read(oldClient.getResponse().getContentAsString(), "$");
    assertThat(oldJson.get("fullReset")).isEqualTo(true);
    assertThat(((Number) oldJson.get("cursor")).longValue()).isEqualTo(newMaxSeq);
    assertThat(brandIds(oldJson)).contains(newBrandId);

    MvcResult fenceClient =
        mockMvc
            .perform(
                get("/api/sync/catalog")
                    .cookie(aliceCookie)
                    .param("cursor", String.valueOf(fenceSeq)))
            .andExpect(status().isOk())
            .andReturn();
    Map<String, Object> fenceJson =
        JsonPath.read(fenceClient.getResponse().getContentAsString(), "$");
    assertThat(fenceJson.get("fullReset")).isEqualTo(false);
    assertThat(brandIds(fenceJson)).contains(newBrandId);

    MvcResult fresh =
        mockMvc
            .perform(get("/api/sync/catalog").cookie(bobCookie))
            .andExpect(status().isOk())
            .andReturn();
    Map<String, Object> freshJson = JsonPath.read(fresh.getResponse().getContentAsString(), "$");
    assertThat(freshJson.get("fullReset")).isEqualTo(true);
    assertThat(brandIds(freshJson)).contains(newBrandId);
  }

  @Test
  void emptyDatabaseWipeSucceedsWithFenceSeqTwo() throws Exception {
    assertThat(maxSeq()).isZero();
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ok").value(true));

    assertThat(count("SELECT COUNT(*) FROM sync_changes")).isEqualTo(1);
    Long seq = jdbcTemplate.queryForObject("SELECT seq FROM sync_changes", Long.class);
    assertThat(seq).isEqualTo(2L);
    assertThat(count("SELECT COUNT(*) FROM users")).isEqualTo(2);
    assertThat(count("SELECT COUNT(*) FROM user_sessions")).isEqualTo(2);

    // A client with cursor 0 gets a fullReset snapshot at the fence seq.
    MvcResult reset =
        mockMvc
            .perform(get("/api/sync/catalog").cookie(aliceCookie).param("cursor", "0"))
            .andExpect(status().isOk())
            .andReturn();
    Map<String, Object> resetJson = JsonPath.read(reset.getResponse().getContentAsString(), "$");
    assertThat(resetJson.get("fullReset")).isEqualTo(true);
    assertThat(((Number) resetJson.get("cursor")).longValue()).isEqualTo(2L);
    assertThat(resetJson.get("brands")).isEqualTo(List.of());
    assertThat(resetJson.get("editions")).isEqualTo(List.of());
  }

  @Test
  void catalogueWorksAfterWipe() throws Exception {
    seedComplex();
    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmPhrase\":\"WIPE ALL DATA\"}"))
        .andExpect(status().isOk());

    String brandId = createBrand(bobCookie, "Rebuilt Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Rebuilt Edition");

    mockMvc
        .perform(get("/api/catalog/brands").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[?(@.id == '" + brandId + "')]").isNotEmpty());
    MvcResult sync =
        mockMvc
            .perform(get("/api/sync/catalog").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn();
    Map<String, Object> syncJson = JsonPath.read(sync.getResponse().getContentAsString(), "$");
    assertThat(brandIds(syncJson)).contains(brandId);
    assertThat(editionIds(syncJson)).contains(editionId);
    assertThat(count("SELECT COUNT(*) FROM brands")).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM editions")).isEqualTo(1);
  }

  // --- Fixture ---

  private record Fixture(List<String> photoKeys) {}

  private Fixture seedComplex() throws Exception {
    String brandId = createBrand(bobCookie, "Wipe Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Standard");
    String secondEditionId = createEdition(bobCookie, flavourId, "Summer Edition");

    // EANs: one edition target, one flavour target.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "4006381333931",
        editionId,
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, flavour_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OPEN_FOOD_FACTS', ?, ?)",
        UUID.randomUUID().toString(),
        "4006381333932",
        flavourId,
        bobId,
        Timestamps.format(START));

    // Photos with real files on disk, one linked to a find.
    String photoId = insertPhotoWithFiles(editionId, aliceId);
    String secondPhotoId = insertPhotoWithFiles(secondEditionId, bobId);
    List<String> photoKeys = new ArrayList<>();
    for (String id : List.of(photoId, secondPhotoId)) {
      Map<String, Object> row =
          jdbcTemplate.queryForMap("SELECT file_key, preview_key FROM photos WHERE id = ?", id);
      photoKeys.add((String) row.get("file_key"));
      photoKeys.add((String) row.get("preview_key"));
    }
    insertFind(editionId, aliceId, photoId);
    insertFind(secondEditionId, bobId, secondPhotoId);

    jdbcTemplate.update(
        "INSERT INTO wishlist_items (user_id, edition_id, created_at) VALUES (?, ?, ?)",
        bobId,
        editionId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO content_revisions (id, entity_type, entity_id, field_name, old_value,"
            + " new_value, changed_by, changed_at) VALUES (?, 'BRAND', ?, 'name', 'Old', 'New', ?, ?)",
        UUID.randomUUID().toString(),
        brandId,
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by, merged_at)"
            + " VALUES (?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        secondEditionId,
        editionId,
        bobId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO catalog_admin_audit (id, action, edition_id, actor_id, created_at)"
            + " VALUES (?, 'EDITION_DELETE', ?, ?, ?)",
        UUID.randomUUID().toString(),
        editionId,
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO edition_standard_migration_report (flavour_id, brand_id, brand_name,"
            + " flavour_name, edition_ids, edition_names, edition_count, active_count, reported_at)"
            + " VALUES (?, ?, 'Wipe Brand', 'Original', ?, ?, 2, 2, ?)",
        flavourId,
        brandId,
        editionId + "," + secondEditionId,
        "Standard,Summer Edition",
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
            + " created_at) VALUES (?, 'FIND', ?, 'Alice', ?, ?)",
        UUID.randomUUID().toString(),
        aliceId,
        editionId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at) VALUES (?, 2025, '{}', ?)",
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO client_mutations (user_id, client_mutation_id, result_json, created_at)"
            + " VALUES (?, 'mut-1', '{}', ?)",
        bobId,
        Timestamps.format(START));

    String achievementCode =
        jdbcTemplate.queryForObject(
            "SELECT code FROM achievements ORDER BY sort_order LIMIT 1", String.class);
    jdbcTemplate.update(
        "INSERT INTO user_achievements (user_id, achievement_code, earned_at) VALUES (?, ?, ?)",
        aliceId,
        achievementCode,
        Timestamps.format(START));

    // Preserved user data.
    jdbcTemplate.update(
        "INSERT INTO passkeys (id, user_id, credential_id, public_key, algorithm, label, created_at)"
            + " VALUES (?, ?, 'cred-alice', 'key', 'ES256', 'Phone', ?)",
        UUID.randomUUID().toString(),
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO user_invites (id, token_hash, created_by, created_at, expires_at, used_at,"
            + " revoked_at) VALUES (?, ?, ?, ?, ?, NULL, NULL)",
        UUID.randomUUID().toString(),
        Crypto.hashToken("invite-" + UUID.randomUUID()),
        aliceId,
        Timestamps.format(START),
        Timestamps.format(START.plus(Duration.ofDays(7))));
    jdbcTemplate.update(
        "INSERT INTO recovery_tokens (id, user_id, token_hash, created_by, created_at, expires_at,"
            + " used_at) VALUES (?, ?, ?, ?, ?, ?, NULL)",
        UUID.randomUUID().toString(),
        bobId,
        Crypto.hashToken("recovery-" + UUID.randomUUID()),
        aliceId,
        Timestamps.format(START),
        Timestamps.format(START.plus(Duration.ofDays(7))));
    jdbcTemplate.update(
        "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)"
            + " VALUES (?, ?, 'https://push.example/alice', 'p256dh', 'auth', ?)",
        UUID.randomUUID().toString(),
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO notification_preferences (user_id, discoveries, finds, achievements, ranking,"
            + " last_notified_at, last_notified_rowid) VALUES (?, 1, 1, 0, 1, ?, 42)",
        aliceId,
        Timestamps.format(START.plus(Duration.ofHours(3))));
    jdbcTemplate.update(
        "INSERT INTO webauthn_challenges (id, user_id, invite_id, recovery_id, challenge_hash, kind,"
            + " consumed_at, attempts, created_at, expires_at) VALUES (?, ?, NULL, NULL, 'hash',"
            + " 'AUTHENTICATION', NULL, 0, ?, ?)",
        UUID.randomUUID().toString(),
        aliceId,
        Timestamps.format(START),
        Timestamps.format(START.plus(Duration.ofMinutes(5))));
    jdbcTemplate.update(
        "INSERT INTO app_metadata (key, value, updated_at) VALUES ('off_app_uuid_salt',"
            + " 'test-salt-value', ?)",
        Timestamps.format(START));

    return new Fixture(photoKeys);
  }

  // --- Helpers ---

  /** A JSON body longer than the controller's 100_000-byte cap. */
  private static String oversizedBody() {
    return "{\"confirmPhrase\":\"WIPE ALL DATA\",\"pad\":\"" + "x".repeat(100_001) + "\"}";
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

  private String insertPhotoWithFiles(String editionId, String userId) throws IOException {
    String id = UUID.randomUUID().toString();
    String fileKey = UUID.randomUUID() + ".jpg";
    String previewKey = "preview_" + UUID.randomUUID() + ".jpg";
    photoRepository.insert(
        new PhotoRepository.PhotoRecord(
            id,
            editionId,
            userId,
            fileKey,
            previewKey,
            100,
            10,
            100,
            100,
            false,
            clock.instant(),
            null));
    Files.write(PHOTOS_DIR.resolve(fileKey), new byte[] {1, 2, 3});
    Files.write(PHOTOS_DIR.resolve(previewKey), new byte[] {4, 5, 6});
    return id;
  }

  private void insertFind(String editionId, String userId, String photoId) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at, place_text)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'Zurich')",
        id,
        editionId,
        userId,
        photoId,
        Timestamps.format(START),
        Timestamps.format(START),
        Timestamps.format(START),
        Timestamps.format(START));
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", id, photoId);
  }

  private Map<String, Integer> wipedCounts() {
    Map<String, Integer> counts = new LinkedHashMap<>();
    for (String table : WIPED_TABLES) {
      counts.put(table, count("SELECT COUNT(*) FROM " + table));
    }
    return counts;
  }

  private long maxSeq() {
    Long value =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(seq),0) FROM sync_changes", Long.class);
    return value != null ? value : 0L;
  }

  private int count(String sql, Object... args) {
    return jdbcTemplate.queryForObject(sql, Integer.class, args);
  }

  @SuppressWarnings("unchecked")
  private static List<String> brandIds(Map<String, Object> syncJson) {
    List<String> ids = new ArrayList<>();
    for (Map<String, Object> brand : (List<Map<String, Object>>) syncJson.get("brands")) {
      ids.add((String) brand.get("id"));
    }
    return ids;
  }

  @SuppressWarnings("unchecked")
  private static List<String> editionIds(Map<String, Object> syncJson) {
    List<String> ids = new ArrayList<>();
    for (Map<String, Object> edition : (List<Map<String, Object>>) syncJson.get("editions")) {
      ids.add((String) edition.get("id"));
    }
    return ids;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-admin-wipe-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-admin-wipe-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
