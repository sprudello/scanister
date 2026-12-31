package ch.sprudello.scanister.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for catalogue typo corrections and revision history (E3-S2). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(CorrectionIntegrationTest.CorrectionTestConfiguration.class)
class CorrectionIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class CorrectionTestConfiguration {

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

    // Clear tables in FK-safe order. content_revisions.changed_by references users(id), so it is
    // deleted before users; finds/photos are unlinked and cleared before editions.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");

    // Clear auth tables.
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");

    clock.set(START);

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    String aliceToken = sessionService.createSession(aliceId);
    String bobToken = sessionService.createSession(bobId);
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, aliceToken);
    bobCookie = new Cookie(SessionService.COOKIE_NAME, bobToken);

    // The user inserts above record USER change rows; clear them so each test starts with an empty
    // change log. Reset the AUTOINCREMENT sequence too, so cursor arithmetic stays deterministic.
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- Migration and authentication ---

  @Test
  void contentRevisionsTableExistsWithExpectedColumns() throws Exception {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM pragma_table_info('content_revisions') WHERE name IN"
                + " ('id','entity_type','entity_id','field_name','old_value','new_value',"
                + " 'changed_by','changed_at')",
            Integer.class);
    assertThat(count).isEqualTo(8);

    // The entity index exists (used by the revisions lookup).
    Integer indexes =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index'"
                + " AND tbl_name = 'content_revisions' AND name = 'idx_content_revisions_entity'",
            Integer.class);
    assertThat(indexes).isEqualTo(1);
  }

  @Test
  void correctionEndpointsRequireAuthentication() throws Exception {
    mockMvc
        .perform(
            patch("/api/catalog/brands/some-id")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(
            patch("/api/catalog/flavours/some-id")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Original\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(
            patch("/api/catalog/editions/some-id")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"250ml\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(get("/api/catalog/brands/some-id/revisions"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(get("/api/catalog/flavours/some-id/revisions"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(get("/api/catalog/editions/some-id/revisions"))
        .andExpect(status().isUnauthorized());
  }

  // --- Any member can correct names ---

  @Test
  void memberCanCorrectBrandFlavourAndEditionNames() throws Exception {
    String brandId = createBrand(bobCookie, "red bull");
    String flavourId = createFlavour(bobCookie, brandId, "origional");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    // Brand: Bob (MEMBER) corrects the name.
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(brandId))
        .andExpect(jsonPath("$.name").value("Red Bull"))
        .andExpect(jsonPath("$.normalizedName").value("red bull"))
        .andExpect(jsonPath("$.updatedAt").value(Timestamps.format(START)))
        .andExpect(jsonPath("$.source").value("OURS"))
        .andExpect(jsonPath("$.createdBy").value(bobId))
        .andExpect(jsonPath("$.createdAt").isNotEmpty());

    // Flavour.
    clock.advance(Duration.ofMinutes(1));
    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Original\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(flavourId))
        .andExpect(jsonPath("$.brandId").value(brandId))
        .andExpect(jsonPath("$.name").value("Original"))
        .andExpect(jsonPath("$.normalizedName").value("original"))
        .andExpect(
            jsonPath("$.updatedAt").value(Timestamps.format(START.plus(Duration.ofMinutes(1)))));

    // Edition.
    clock.advance(Duration.ofMinutes(1));
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"250 ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.name").value("250 ml"))
        .andExpect(jsonPath("$.normalizedName").value("250 ml"))
        .andExpect(
            jsonPath("$.updatedAt").value(Timestamps.format(START.plus(Duration.ofMinutes(2)))));

    // GET endpoints show the updated names.
    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Red Bull"));
    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Original"));
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("250 ml"));

    // DB rows updated: normalized_name and updated_at.
    Map<String, Object> brandRow =
        jdbcTemplate.queryForMap(
            "SELECT name, normalized_name, updated_at FROM brands WHERE id = ?", brandId);
    assertThat(brandRow).containsEntry("name", "Red Bull");
    assertThat(brandRow).containsEntry("normalized_name", "red bull");
    assertThat(brandRow).containsEntry("updated_at", Timestamps.format(START));

    Map<String, Object> flavourRow =
        jdbcTemplate.queryForMap(
            "SELECT name, normalized_name, updated_at FROM flavours WHERE id = ?", flavourId);
    assertThat(flavourRow).containsEntry("name", "Original");
    assertThat(flavourRow).containsEntry("normalized_name", "original");
    assertThat(flavourRow)
        .containsEntry("updated_at", Timestamps.format(START.plus(Duration.ofMinutes(1))));

    Map<String, Object> editionRow =
        jdbcTemplate.queryForMap(
            "SELECT name, normalized_name, updated_at FROM editions WHERE id = ?", editionId);
    assertThat(editionRow).containsEntry("name", "250 ml");
    assertThat(editionRow).containsEntry("normalized_name", "250 ml");
    assertThat(editionRow)
        .containsEntry("updated_at", Timestamps.format(START.plus(Duration.ofMinutes(2))));
  }

  // --- Revision history ---

  @Test
  void revisionAppendedWithOldNewEditorAndField() throws Exception {
    String brandId = createBrand(bobCookie, "red bull");

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isOk());

    // DB row: field_name is "name", old/new values, editor and time recorded.
    Map<String, Object> revision =
        jdbcTemplate.queryForMap(
            "SELECT entity_type, entity_id, field_name, old_value, new_value, changed_by,"
                + " changed_at FROM content_revisions");
    assertThat(revision).containsEntry("entity_type", "BRAND");
    assertThat(revision).containsEntry("entity_id", brandId);
    assertThat(revision).containsEntry("field_name", "name");
    assertThat(revision).containsEntry("old_value", "red bull");
    assertThat(revision).containsEntry("new_value", "Red Bull");
    assertThat(revision).containsEntry("changed_by", aliceId);
    assertThat(revision)
        .containsEntry("changed_at", Timestamps.format(START.plus(Duration.ofHours(1))));

    // Revisions endpoint returns the revision with the editor display name.
    mockMvc
        .perform(get("/api/catalog/brands/" + brandId + "/revisions").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].entityType").value("BRAND"))
        .andExpect(jsonPath("$[0].entityId").value(brandId))
        .andExpect(jsonPath("$[0].fieldName").value("name"))
        .andExpect(jsonPath("$[0].oldValue").value("red bull"))
        .andExpect(jsonPath("$[0].newValue").value("Red Bull"))
        .andExpect(jsonPath("$[0].changedBy").value(aliceId))
        .andExpect(jsonPath("$[0].changedByName").value("Alice"))
        .andExpect(
            jsonPath("$[0].changedAt").value(Timestamps.format(START.plus(Duration.ofHours(1)))));
  }

  @Test
  void revisionsReturnedNewestFirst() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bul\"}"))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isOk());

    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(count).isEqualTo(2);

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId + "/revisions").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        // Newest first: the second edit (Red Bull by Bob) comes before the first (Red Bul by
        // Alice).
        .andExpect(jsonPath("$[0].oldValue").value("Red Bul"))
        .andExpect(jsonPath("$[0].newValue").value("Red Bull"))
        .andExpect(jsonPath("$[0].changedBy").value(bobId))
        .andExpect(jsonPath("$[1].oldValue").value("Red Bull"))
        .andExpect(jsonPath("$[1].newValue").value("Red Bul"))
        .andExpect(jsonPath("$[1].changedBy").value(aliceId));
  }

  @Test
  void revisionShowsFormerMemberWhenEditorSoftDeleted() throws Exception {
    String brandId = createBrand(bobCookie, "red bull");

    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isOk());

    // Soft-delete Bob via the admin endpoint: his revision entry now shows "Former member".
    mockMvc
        .perform(delete("/api/admin/users/" + bobId).cookie(aliceCookie))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].changedByName").value("Former member"));
  }

  // --- No-op corrections ---

  @Test
  void noOpCorrectionChangesNothing() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    long baseline = maxSeq();

    // Brand no-op with surrounding whitespace: trimmed name equals current name.
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"  Red Bull  \"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Red Bull"))
        .andExpect(jsonPath("$.updatedAt").value(Timestamps.format(START)));

    // Flavour no-op: updated_at untouched, nothing recorded.
    String flavourUpdatedAt =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM flavours WHERE id = ?", String.class, flavourId);
    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Original\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Original"));

    // Edition no-op.
    String editionUpdatedAt =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionId);
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"250ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("250ml"));

    // No revisions, no sync changes, updated_at untouched for all three.
    Integer revisions =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(revisions).isZero();
    assertThat(maxSeq()).isEqualTo(baseline);

    String brandUpdatedAt =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM brands WHERE id = ?", String.class, brandId);
    assertThat(brandUpdatedAt).isEqualTo(Timestamps.format(START));
    assertThat(flavourUpdatedAt).isEqualTo(Timestamps.format(START));
    assertThat(editionUpdatedAt).isEqualTo(Timestamps.format(START));
  }

  // --- Normalization-preserving corrections ---

  @Test
  void caseCorrectionWithSameNormalizedNameAllowed() throws Exception {
    String brandId = createBrand(bobCookie, "red bull");

    clock.advance(Duration.ofMinutes(30));
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Red Bull"))
        .andExpect(jsonPath("$.normalizedName").value("red bull"));

    // Name updated, revision appended, normalized unchanged; no duplicate self conflict.
    Map<String, Object> row =
        jdbcTemplate.queryForMap(
            "SELECT name, normalized_name, updated_at FROM brands WHERE id = ?", brandId);
    assertThat(row).containsEntry("name", "Red Bull");
    assertThat(row).containsEntry("normalized_name", "red bull");
    assertThat(row)
        .containsEntry("updated_at", Timestamps.format(START.plus(Duration.ofMinutes(30))));

    Integer revisions =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(revisions).isEqualTo(1);

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId + "/revisions").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].oldValue").value("red bull"))
        .andExpect(jsonPath("$[0].newValue").value("Red Bull"));
  }

  // --- Validation ---

  @Test
  void invalidNamesRejectedWithValidationError() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    long baseline = maxSeq();

    // Blank / empty / whitespace.
    for (String name : new String[] {"", "   ", "\u00A0"}) {
      mockMvc
          .perform(
              patch("/api/catalog/brands/" + brandId)
                  .cookie(aliceCookie)
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"name\":\"" + name + "\"}"))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    // More than 120 code points.
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"" + "a".repeat(121) + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Punctuation-only name.
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"!!!\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Missing name.
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Non-string name.
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":123}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No revision or sync change recorded on any failure.
    Integer revisions =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(revisions).isZero();
    assertThat(maxSeq()).isEqualTo(baseline);

    String name =
        jdbcTemplate.queryForObject("SELECT name FROM brands WHERE id = ?", String.class, brandId);
    assertThat(name).isEqualTo("Red Bull");
  }

  // --- Duplicates ---

  @Test
  void duplicateBrandRenameRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    createBrand(bobCookie, "Coca-Cola");
    long baseline = maxSeq();

    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"coca cola\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_BRAND"));

    // No revision or change recorded; name unchanged.
    Integer revisions =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(revisions).isZero();
    assertThat(maxSeq()).isEqualTo(baseline);
    String name =
        jdbcTemplate.queryForObject("SELECT name FROM brands WHERE id = ?", String.class, brandId);
    assertThat(name).isEqualTo("Red Bull");
  }

  @Test
  void duplicateFlavourRenameRejectedButAllowedUnderDifferentBrand() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String otherFlavourId = createFlavour(bobCookie, brandId, "Zero");
    long baseline = maxSeq();

    // Rename to an existing flavour under the same brand: conflict.
    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"zero\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_FLAVOUR"));

    // Same name under a different brand is allowed.
    createBrand(bobCookie, "Coca-Cola");
    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Zero Sugar\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Zero Sugar"));

    // The rejected rename left no revision or change row; only the successful one did.
    Integer revisions =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(revisions).isEqualTo(1);
    assertThat(maxSeq()).isGreaterThan(baseline);
    String name =
        jdbcTemplate.queryForObject(
            "SELECT name FROM flavours WHERE id = ?", String.class, flavourId);
    assertThat(name).isEqualTo("Zero Sugar");
    // The conflicting flavour keeps its name.
    String otherName =
        jdbcTemplate.queryForObject(
            "SELECT name FROM flavours WHERE id = ?", String.class, otherFlavourId);
    assertThat(otherName).isEqualTo("Zero");
  }

  @Test
  void duplicateEditionRenameRejectedWithExistingEditionId() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");
    String otherEditionId = createEdition(bobCookie, flavourId, "330ml");
    long baseline = maxSeq();

    // Rename to an existing edition under the same flavour: conflict with details.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"330ml\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"))
        .andExpect(jsonPath("$.error.existingEditionId").value(otherEditionId));

    // Same normalized name under a different flavour is allowed: rename an edition of the other
    // flavour to the exact same normalized name "330ml" and expect success.
    String otherFlavourId = createFlavour(bobCookie, brandId, "Zero");
    String otherEditionId2 = createEdition(bobCookie, otherFlavourId, "Other Edition");
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + otherEditionId2)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("330ml"))
        .andExpect(jsonPath("$.normalizedName").value("330ml"));

    // The one successful cross-flavour rename recorded one revision; the conflicting same-flavour
    // rename left none.
    Integer revisions =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(revisions).isEqualTo(1);
    assertThat(maxSeq()).isGreaterThan(baseline);
    String name =
        jdbcTemplate.queryForObject(
            "SELECT name FROM editions WHERE id = ?", String.class, editionId);
    assertThat(name).isEqualTo("250ml");
  }

  // --- Merged aliases ---

  @Test
  void mergedEditionAliasRejectsWithCanonicalId() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source Edition");
    String targetId = createEdition(bobCookie, flavourId, "Target Edition");
    String target2Id = createEdition(bobCookie, flavourId, "Target Two");
    String canonicalId = createEdition(bobCookie, flavourId, "Canonical Edition");

    // Chain: source -> target -> target2 -> canonical.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", targetId, sourceId);
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", target2Id, targetId);
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", canonicalId, target2Id);

    long baseline = maxSeq();

    // PATCH on the merged alias: 409 with the final canonical edition id.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + sourceId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed Source\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(
            jsonPath("$.error.message").value("Edition has been merged into another edition"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(canonicalId));

    // GET revisions on the merged alias: resolves to the canonical cluster history (E3-S3), so it
    // is 200 with an empty list (no corrections recorded yet) instead of 409.
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));

    // No revision, no change row; source name unchanged.
    Integer revisions =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Integer.class);
    assertThat(revisions).isZero();
    assertThat(maxSeq()).isEqualTo(baseline);
    String sourceName =
        jdbcTemplate.queryForObject(
            "SELECT name FROM editions WHERE id = ?", String.class, sourceId);
    assertThat(sourceName).isEqualTo("Source Edition");

    // PATCH on the canonical edition works.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + canonicalId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Canonical Renamed\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Canonical Renamed"));
  }

  @Test
  void mergedChainOfExactlyFiftyEdgesResolvesToFinalCanonical() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Create a chain of 51 editions: source -> e0 -> e1 -> ... -> e48 -> canonical (50 merge
    // edges).
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String[] chainIds = new String[49];
    for (int i = 0; i < 49; i++) {
      chainIds[i] = createEdition(bobCookie, flavourId, "Chain Edition " + i);
    }
    String canonicalId = createEdition(bobCookie, flavourId, "Canonical");

    // Build the merge chain: source -> chainIds[0] -> chainIds[1] -> ... -> chainIds[48] ->
    // canonical.
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", chainIds[0], sourceId);
    for (int i = 0; i < 48; i++) {
      jdbcTemplate.update(
          "UPDATE editions SET merged_into_id = ? WHERE id = ?", chainIds[i + 1], chainIds[i]);
    }
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", canonicalId, chainIds[48]);

    // PATCH on the source: 409 with the final canonical edition id (50 hops resolved).
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + sourceId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed Source\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(canonicalId));
  }

  @Test
  void mergedAliasNameStaysReservedUntilUndo() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source Ed");
    String canonicalId = createEdition(bobCookie, flavourId, "Canonical Ed");

    // Merge source into canonical: the merged-away name stays reserved (E3-S3 undo policy).
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", canonicalId, sourceId);

    long baselineRevisions = revisionCount();
    long baselineSeq = maxSeq();

    // Renaming the canonical edition to the merged alias's name conflicts with the alias.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + canonicalId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Source Ed\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"))
        .andExpect(jsonPath("$.error.existingEditionId").value(sourceId));

    // Canonical name unchanged; no revision or sync change recorded.
    String canonicalName =
        jdbcTemplate.queryForObject(
            "SELECT name FROM editions WHERE id = ?", String.class, canonicalId);
    assertThat(canonicalName).isEqualTo("Canonical Ed");
    assertThat(revisionCount()).isEqualTo(baselineRevisions);
    assertThat(maxSeq()).isEqualTo(baselineSeq);
  }

  private long revisionCount() {
    Long count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM content_revisions", Long.class);
    return count != null ? count : 0L;
  }

  @Test
  void mergedAliasRevisionsResolveToCanonicalClusterHistory() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source Old");
    String targetId = createEdition(bobCookie, flavourId, "Target Old");

    // Rename the target first, then the source: distinct changed_at values make the cluster order
    // deterministic (newest first) without relying on rowid tie-breaks.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + targetId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Target New\"}"))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + sourceId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Source New\"}"))
        .andExpect(status().isOk());

    // Merge source into target.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", targetId, sourceId);

    // The canonical (target) edition serves the whole cluster history, newest first: the source
    // rename is newest, then the target rename. Each revision keeps its own entityId.
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].entityType").value("EDITION"))
        .andExpect(jsonPath("$[0].entityId").value(sourceId))
        .andExpect(jsonPath("$[0].fieldName").value("name"))
        .andExpect(jsonPath("$[0].oldValue").value("Source Old"))
        .andExpect(jsonPath("$[0].newValue").value("Source New"))
        .andExpect(jsonPath("$[0].changedBy").value(bobId))
        .andExpect(jsonPath("$[0].changedByName").value("Bob"))
        .andExpect(
            jsonPath("$[0].changedAt").value(Timestamps.format(START.plus(Duration.ofHours(2)))))
        .andExpect(jsonPath("$[1].entityType").value("EDITION"))
        .andExpect(jsonPath("$[1].entityId").value(targetId))
        .andExpect(jsonPath("$[1].fieldName").value("name"))
        .andExpect(jsonPath("$[1].oldValue").value("Target Old"))
        .andExpect(jsonPath("$[1].newValue").value("Target New"))
        .andExpect(jsonPath("$[1].changedBy").value(aliceId))
        .andExpect(jsonPath("$[1].changedByName").value("Alice"))
        .andExpect(
            jsonPath("$[1].changedAt").value(Timestamps.format(START.plus(Duration.ofHours(1)))));

    // The merged alias serves the same cluster history.
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].entityId").value(sourceId))
        .andExpect(jsonPath("$[0].oldValue").value("Source Old"))
        .andExpect(jsonPath("$[0].newValue").value("Source New"))
        .andExpect(jsonPath("$[1].entityId").value(targetId))
        .andExpect(jsonPath("$[1].oldValue").value("Target Old"))
        .andExpect(jsonPath("$[1].newValue").value("Target New"));

    // PATCH on the merged alias still returns 409 with the canonical edition id.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + sourceId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed Again\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(targetId));

    // A deleted alias is still 404 on GET revisions (own deleted check first).
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        sourceId);
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Restore the alias, then delete the flavour: both alias and canonical GET revisions are 404.
    jdbcTemplate.update("UPDATE editions SET deleted_at = NULL WHERE id = ?", sourceId);
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));
  }

  // --- Deleted entities ---

  @Test
  void partialParentDeletionBlocksCorrections() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    // Soft-delete only the brand: children stay active but corrections are blocked.
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);

    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));

    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));

    // Restore the brand, soft-delete only the flavour: edition corrections are blocked.
    jdbcTemplate.update("UPDATE brands SET deleted_at = NULL WHERE id = ?", brandId);
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);

    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));
  }

  @Test
  void deletedEntitiesReturnNotFound() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    // Soft-delete all three.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        editionId);
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);

    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId + "/revisions").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));
  }

  // --- Sync change entries and delta ---

  @Test
  void brandCorrectionRecordsBrandAndEditionChanges() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    long baseline = maxSeq();

    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull AG\"}"))
        .andExpect(status().isOk());

    // sync_changes includes the BRAND row and an EDITION row for every edition under the brand.
    List<Map<String, Object>> changes =
        jdbcTemplate.queryForList(
            "SELECT entity_type, entity_id FROM sync_changes WHERE seq > ? ORDER BY seq", baseline);
    assertThat(changes)
        .contains(
            Map.of("entity_type", "BRAND", "entity_id", brandId),
            Map.of("entity_type", "EDITION", "entity_id", editionId));

    // Delta from the baseline returns the updated brand and the affected edition.
    Map<String, Object> body = getJson(bobCookie, String.valueOf(baseline));
    assertThat(body.get("fullReset")).isEqualTo(false);
    List<Map<String, Object>> brands = listOfMaps(body.get("brands"));
    assertThat(brands).hasSize(1);
    assertThat(brands.get(0)).containsEntry("id", brandId).containsEntry("name", "Red Bull AG");
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    assertThat(editions.get(0)).containsEntry("id", editionId);
  }

  @Test
  void flavourCorrectionRecordsFlavourAndEditionChanges() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    long baseline = maxSeq();

    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Originall\"}"))
        .andExpect(status().isOk());

    List<Map<String, Object>> changes =
        jdbcTemplate.queryForList(
            "SELECT entity_type, entity_id FROM sync_changes WHERE seq > ? ORDER BY seq", baseline);
    assertThat(changes)
        .contains(
            Map.of("entity_type", "FLAVOUR", "entity_id", flavourId),
            Map.of("entity_type", "EDITION", "entity_id", editionId));

    // Delta: updated flavour and the affected edition (client rebuilds denormalized names).
    Map<String, Object> body = getJson(bobCookie, String.valueOf(baseline));
    List<Map<String, Object>> flavours = listOfMaps(body.get("flavours"));
    assertThat(flavours).hasSize(1);
    assertThat(flavours.get(0)).containsEntry("id", flavourId).containsEntry("name", "Originall");
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    assertThat(editions.get(0)).containsEntry("id", editionId);
  }

  @Test
  void syncFanOutExcludesDeletedAndMergedEditions() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String activeEditionId = createEdition(bobCookie, flavourId, "250ml Active");
    String deletedEditionId = createEdition(bobCookie, flavourId, "250ml Deleted");
    String mergedEditionId = createEdition(bobCookie, flavourId, "250ml Merged");

    // Edition under a soft-deleted flavour: excluded from brand rename fan-out.
    String deletedFlavourId = createFlavour(bobCookie, brandId, "Deleted Flavour");
    String editionUnderDeletedFlavourId =
        createEdition(bobCookie, deletedFlavourId, "250ml Under Deleted");

    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        deletedEditionId);
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", activeEditionId, mergedEditionId);
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        deletedFlavourId);

    long baseline = maxSeq();

    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull AG\"}"))
        .andExpect(status().isOk());

    // Fan-out includes the brand and the active edition, but not deleted, merged-away, or
    // editions under a soft-deleted flavour.
    List<Map<String, Object>> changes =
        jdbcTemplate.queryForList(
            "SELECT entity_type, entity_id FROM sync_changes WHERE seq > ? ORDER BY seq", baseline);
    assertThat(changes)
        .contains(
            Map.of("entity_type", "BRAND", "entity_id", brandId),
            Map.of("entity_type", "EDITION", "entity_id", activeEditionId));
    assertThat(changes)
        .doesNotContain(
            Map.of("entity_type", "EDITION", "entity_id", deletedEditionId),
            Map.of("entity_type", "EDITION", "entity_id", mergedEditionId),
            Map.of("entity_type", "EDITION", "entity_id", editionUnderDeletedFlavourId));
  }

  @Test
  void editionCorrectionRecordsEditionChange() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    long baseline = maxSeq();

    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"250 ml Can\"}"))
        .andExpect(status().isOk());

    List<Map<String, Object>> changes =
        jdbcTemplate.queryForList(
            "SELECT entity_type, entity_id FROM sync_changes WHERE seq > ? ORDER BY seq", baseline);
    assertThat(changes).containsExactly(Map.of("entity_type", "EDITION", "entity_id", editionId));

    Map<String, Object> body = getJson(bobCookie, String.valueOf(baseline));
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    assertThat(editions.get(0)).containsEntry("id", editionId).containsEntry("name", "250 ml Can");
  }

  // --- Helpers ---

  private long maxSeq() {
    Long value =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(seq),0) FROM sync_changes", Long.class);
    return value != null ? value : 0L;
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> getJson(Cookie cookie, String cursor) throws Exception {
    var builder = get("/api/sync/catalog").cookie(cookie);
    if (cursor != null) {
      builder.param("cursor", cursor);
    }
    MvcResult result = mockMvc.perform(builder).andExpect(status().isOk()).andReturn();
    return JsonPath.read(result.getResponse().getContentAsString(), "$");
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

  @SuppressWarnings("unchecked")
  private static List<Map<String, Object>> listOfMaps(Object value) {
    return (List<Map<String, Object>>) value;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-correction-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
