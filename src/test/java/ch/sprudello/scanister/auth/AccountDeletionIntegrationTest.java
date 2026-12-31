package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.account.AccountDeletionService;
import jakarta.servlet.http.Cookie;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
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
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import({
  AccountDeletionIntegrationTest.ClockTestConfiguration.class,
  AccountDeletionIntegrationTest.RollbackTestConfiguration.class
})
class AccountDeletionIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-e9s1-", ".db");
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-e9s1-photos-");
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class ClockTestConfiguration {
    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  @TestConfiguration
  static class RollbackTestConfiguration {
    @Bean
    RollbackHelper rollbackHelper(AccountDeletionService deletionService) {
      return new RollbackHelper(deletionService);
    }
  }

  /** Calls deletion inside a transaction that then rolls back, to prove files survive. */
  static class RollbackHelper {
    private final AccountDeletionService deletionService;

    RollbackHelper(AccountDeletionService deletionService) {
      this.deletionService = deletionService;
    }

    @Transactional
    void deleteAndFail(String userId) {
      deletionService.deleteUser(userId);
      throw new RuntimeException("forced rollback");
    }
  }

  private MockMvc mockMvc;
  @Autowired private WebApplicationContext webApplicationContext;
  @Autowired private RequestLoggingFilter requestLoggingFilter;
  @Autowired private AuthFilter authFilter;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private MutableClock clock;
  @Autowired private RateLimiter rateLimiter;
  @Autowired private RollbackHelper rollbackHelper;

  @BeforeEach
  void resetDatabase() {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM wrapped_snapshots");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");
    try (var stream = Files.list(PHOTOS_DIR)) {
      stream.forEach(path -> {
        try {
          Files.deleteIfExists(path);
        } catch (Exception ignored) {
          // Best effort test cleanup.
        }
      });
    } catch (Exception ignored) {
      // Photos dir may not exist yet.
    }
    clock.set(START);
    rateLimiter.reset("auth:127.0.0.1");
    rateLimiter.reset("invite:127.0.0.1");
    rateLimiter.reset("recovery:127.0.0.1");
  }

  @Test
  void unauthenticatedDeleteIsRejected() throws Exception {
    mockMvc
        .perform(
            delete("/api/account")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void confirmationErrorsDoNotDelete() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String token = createSession(aliceId);

    mockMvc
        .perform(delete("/api/account").cookie(cookie(token)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{not json"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":42}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("CONFIRMATION_MISMATCH"));

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"alice\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("CONFIRMATION_MISMATCH"));

    assertThat(count("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", aliceId))
        .isEqualTo(1);
  }

  @Test
  void selfDeleteKeepsDiscovererFindAndRemovesEverythingElse() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String bobId = createUser("Bob", "MEMBER");
    String aliceToken = createSession(aliceId);
    String bobToken = createSession(bobId);

    String edition1 = createEdition("Edition One", aliceId);
    String edition2 = createEdition("Edition Two", aliceId);

    String alicePhoto1 = createPhoto(aliceId, edition1, true);
    String bobPhoto1 = createPhoto(bobId, edition1, false);
    String bobPhoto2 = createPhoto(bobId, edition2, true);
    String alicePhoto2 = createPhoto(aliceId, edition2, false);

    // Alice discovers edition 1 (earliest find with photo); Bob discovers edition 2.
    createFind(aliceId, edition1, alicePhoto1, "2026-01-02T10:00:00Z");
    createFind(bobId, edition1, bobPhoto1, "2026-01-03T10:00:00Z");
    createFind(bobId, edition2, bobPhoto2, "2026-01-02T09:00:00Z");
    createFind(aliceId, edition2, alicePhoto2, "2026-01-04T10:00:00Z");

    jdbcTemplate.update(
        "INSERT INTO wishlist_items (user_id, edition_id, created_at) VALUES (?, ?, ?)",
        aliceId,
        edition1,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        aliceId,
        "https://push.example/alice",
        "p256dh",
        "auth",
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO passkeys (id, user_id, credential_id, public_key, algorithm, label, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        aliceId,
        "cred-alice",
        "key",
        "ES256",
        "Phone",
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO achievements (code, name, description, icon, tier, rule_type, rule_config, sort_order)"
            + " VALUES ('FIRST_FIND', 'First', 'desc', 'icon', 'BRONZE', 'COUNT', '{}', 1)");
    jdbcTemplate.update(
        "INSERT INTO user_achievements (user_id, achievement_code, earned_at) VALUES (?, 'FIRST_FIND', ?)",
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO notification_preferences (user_id, finds) VALUES (?, 1)", aliceId);
    jdbcTemplate.update(
        "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at) VALUES (?, 2025, '{}', ?)",
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id, created_at)"
            + " VALUES (?, 'FIND', ?, 'Alice', ?, ?)",
        UUID.randomUUID().toString(),
        aliceId,
        edition1,
        Timestamps.format(START));

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());

    // User anonymised; personal data gone.
    assertThat(queryString("SELECT display_name FROM users WHERE id = ?", aliceId))
        .isEqualTo("Former member");
    assertThat(queryString("SELECT deleted_at FROM users WHERE id = ?", aliceId)).isNotNull();
    assertThat(count("SELECT COUNT(*) FROM user_sessions WHERE user_id = ?", aliceId)).isZero();
    assertThat(count("SELECT COUNT(*) FROM passkeys WHERE user_id = ?", aliceId)).isZero();
    assertThat(count("SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?", aliceId))
        .isZero();
    assertThat(count("SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", aliceId)).isZero();
    assertThat(count("SELECT COUNT(*) FROM user_achievements WHERE user_id = ?", aliceId)).isZero();
    assertThat(count("SELECT COUNT(*) FROM notification_preferences WHERE user_id = ?", aliceId))
        .isZero();
    assertThat(count("SELECT COUNT(*) FROM wrapped_snapshots WHERE user_id = ?", aliceId)).isZero();

    // Discoverer find + title photo kept; other find and extra photo removed.
    assertThat(
            count(
                "SELECT COUNT(*) FROM finds WHERE user_id = ? AND edition_id = ?",
                aliceId,
                edition1))
        .isEqualTo(1);
    assertThat(
            count(
                "SELECT COUNT(*) FROM finds WHERE user_id = ? AND edition_id = ?",
                aliceId,
                edition2))
        .isZero();
    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", alicePhoto1)).isEqualTo(1);
    assertThat(queryInt("SELECT is_title FROM photos WHERE id = ?", alicePhoto1)).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", alicePhoto2)).isZero();
    // Bob untouched, and edition 2 title recomputed to Bob's photo.
    assertThat(count("SELECT COUNT(*) FROM finds WHERE user_id = ?", bobId)).isEqualTo(2);
    assertThat(count("SELECT COUNT(*) FROM photos WHERE user_id = ?", bobId)).isEqualTo(2);
    assertThat(queryInt("SELECT is_title FROM photos WHERE id = ?", bobPhoto2)).isEqualTo(1);

    // Feed anonymised, sync changes recorded.
    assertThat(
            queryString("SELECT actor_name_snapshot FROM feed_events WHERE actor_user_id IS NULL"))
        .isEqualTo("Former member");
    assertThat(
            count(
                "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'USER' AND entity_id = ?",
                aliceId))
        .isGreaterThanOrEqualTo(1);
    assertThat(
            count(
                "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'EDITION' AND entity_id = ?",
                edition2))
        .isGreaterThanOrEqualTo(1);

    // Old cookie no longer authenticates; former-member collection is empty; ranking excludes
    // Alice.
    mockMvc
        .perform(get("/api/collections/me").cookie(cookie(aliceToken)))
        .andExpect(status().isUnauthorized());
    mockMvc
        .perform(get("/api/collections/" + aliceId).cookie(cookie(bobToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.user.formerMember").value(true))
        .andExpect(jsonPath("$.items").isEmpty());
    mockMvc
        .perform(get("/api/ranking").cookie(cookie(bobToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[?(@.user.id == '" + aliceId + "')]").isEmpty());

    // The old display name is free again.
    createUser("Alice", "MEMBER");
  }

  @Test
  void lastActiveAdminCannotSelfDelete() throws Exception {
    String adminId = createUser("Admin", "ADMIN");
    String token = createSession(adminId);
    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Admin\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("LAST_ADMIN"));
    assertThat(count("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", adminId))
        .isEqualTo(1);
  }

  @Test
  void adminDeleteUsesSharedServiceWithoutConfirmation() throws Exception {
    String adminId = createUser("Admin", "ADMIN");
    String aliceId = createUser("Alice", "MEMBER");
    String adminToken = createSession(adminId);
    String edition = createEdition("Edition One", aliceId);
    String photo = createPhoto(aliceId, edition, true);
    createFind(aliceId, edition, photo, "2026-01-02T10:00:00Z");

    mockMvc
        .perform(delete("/api/admin/users/" + aliceId).cookie(cookie(adminToken)))
        .andExpect(status().isNoContent());

    assertThat(queryString("SELECT display_name FROM users WHERE id = ?", aliceId))
        .isEqualTo("Former member");
    // Discoverer find and title photo survive an admin delete too.
    assertThat(count("SELECT COUNT(*) FROM finds WHERE user_id = ?", aliceId)).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", photo)).isEqualTo(1);
  }

  @Test
  void deletionRemovesClientMutationsContainingPersonalData() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String bobId = createUser("Bob", "MEMBER");
    String aliceToken = createSession(aliceId);
    jdbcTemplate.update(
        "INSERT INTO client_mutations (user_id, client_mutation_id, result_json, created_at)"
            + " VALUES (?, ?, ?, ?)",
        aliceId,
        "mut-1",
        "{\"placeText\":\"Alice secret place\",\"displayName\":\"Alice\"}",
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO client_mutations (user_id, client_mutation_id, result_json, created_at)"
            + " VALUES (?, ?, ?, ?)",
        bobId,
        "mut-1",
        "{\"placeText\":\"Bob place\"}",
        Timestamps.format(START));

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());

    assertThat(count("SELECT COUNT(*) FROM client_mutations WHERE user_id = ?", aliceId)).isZero();
    assertThat(jdbcTemplate.queryForList("SELECT result_json FROM client_mutations", String.class))
        .noneMatch(json -> json.contains("Alice secret place") || json.contains("\"Alice\""));
    assertThat(count("SELECT COUNT(*) FROM client_mutations WHERE user_id = ?", bobId))
        .isEqualTo(1);
  }

  @Test
  void deletionDeletesRemovedPhotoFilesAfterCommitButKeepsTitlePhotoFiles() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String bobId = createUser("Bob", "MEMBER");
    String aliceToken = createSession(aliceId);
    String edition = createEdition("Edition One", aliceId);
    String keptKey = UUID.randomUUID() + ".jpg";
    String keptPreviewKey = "preview_" + UUID.randomUUID() + ".jpg";
    String removedKey = UUID.randomUUID() + ".jpg";
    String removedPreviewKey = "preview_" + UUID.randomUUID() + ".jpg";
    String bobKey = UUID.randomUUID() + ".jpg";
    String bobPreviewKey = "preview_" + UUID.randomUUID() + ".jpg";
    String keptPhoto = createPhotoWithKeys(aliceId, edition, true, keptKey, keptPreviewKey);
    String removedPhoto =
        createPhotoWithKeys(aliceId, edition, false, removedKey, removedPreviewKey);
    String bobPhoto = createPhotoWithKeys(bobId, edition, false, bobKey, bobPreviewKey);
    createFind(aliceId, edition, keptPhoto, "2026-01-02T10:00:00Z");
    createFind(bobId, edition, bobPhoto, "2026-01-03T10:00:00Z");
    for (String key :
        List.of(keptKey, keptPreviewKey, removedKey, removedPreviewKey, bobKey, bobPreviewKey)) {
      Files.write(PHOTOS_DIR.resolve(key), new byte[] {1, 2, 3});
    }

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());

    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", removedPhoto)).isZero();
    // Bob's non-title photo row is untouched.
    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", bobPhoto)).isEqualTo(1);
    assertThat(Files.exists(PHOTOS_DIR.resolve(removedKey))).isFalse();
    assertThat(Files.exists(PHOTOS_DIR.resolve(removedPreviewKey))).isFalse();
    assertThat(Files.exists(PHOTOS_DIR.resolve(keptKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(keptPreviewKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(bobKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(bobPreviewKey))).isTrue();
  }

  @Test
  void rollbackKeepsPhotoRowsAndFiles() {
    String aliceId = createUser("Alice", "MEMBER");
    String bobId = createUser("Bob", "MEMBER");
    String edition = createEdition("Edition One", aliceId);
    String bobKey = UUID.randomUUID() + ".jpg";
    String bobPreviewKey = "preview_" + UUID.randomUUID() + ".jpg";
    String aliceKey = UUID.randomUUID() + ".jpg";
    String alicePreviewKey = "preview_" + UUID.randomUUID() + ".jpg";
    String aliceExtraKey = UUID.randomUUID() + ".jpg";
    String aliceExtraPreviewKey = "preview_" + UUID.randomUUID() + ".jpg";
    String bobPhoto = createPhotoWithKeys(bobId, edition, true, bobKey, bobPreviewKey);
    String alicePhoto = createPhotoWithKeys(aliceId, edition, false, aliceKey, alicePreviewKey);
    String aliceExtraPhoto =
        createPhotoWithKeys(aliceId, edition, false, aliceExtraKey, aliceExtraPreviewKey);
    // Bob is the earlier discoverer, so on commit Alice's find/photo and her extra photo
    // would be removed and their files deleted after commit. A rollback must keep all of it.
    createFind(bobId, edition, bobPhoto, "2026-01-02T10:00:00Z");
    createFind(aliceId, edition, alicePhoto, "2026-01-03T10:00:00Z");
    try {
      for (String key :
          List.of(
              bobKey,
              bobPreviewKey,
              aliceKey,
              alicePreviewKey,
              aliceExtraKey,
              aliceExtraPreviewKey)) {
        Files.write(PHOTOS_DIR.resolve(key), new byte[] {1, 2, 3});
      }
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }

    assertThatThrownBy(() -> rollbackHelper.deleteAndFail(aliceId))
        .isInstanceOf(RuntimeException.class)
        .hasMessage("forced rollback");

    // DB rolled back: user still active, finds and photo rows still present.
    assertThat(count("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", aliceId))
        .isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM finds WHERE user_id = ?", aliceId)).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM finds WHERE user_id = ?", bobId)).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", alicePhoto)).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", aliceExtraPhoto)).isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM photos WHERE id = ?", bobPhoto)).isEqualTo(1);
    // File deletion is after-commit only, so the non-kept photos' files survive the rollback.
    assertThat(Files.exists(PHOTOS_DIR.resolve(aliceKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(alicePreviewKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(aliceExtraKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(aliceExtraPreviewKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(bobKey))).isTrue();
    assertThat(Files.exists(PHOTOS_DIR.resolve(bobPreviewKey))).isTrue();
  }

  @Test
  void keptDiscovererFindClearsPlaceButKeepsAttributionAndDiscoveryTime() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String bobId = createUser("Bob", "MEMBER");
    String aliceToken = createSession(aliceId);
    String bobToken = createSession(bobId);
    String edition = createEdition("Edition One", aliceId);
    String alicePhoto = createPhoto(aliceId, edition, true);
    String bobPhoto = createPhoto(bobId, edition, false);
    createFindWithPlace(
        aliceId, edition, alicePhoto, "2026-01-02T10:00:00Z", "Alice secret spot", "DE", 10);
    createFindWithPlace(bobId, edition, bobPhoto, "2026-01-03T10:00:00Z", "Bob spot", "FR", 0);

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());

    assertThat(queryString("SELECT place_text FROM finds WHERE user_id = ?", aliceId)).isNull();
    assertThat(queryString("SELECT place_country FROM finds WHERE user_id = ?", aliceId)).isNull();
    assertThat(queryString("SELECT effective_found_at FROM finds WHERE user_id = ?", aliceId))
        .isEqualTo("2026-01-02T10:00:00Z");
    assertThat(queryString("SELECT place_text FROM finds WHERE user_id = ?", bobId))
        .isEqualTo("Bob spot");

    mockMvc
        .perform(get("/api/catalog/editions/" + edition).cookie(cookie(bobToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererName").value("Former member"))
        .andExpect(jsonPath("$.discovererEffectiveFoundAt").value("2026-01-02T10:00:00.000Z"))
        .andExpect(jsonPath("$.points.activeBonus").value(false))
        .andExpect(jsonPath("$.ownerCount").value(1));
  }

  @Test
  void mergedAliasDiscovererRetentionSyncsCanonicalEdition() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String bobId = createUser("Bob", "MEMBER");
    String aliceToken = createSession(aliceId);
    String bobToken = createSession(bobId);
    String canonical = createEdition("Canonical", aliceId);
    String alias = createEdition("Alias", aliceId);
    mergeEdition(alias, canonical, bobId);
    String alicePhoto = createPhoto(aliceId, alias, true);
    String bobPhoto = createPhoto(bobId, canonical, false);
    createFindWithPlace(
        aliceId, alias, alicePhoto, "2026-01-02T10:00:00Z", "Alice alias spot", "DE", 10);
    createFindWithPlace(bobId, canonical, bobPhoto, "2026-01-03T10:00:00Z", "Bob spot", "FR", 0);

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());

    // Kept find stays on the alias; title photo stays Alice's.
    assertThat(
            count(
                "SELECT COUNT(*) FROM finds WHERE user_id = ? AND edition_id = ?", aliceId, alias))
        .isEqualTo(1);
    assertThat(queryInt("SELECT is_title FROM photos WHERE id = ?", alicePhoto)).isEqualTo(1);
    assertThat(
            count(
                "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'EDITION' AND entity_id = ?",
                canonical))
        .isGreaterThanOrEqualTo(1);

    mockMvc
        .perform(get("/api/sync/catalog").param("cursor", "0").cookie(cookie(bobToken)))
        .andExpect(status().isOk())
        .andExpect(
            jsonPath("$.editions[?(@.id == '" + canonical + "')].discovererName")
                .value(org.hamcrest.Matchers.hasItem("Former member")))
        .andExpect(
            jsonPath("$.editions[?(@.id == '" + canonical + "')].ownerCount")
                .value(org.hamcrest.Matchers.hasItem(1)))
        .andExpect(
            jsonPath("$.editions[?(@.id == '" + canonical + "')].points.activeBonus")
                .value(org.hamcrest.Matchers.hasItem(false)));
  }

  @Test
  void deletionRemovesRecoveryTokensAndChallenges() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String aliceToken = createSession(aliceId);
    String recoveryToken = createRecoveryToken(aliceId, aliceId);
    jdbcTemplate.update(
        "INSERT INTO webauthn_challenges (id, user_id, invite_id, recovery_id, challenge_hash, kind,"
            + " consumed_at, attempts, created_at, expires_at) VALUES (?, ?, NULL, NULL, 'hash',"
            + " 'AUTHENTICATION', NULL, 0, ?, ?)",
        UUID.randomUUID().toString(),
        aliceId,
        Timestamps.format(START),
        Timestamps.format(START.plus(Duration.ofMinutes(5))));

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());

    assertThat(count("SELECT COUNT(*) FROM recovery_tokens WHERE user_id = ?", aliceId)).isZero();
    assertThat(count("SELECT COUNT(*) FROM webauthn_challenges WHERE user_id = ?", aliceId))
        .isZero();
    mockMvc
        .perform(get("/recover/" + recoveryToken))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("RECOVERY_INVALID"));
  }

  @Test
  void inviteFromDeletedAdminStaysUsableAndOldNameCanBeReused() throws Exception {
    String adminId = createUser("Admin", "ADMIN");
    String otherAdminId = createUser("Admin Two", "ADMIN");
    String aliceId = createUser("Alice", "MEMBER");
    String otherAdminToken = createSession(otherAdminId);
    String aliceToken = createSession(aliceId);
    String inviteToken = createInvite(adminId);

    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());
    mockMvc
        .perform(delete("/api/admin/users/" + adminId).cookie(cookie(otherAdminToken)))
        .andExpect(status().isNoContent());

    // Invite created by the deleted admin remains valid; the deleted user's name is free
    // for a new registration via invite accept (challenge issuance, not DISPLAY_NAME_TAKEN).
    mockMvc.perform(get("/invite/" + inviteToken)).andExpect(status().isOk());
    mockMvc
        .perform(
            post("/invite/" + inviteToken + "/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"Alice\"}"))
        .andExpect(status().isOk());
  }

  @Test
  void duplicateFormerMemberRowsAllowed() throws Exception {
    String aliceId = createUser("Alice", "MEMBER");
    String bobId = createUser("Bob", "MEMBER");
    String aliceToken = createSession(aliceId);
    String bobToken = createSession(bobId);
    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(aliceToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Alice\"}"))
        .andExpect(status().isNoContent());
    mockMvc
        .perform(
            delete("/api/account")
                .cookie(cookie(bobToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"confirmDisplayName\":\"Bob\"}"))
        .andExpect(status().isNoContent());
    assertThat(count("SELECT COUNT(*) FROM users WHERE display_name = 'Former member'"))
        .isEqualTo(2);
  }

  private String createUser(String displayName, String role) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO users (id, display_name, role, created_at) VALUES (?, ?, ?, ?)",
        id,
        displayName,
        role,
        Timestamps.format(START));
    return id;
  }

  private String createSession(String userId) {
    String token = "raw-" + UUID.randomUUID();
    jdbcTemplate.update(
        "INSERT INTO user_sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        userId,
        Crypto.hashToken(token),
        Timestamps.format(START),
        Timestamps.format(START.plus(Duration.ofHours(720))));
    return token;
  }

  private String createEdition(String name, String creatorId) {
    String brandId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, ?, ?)",
        brandId,
        "Brand " + name,
        "brand-" + name.toLowerCase().replace(' ', '-'),
        creatorId,
        Timestamps.format(START),
        Timestamps.format(START));
    // created_by must reference a user; fix up with a real user row if needed.
    String flavourId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?)",
        flavourId,
        brandId,
        "Flavour " + name,
        "flavour-" + name.toLowerCase().replace(' ', '-'),
        creatorId,
        Timestamps.format(START),
        Timestamps.format(START));
    String editionId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, name, normalized_name, created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?)",
        editionId,
        flavourId,
        name,
        name.toLowerCase().replace(' ', '-'),
        creatorId,
        Timestamps.format(START),
        Timestamps.format(START));
    return editionId;
  }

  private String createPhoto(String userId, String editionId, boolean isTitle) {
    String id = UUID.randomUUID().toString();
    return createPhotoWithKeys(
        userId, editionId, isTitle, "photos/" + id + ".jpg", "photos/" + id + "-preview.jpg");
  }

  private String createPhotoWithKeys(
      String userId, String editionId, boolean isTitle, String fileKey, String previewKey) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes, preview_bytes,"
            + " width, height, is_title, created_at) VALUES (?, ?, ?, ?, ?, 100, 10, 100, 100, ?, ?)",
        id,
        editionId,
        userId,
        fileKey,
        previewKey,
        isTitle ? 1 : 0,
        Timestamps.format(START));
    return id;
  }

  private void createFind(String userId, String editionId, String photoId, String effectiveAt) {
    createFindWithPlace(userId, editionId, photoId, effectiveAt, null, null, 0);
  }

  private void createFindWithPlace(
      String userId,
      String editionId,
      String photoId,
      String effectiveAt,
      String placeText,
      String placeCountry,
      int discoveryBonus) {
    String findId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, effective_found_at, received_at,"
            + " place_text, place_country, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        findId,
        editionId,
        userId,
        photoId,
        effectiveAt,
        effectiveAt,
        placeText,
        placeCountry,
        discoveryBonus,
        Timestamps.format(START));
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", findId, photoId);
  }

  private void mergeEdition(String aliasId, String canonicalId, String mergedBy) {
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", canonicalId, aliasId);
    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by, merged_at)"
            + " VALUES (?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        aliasId,
        canonicalId,
        mergedBy,
        Timestamps.format(START));
  }

  private String createRecoveryToken(String userId, String createdBy) {
    String token = "recovery-" + UUID.randomUUID();
    jdbcTemplate.update(
        "INSERT INTO recovery_tokens (id, user_id, token_hash, created_by, created_at, expires_at,"
            + " used_at) VALUES (?, ?, ?, ?, ?, ?, NULL)",
        UUID.randomUUID().toString(),
        userId,
        Crypto.hashToken(token),
        createdBy,
        Timestamps.format(START),
        Timestamps.format(START.plus(Duration.ofDays(7))));
    return token;
  }

  private String createInvite(String createdBy) {
    String token = "invite-" + UUID.randomUUID();
    jdbcTemplate.update(
        "INSERT INTO user_invites (id, token_hash, created_by, created_at, expires_at, used_at,"
            + " revoked_at) VALUES (?, ?, ?, ?, ?, NULL, NULL)",
        UUID.randomUUID().toString(),
        Crypto.hashToken(token),
        createdBy,
        Timestamps.format(START),
        Timestamps.format(START.plus(Duration.ofDays(7))));
    return token;
  }

  private static Cookie cookie(String token) {
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  private int count(String sql, Object... args) {
    return jdbcTemplate.queryForObject(sql, Integer.class, args);
  }

  private String queryString(String sql, Object... args) {
    return jdbcTemplate.queryForObject(sql, String.class, args);
  }

  private int queryInt(String sql, Object... args) {
    return jdbcTemplate.queryForObject(sql, Integer.class, args);
  }
}
