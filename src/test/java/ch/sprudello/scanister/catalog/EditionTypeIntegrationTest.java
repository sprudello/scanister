package ch.sprudello.scanister.catalog;

import static org.assertj.core.api.Assertions.assertThat;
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

/**
 * Integration tests for edition types (E11-S3): STANDARD vs SPECIAL creation rules, legacy
 * inference, delete/restore lifecycle, rename restrictions, and DTO fields.
 */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(EditionTypeIntegrationTest.EditionTypeTestConfiguration.class)
class EditionTypeIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class EditionTypeTestConfiguration {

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

    // Clear tables in FK-safe order. catalog_admin_audit references editions and users, so it is
    // deleted before them; edition_merges also references both; finds/photos are unlinked and
    // cleared before editions.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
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
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);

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

  // --- Standard creation and duplicate rejection ---

  @Test
  void createStandardEditionSucceeds() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Standard"))
        .andExpect(jsonPath("$.normalizedName").value("standard"))
        .andExpect(jsonPath("$.editionType").value("STANDARD"));

    // Verify DB state.
    String editionType =
        jdbcTemplate.queryForObject(
            "SELECT edition_type FROM editions WHERE flavour_id = ? AND name = 'Standard'",
            String.class,
            flavourId);
    assertThat(editionType).isEqualTo("STANDARD");
  }

  @Test
  void createSecondStandardEditionFails() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Create first Standard edition.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}"))
        .andExpect(status().isOk());

    // Create second Standard edition: should fail with STANDARD_EDITION_EXISTS.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("STANDARD_EDITION_EXISTS"));
  }

  @Test
  void createSpecialEditionSucceeds() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"flavourId\":\""
                        + flavourId
                        + "\",\"editionType\":\"SPECIAL\",\"name\":\"Summer Edition\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Summer Edition"))
        .andExpect(jsonPath("$.normalizedName").value("summer edition"))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"));
  }

  @Test
  void createSpecialEditionWithStandardNameFails() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // SPECIAL type with name "Standard" should fail: Standard is a built-in edition type.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"flavourId\":\""
                        + flavourId
                        + "\",\"editionType\":\"SPECIAL\",\"name\":\"Standard\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void createEditionWithInvalidTypeFails() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Invalid editionType should fail with VALIDATION_ERROR.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"flavourId\":\""
                        + flavourId
                        + "\",\"editionType\":\"LIMITED\",\"name\":\"Test\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  // --- Legacy/special inference rules ---

  @Test
  void createEditionWithoutTypeInfersStandard() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Omitted type with name "Standard" should infer STANDARD.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"Standard\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Standard"))
        .andExpect(jsonPath("$.normalizedName").value("standard"))
        .andExpect(jsonPath("$.editionType").value("STANDARD"));
  }

  @Test
  void createEditionWithoutTypeInfersSpecial() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Omitted type with name other than "Standard" should infer SPECIAL.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"Winter Edition\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Winter Edition"))
        .andExpect(jsonPath("$.normalizedName").value("winter edition"))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"));
  }

  @Test
  void createEditionWithoutTypeAndStandardNameInfersStandard() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Omitted type with name "standard" (lowercase) infers STANDARD and stores the canonical
    // name "Standard".
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"standard\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Standard"))
        .andExpect(jsonPath("$.normalizedName").value("standard"))
        .andExpect(jsonPath("$.editionType").value("STANDARD"));

    // Verify DB state: the canonical name is stored, not the raw supplied name.
    String name =
        jdbcTemplate.queryForObject(
            "SELECT name FROM editions WHERE flavour_id = ? AND edition_type = 'STANDARD'",
            String.class,
            flavourId);
    assertThat(name).isEqualTo("Standard");
  }

  @Test
  void createEditionWithoutTypeAndStandardVariantInfersStandard() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Omitted type with name "Standard!" (normalizes to exactly "standard") infers STANDARD and
    // stores the canonical name "Standard".
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"Standard!\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Standard"))
        .andExpect(jsonPath("$.normalizedName").value("standard"))
        .andExpect(jsonPath("$.editionType").value("STANDARD"));
  }

  @Test
  void createSpecialEditionWithPunctuationOnlyNameIsRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Explicit SPECIAL with a punctuation-only name is rejected: the normalized name is empty, so
    // validateName fails with 400 VALIDATION_ERROR. It must never be stored as any edition type.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"flavourId\":\""
                        + flavourId
                        + "\",\"editionType\":\"SPECIAL\",\"name\":\"!!!\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Verify DB state: no edition row was created for this flavour.
    Integer editionCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM editions WHERE flavour_id = ?", Integer.class, flavourId);
    assertThat(editionCount).isZero();
  }

  @Test
  void createEditionWithoutTypeAndPunctuationOnlyNameIsRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Omitted type with a punctuation-only name (normalized empty) is rejected: it must never be
    // inferred as Standard or stored as any edition type.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"!!!\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Verify DB state: no edition row was created for this flavour, and no Standard exists.
    Integer editionCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM editions WHERE flavour_id = ?", Integer.class, flavourId);
    assertThat(editionCount).isZero();
  }

  @Test
  void createEditionWithoutTypeAndStandardVariantInfersSpecial() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Omitted type with name "Standards" (not exactly "standard") should infer SPECIAL.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"Standards\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Standards"))
        .andExpect(jsonPath("$.normalizedName").value("standards"))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"));
  }

  // --- Delete/restore lifecycle ---

  @Test
  void deleteAndRestoreStandardEdition() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createStandardEdition(bobCookie, flavourId);

    // Delete the Standard edition.
    clock.advance(Duration.ofHours(1));
    Instant deleteTime = clock.instant();

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.editionType").value("STANDARD"))
        .andExpect(jsonPath("$.deleted").value(true))
        .andExpect(jsonPath("$.deletedAt").value(Timestamps.format(deleteTime)))
        .andExpect(jsonPath("$.deletedBy").value(aliceId));

    // Verify DB state.
    String deletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionId);
    assertThat(deletedAt).isEqualTo(Timestamps.format(deleteTime));

    // Restore the Standard edition.
    clock.advance(Duration.ofHours(1));
    Instant restoreTime = clock.instant();

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.editionType").value("STANDARD"))
        .andExpect(jsonPath("$.deleted").value(false));

    // Verify DB state.
    String restoredDeletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionId);
    assertThat(restoredDeletedAt).isNull();
  }

  @Test
  void deleteAndRestoreSpecialEdition() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createSpecialEdition(bobCookie, flavourId, "Limited Edition");

    // Delete the Special edition.
    clock.advance(Duration.ofHours(1));
    Instant deleteTime = clock.instant();

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.deleted").value(true));

    // Restore the Special edition.
    clock.advance(Duration.ofHours(1));

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.deleted").value(false));
  }

  @Test
  void restoreStandardEditionWhenAnotherActiveExistsFails() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Create first Standard edition.
    String edition1Id = createStandardEdition(bobCookie, flavourId);

    // Delete it.
    mockMvc
        .perform(post("/api/admin/editions/" + edition1Id + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Create a second Standard edition (should succeed since first is deleted).
    String edition2Id = createStandardEdition(bobCookie, flavourId);

    // Try to restore the first one: should fail with STANDARD_EDITION_EXISTS.
    mockMvc
        .perform(post("/api/admin/editions/" + edition1Id + "/restore").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("STANDARD_EDITION_EXISTS"));

    // Verify the second one is still active.
    String deletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, edition2Id);
    assertThat(deletedAt).isNull();
  }

  @Test
  void deleteEditionWritesAuditRow() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createStandardEdition(bobCookie, flavourId);

    clock.advance(Duration.ofHours(1));
    Instant deleteTime = clock.instant();

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Verify audit row.
    Integer auditCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_DELETE' AND edition_id = ? AND actor_id = ?",
            Integer.class,
            editionId,
            aliceId);
    assertThat(auditCount).isEqualTo(1);

    String auditCreatedAt =
        jdbcTemplate.queryForObject(
            "SELECT created_at FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_DELETE' AND edition_id = ? AND actor_id = ?",
            String.class,
            editionId,
            aliceId);
    assertThat(auditCreatedAt).isEqualTo(Timestamps.format(deleteTime));
  }

  @Test
  void restoreEditionWritesAuditRow() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createStandardEdition(bobCookie, flavourId);

    // Delete it.
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    Instant restoreTime = clock.instant();

    // Restore it.
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Verify audit row.
    Integer auditCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_RESTORE' AND edition_id = ? AND actor_id = ?",
            Integer.class,
            editionId,
            aliceId);
    assertThat(auditCount).isEqualTo(1);

    String auditCreatedAt =
        jdbcTemplate.queryForObject(
            "SELECT created_at FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_RESTORE' AND edition_id = ? AND actor_id = ?",
            String.class,
            editionId,
            aliceId);
    assertThat(auditCreatedAt).isEqualTo(Timestamps.format(restoreTime));
  }

  // --- Rename restrictions ---

  @Test
  void renameStandardEditionFails() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createStandardEdition(bobCookie, flavourId);

    // Try to rename the Standard edition: should fail with STANDARD_EDITION_NOT_RENAMEABLE.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed Edition\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("STANDARD_EDITION_NOT_RENAMEABLE"));
  }

  @Test
  void renameSpecialEditionSucceeds() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createSpecialEdition(bobCookie, flavourId, "Original Name");

    clock.advance(Duration.ofHours(1));
    Instant renameTime = clock.instant();

    // Rename the Special edition: should succeed.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"New Name\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.name").value("New Name"))
        .andExpect(jsonPath("$.normalizedName").value("new name"))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"));

    // Verify DB state.
    String name =
        jdbcTemplate.queryForObject(
            "SELECT name FROM editions WHERE id = ?", String.class, editionId);
    assertThat(name).isEqualTo("New Name");

    String updatedAt =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionId);
    assertThat(updatedAt).isEqualTo(Timestamps.format(renameTime));
  }

  @Test
  void renameSpecialEditionToStandardNameFails() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createSpecialEdition(bobCookie, flavourId, "Original Name");

    // Try to rename the Special edition to "Standard": should fail with VALIDATION_ERROR.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionId)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Standard\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void renameSpecialEditionToDuplicateNameFails() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String edition1Id = createSpecialEdition(bobCookie, flavourId, "First Edition");
    createSpecialEdition(bobCookie, flavourId, "Second Edition");

    // Try to rename the first Special edition to the second's name: should fail with
    // DUPLICATE_EDITION.
    mockMvc
        .perform(
            patch("/api/catalog/editions/" + edition1Id)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Second Edition\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"));
  }

  // --- DTO fields across endpoints ---

  @Test
  void editionDtoFieldsInCreateResponse() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"flavourId\":\""
                        + flavourId
                        + "\",\"editionType\":\"SPECIAL\",\"name\":\"Test Edition\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").exists())
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.name").value("Test Edition"))
        .andExpect(jsonPath("$.normalizedName").value("test edition"))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.source").value("OURS"))
        .andExpect(jsonPath("$.createdBy").value(bobId))
        .andExpect(jsonPath("$.createdAt").exists())
        .andExpect(jsonPath("$.updatedAt").exists());
  }

  @Test
  void editionDtoFieldsInGetResponse() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createSpecialEdition(bobCookie, flavourId, "Test Edition");

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.name").value("Test Edition"))
        .andExpect(jsonPath("$.normalizedName").value("test edition"))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.source").value("OURS"))
        .andExpect(jsonPath("$.createdBy").value(bobId))
        .andExpect(jsonPath("$.createdAt").exists())
        .andExpect(jsonPath("$.updatedAt").exists())
        .andExpect(jsonPath("$.flavourName").value("Original"))
        .andExpect(jsonPath("$.brandId").value(brandId))
        .andExpect(jsonPath("$.brandName").value("Type Brand"));
  }

  @Test
  void editionDtoFieldsInFlavourDetailResponse() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createSpecialEdition(bobCookie, flavourId, "Test Edition");

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editions[0].id").value(editionId))
        .andExpect(jsonPath("$.editions[0].name").value("Test Edition"))
        .andExpect(jsonPath("$.editions[0].normalizedName").value("test edition"))
        .andExpect(jsonPath("$.editions[0].editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.editions[0].source").value("OURS"))
        .andExpect(jsonPath("$.editions[0].createdBy").value(bobId))
        .andExpect(jsonPath("$.editions[0].createdAt").exists())
        .andExpect(jsonPath("$.editions[0].updatedAt").exists());
  }

  @Test
  void editionDtoFieldsInEanLookupResponse() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createSpecialEdition(bobCookie, flavourId, "Test Edition");

    // Create EAN pointing to the edition.
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isOk());

    // Lookup the EAN.
    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.editionId").value(editionId))
        .andExpect(jsonPath("$.edition.name").value("Test Edition"))
        .andExpect(jsonPath("$.edition.normalizedName").value("test edition"))
        .andExpect(jsonPath("$.edition.editionType").value("SPECIAL"));
  }

  @Test
  void editionDtoFieldsInDeletedEditionsList() throws Exception {
    String brandId = createBrand(bobCookie, "Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createSpecialEdition(bobCookie, flavourId, "Test Edition");

    // Delete the edition.
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // List deleted editions.
    mockMvc
        .perform(get("/api/admin/editions/deleted").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].id").value(editionId))
        .andExpect(jsonPath("$[0].name").value("Test Edition"))
        .andExpect(jsonPath("$[0].editionType").value("SPECIAL"))
        .andExpect(jsonPath("$[0].flavourId").value(flavourId))
        .andExpect(jsonPath("$[0].flavourName").value("Original"))
        .andExpect(jsonPath("$[0].brandId").value(brandId))
        .andExpect(jsonPath("$[0].brandName").value("Type Brand"))
        .andExpect(jsonPath("$[0].deleted").value(true))
        .andExpect(jsonPath("$[0].deletedBy").value(aliceId))
        .andExpect(jsonPath("$[0].deletedByName").value("Alice"));
  }

  // --- Helpers ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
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

  private String createStandardEdition(Cookie cookie, String flavourId) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String createSpecialEdition(Cookie cookie, String flavourId, String name)
      throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"flavourId\":\""
                            + flavourId
                            + "\",\"editionType\":\"SPECIAL\",\"name\":\""
                            + name
                            + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-edition-type-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
