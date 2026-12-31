package ch.sprudello.scanister.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataAccessException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for reversible edition merges (E3-S3). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(MergeIntegrationTest.MergeTestConfiguration.class)
class MergeIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class MergeTestConfiguration {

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
  @Autowired private CanonicalResolver canonicalResolver;

  private String aliceId;
  private String bobId;
  private String carolId;
  private Cookie aliceCookie;
  private Cookie bobCookie;
  private Cookie carolCookie;

  @BeforeEach
  void setUp() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    // Clear tables in FK-safe order. edition_merges references editions and users, so it is deleted
    // before them; finds/photos are unlinked and cleared before editions.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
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
    carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);
    carolCookie = sessionCookie(carolId);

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

  // --- Schema and authentication ---

  @Test
  void schemaAndAuth() throws Exception {
    // undone_by column exists.
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM pragma_table_info('edition_merges') WHERE name ="
                + " 'undone_by'",
            Integer.class);
    assertThat(count).isEqualTo(1);

    // CHECK (source_edition_id <> target_edition_id) exists. SQLite CHECK violations surface as
    // UncategorizedSQLException, a DataAccessException (not DataIntegrityViolationException).
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Schema Brand"), "Original");
    String editionId = createEdition(bobCookie, flavourId, "Self Merge");
    assertThrows(
        DataAccessException.class,
        () ->
            jdbcTemplate.update(
                "INSERT INTO edition_merges (id, source_edition_id, target_edition_id,"
                    + " merged_by, merged_at) VALUES (?, ?, ?, ?, ?)",
                UUID.randomUUID().toString(),
                editionId,
                editionId,
                bobId,
                Timestamps.format(clock.instant())));

    // Unauthenticated requests are rejected.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/merge")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"x\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc.perform(get("/api/catalog/merges")).andExpect(status().isUnauthorized());

    // Bob (MEMBER) can merge.
    String targetId = createEdition(bobCookie, flavourId, "Target");
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").isNotEmpty())
        .andExpect(jsonPath("$.sourceEditionId").value(editionId))
        .andExpect(jsonPath("$.sourceEditionName").value("Self Merge"))
        .andExpect(jsonPath("$.targetEditionId").value(targetId))
        .andExpect(jsonPath("$.targetEditionName").value("Target"))
        .andExpect(jsonPath("$.canonicalEditionId").value(targetId))
        .andExpect(jsonPath("$.mergedBy").value(bobId))
        .andExpect(jsonPath("$.mergedByName").value("Bob"))
        .andExpect(jsonPath("$.mergedAt").value(Timestamps.format(START.plus(Duration.ofHours(1)))))
        // Both editions were created without an explicit type, so they are Special (E11-S3).
        .andExpect(jsonPath("$.sourceEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$.targetEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$.undoneAt").doesNotExist());

    // DB row and editions.merged_into_id updated.
    Map<String, Object> editionRow =
        jdbcTemplate.queryForMap("SELECT merged_into_id FROM editions WHERE id = ?", editionId);
    assertThat(editionRow).containsEntry("merged_into_id", targetId);

    Map<String, Object> mergeRow =
        jdbcTemplate.queryForMap(
            "SELECT source_edition_id, target_edition_id, merged_by, merged_at, undone_at FROM"
                + " edition_merges");
    assertThat(mergeRow).containsEntry("source_edition_id", editionId);
    assertThat(mergeRow).containsEntry("target_edition_id", targetId);
    assertThat(mergeRow).containsEntry("merged_by", bobId);
    assertThat(mergeRow)
        .containsEntry("merged_at", Timestamps.format(START.plus(Duration.ofHours(1))));
    assertThat(mergeRow).containsEntry("undone_at", null);

    // GET merges returns the row.
    mockMvc
        .perform(get("/api/catalog/merges").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].sourceEditionId").value(editionId))
        .andExpect(jsonPath("$[0].targetEditionId").value(targetId))
        .andExpect(jsonPath("$[0].sourceEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$[0].targetEditionType").value(EditionRepository.TYPE_SPECIAL));
  }

  // --- Edition types in merge responses (E11-S3) ---

  @Test
  void mergeAndHistoryReportEditionTypes() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Type Brand"), "Original");
    // Standard edition via the API (parallel package C): no name needed, the service stores
    // "Standard".
    String standardBody =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(bobCookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.editionType").value(EditionRepository.TYPE_STANDARD))
            .andReturn()
            .getResponse()
            .getContentAsString();
    String standardId = JsonPath.read(standardBody, "$.id");
    // Special edition: created without a type, so it defaults to SPECIAL.
    String specialId = createEdition(bobCookie, flavourId, "Summer Edition");

    // Regular merge still works; the response reports both types. Special -> Standard is the
    // allowed direction (Standard into Special is rejected), so the SPECIAL source merges into
    // the STANDARD target.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + specialId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + standardId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sourceEditionId").value(specialId))
        .andExpect(jsonPath("$.targetEditionId").value(standardId))
        .andExpect(jsonPath("$.sourceEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$.targetEditionType").value(EditionRepository.TYPE_STANDARD));

    // History entry carries the same types.
    mockMvc
        .perform(get("/api/catalog/merges").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].sourceEditionId").value(specialId))
        .andExpect(jsonPath("$[0].targetEditionId").value(standardId))
        .andExpect(jsonPath("$[0].sourceEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$[0].targetEditionType").value(EditionRepository.TYPE_STANDARD));

    // Undo response also reports the types.
    String mergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, specialId);
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sourceEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$.targetEditionType").value(EditionRepository.TYPE_STANDARD));

    // A merge of two Special editions reports SPECIAL for both.
    String special2Id = createEdition(bobCookie, flavourId, "Winter Edition");
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + specialId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + special2Id + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sourceEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$.targetEditionType").value(EditionRepository.TYPE_SPECIAL));
  }

  // --- Standard-into-special rejection (E11-S3 data integrity) ---

  @Test
  void mergeStandardIntoSpecialFails() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Type Brand"), "Original");
    String standardId = createStandardEdition(bobCookie, flavourId);
    String specialId = createEdition(bobCookie, flavourId, "Summer Edition");

    // Merging the Standard source into a Special target is rejected: it would leave the flavour
    // without a usable Standard edition while the merged alias still blocks creating/restoring one.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + standardId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + specialId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No merge row and no alias change from the rejected attempt.
    Integer mergeCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM edition_merges", Integer.class);
    assertThat(mergeCount).isZero();
    String mergedIntoId =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, standardId);
    assertThat(mergedIntoId).isNull();
  }

  @Test
  void mergeSpecialIntoStandardSucceeds() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Type Brand"), "Original");
    String standardId = createStandardEdition(bobCookie, flavourId);
    String specialId = createEdition(bobCookie, flavourId, "Summer Edition");

    // Special -> Standard is allowed: the flavour keeps its usable Standard edition.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + specialId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + standardId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sourceEditionId").value(specialId))
        .andExpect(jsonPath("$.targetEditionId").value(standardId))
        .andExpect(jsonPath("$.sourceEditionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$.targetEditionType").value(EditionRepository.TYPE_STANDARD));

    String mergedIntoId =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, specialId);
    assertThat(mergedIntoId).isEqualTo(standardId);
  }

  @Test
  void mergeStandardIntoStandardSucceeds() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Type Brand"), "Original");
    String standardId = createStandardEdition(bobCookie, flavourId);

    // Seed a second Standard edition directly (the API rejects a second active Standard per
    // flavour; this simulates legacy duplicate rows). The distinct normalized_name only exists
    // to satisfy the pre-V13 partial unique index on (flavour_id, normalized_name); merge logic
    // does not depend on it.
    String duplicateStandardId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, edition_type, name, normalized_name, source,"
            + " created_by, created_at, updated_at) VALUES (?, ?, 'STANDARD', 'Standard',"
            + " 'standard-legacy-duplicate', 'OURS', ?, ?, ?)",
        duplicateStandardId,
        flavourId,
        bobId,
        Timestamps.format(START),
        Timestamps.format(START));

    // Standard -> Standard is allowed for legacy duplicate cleanup.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + standardId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + duplicateStandardId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sourceEditionId").value(standardId))
        .andExpect(jsonPath("$.targetEditionId").value(duplicateStandardId))
        .andExpect(jsonPath("$.sourceEditionType").value(EditionRepository.TYPE_STANDARD))
        .andExpect(jsonPath("$.targetEditionType").value(EditionRepository.TYPE_STANDARD));

    String mergedIntoId =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, standardId);
    assertThat(mergedIntoId).isEqualTo(duplicateStandardId);
  }

  // --- Data preservation ---

  @Test
  void dataPreservation() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Data Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Insert photos and finds on both editions.
    String alicePhotoId = insertPhoto(sourceId, aliceId);
    String bobPhotoId = insertPhoto(targetId, bobId);
    String carolPhotoId = insertPhoto(targetId, carolId);

    String aliceFindId =
        insertFind(sourceId, aliceId, alicePhotoId, START.minus(Duration.ofDays(1)));
    String bobFindId = insertFind(targetId, bobId, bobPhotoId, START.minus(Duration.ofDays(2)));
    String carolFindId =
        insertFind(targetId, carolId, carolPhotoId, START.minus(Duration.ofDays(3)));

    // Insert EANs on both editions.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "123456789012",
        sourceId,
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "987654321098",
        targetId,
        bobId,
        Timestamps.format(START));

    // Merge source into target.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // All finds, photos and EANs unchanged: same ids, same edition_id values.
    List<Map<String, Object>> finds = jdbcTemplate.queryForList("SELECT id, edition_id FROM finds");
    assertThat(finds).hasSize(3);
    assertThat(finds)
        .contains(
            Map.of("id", aliceFindId, "edition_id", sourceId),
            Map.of("id", bobFindId, "edition_id", targetId),
            Map.of("id", carolFindId, "edition_id", targetId));

    List<Map<String, Object>> photos =
        jdbcTemplate.queryForList("SELECT id, edition_id FROM photos");
    assertThat(photos).hasSize(3);
    assertThat(photos)
        .contains(
            Map.of("id", alicePhotoId, "edition_id", sourceId),
            Map.of("id", bobPhotoId, "edition_id", targetId),
            Map.of("id", carolPhotoId, "edition_id", targetId));

    List<Map<String, Object>> eans = jdbcTemplate.queryForList("SELECT code, edition_id FROM eans");
    assertThat(eans).hasSize(2);
    assertThat(eans)
        .contains(
            Map.of("code", "123456789012", "edition_id", sourceId),
            Map.of("code", "987654321098", "edition_id", targetId));
  }

  // --- Validation ---

  @Test
  void validation() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Validation Brand"), "A");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Blank targetEditionId.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Missing key.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Self merge.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + sourceId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Cross-flavour merge.
    String otherFlavourId = createFlavour(bobCookie, createBrand(bobCookie, "Other Brand"), "B");
    String otherEditionId = createEdition(bobCookie, otherFlavourId, "Other Edition");
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + otherEditionId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No merge row or source change from the cross-flavour attempt.
    Integer mergeCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM edition_merges", Integer.class);
    assertThat(mergeCount).isZero();
    String mergedIntoId =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, sourceId);
    assertThat(mergedIntoId).isNull();

    // Cross-flavour target that is already merged: validation (cross-flavour 400) wins over the
    // already-merged conflict (409), matching docs order.
    String otherFlavourB = createFlavour(bobCookie, createBrand(bobCookie, "Other Brand B"), "B2");
    // X stays in flavour A so the merge attempt is cross-flavour (400), not same-flavour.
    String xId = createEdition(bobCookie, flavourId, "X");
    String yId = createEdition(bobCookie, otherFlavourB, "Y");
    String zId = createEdition(bobCookie, otherFlavourB, "Z");
    // Merge Y into Z in the same flavour B.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", zId, yId);
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + xId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + yId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Deleted source.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        sourceId);
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Restore source, delete target.
    jdbcTemplate.update("UPDATE editions SET deleted_at = NULL WHERE id = ?", sourceId);
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        targetId);
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Restore target, merge source into target.
    jdbcTemplate.update("UPDATE editions SET deleted_at = NULL WHERE id = ?", targetId);
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // After A->B merge, attempt to merge A into a cross-flavour edition -> 400 VALIDATION_ERROR
    // (cross-flavour check wins over the already-merged 409).
    String crossFlavourC = createEdition(bobCookie, otherFlavourId, "Cross Flavour C");
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + crossFlavourC + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Target already merged: merge C into A (A is now merged into B).
    String thirdEditionId = createEdition(bobCookie, flavourId, "Third");
    mockMvc
        .perform(
            post("/api/catalog/editions/" + thirdEditionId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + sourceId + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(targetId));

    // Source already merged same target: no-op, same merge id.
    String firstMergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, sourceId);
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(firstMergeId));

    Integer mergeCountAfterNoOp =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM edition_merges", Integer.class);
    assertThat(mergeCountAfterNoOp).isEqualTo(1);

    // Source already merged different target: conflict.
    String fourthEditionId = createEdition(bobCookie, flavourId, "Fourth");
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + fourthEditionId + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(targetId));

    // Chain: A->B, B->C, then A->C is a no-op.
    String chainA = createEdition(bobCookie, flavourId, "Chain A");
    String chainB = createEdition(bobCookie, flavourId, "Chain B");
    String chainC = createEdition(bobCookie, flavourId, "Chain C");

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + chainA + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + chainB + "\"}"))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + chainB + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + chainC + "\"}"))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + chainA + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + chainC + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.canonicalEditionId").value(chainC));

    // Attempt B->A after A->B (target A is merged): conflict, no cycle.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + chainB + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + chainA + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(chainC));

    String chainAMergedInto =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, chainA);
    assertThat(chainAMergedInto).isEqualTo(chainB);
  }

  // --- Owner, discoverer, title photo, bonus, cluster ---

  @Test
  void ownerDiscovererTitleBonusCluster() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Owner Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Insert EANs on both editions.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "111111111111",
        sourceId,
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "222222222222",
        targetId,
        bobId,
        Timestamps.format(START));

    // Insert photos and finds: Alice on source T2, Alice on target T3, Bob on target T1.
    String aliceSourcePhoto = insertPhoto(sourceId, aliceId);
    String aliceTargetPhoto = insertPhoto(targetId, aliceId);
    String bobTargetPhoto = insertPhoto(targetId, bobId);

    String aliceSourceFindId =
        insertFind(sourceId, aliceId, aliceSourcePhoto, START.plus(Duration.ofHours(2)));
    String aliceTargetFindId =
        insertFind(targetId, aliceId, aliceTargetPhoto, START.plus(Duration.ofHours(3)));
    String bobTargetFindId =
        insertFind(targetId, bobId, bobTargetPhoto, START.plus(Duration.ofHours(1)));

    // Set place_text on Alice's source find and Bob's target find.
    jdbcTemplate.update(
        "UPDATE finds SET place_text = ? WHERE id = ?", "Alice Source Place", aliceSourceFindId);
    jdbcTemplate.update(
        "UPDATE finds SET place_text = ? WHERE id = ?", "Bob Target Place", bobTargetFindId);

    // Merge source into target by Bob.
    clock.advance(Duration.ofHours(4));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // GET target: discoverer Bob (earliest T1), ownerCount 2, title Bob's photo, eans sorted.
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(targetId))
        .andExpect(jsonPath("$.name").value("Target"))
        .andExpect(jsonPath("$.mergedIntoId").doesNotExist())
        .andExpect(jsonPath("$.flavourName").value("Original"))
        .andExpect(jsonPath("$.ownerCount").value(2))
        .andExpect(jsonPath("$.owners.length()").value(2))
        .andExpect(jsonPath("$.owners[0].userId").value(bobId))
        .andExpect(jsonPath("$.owners[0].isDiscoverer").value(true))
        .andExpect(jsonPath("$.owners[1].userId").value(aliceId))
        .andExpect(jsonPath("$.owners[1].isDiscoverer").value(false))
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.discovererName").value("Bob"))
        .andExpect(
            jsonPath("$.discovererEffectiveFoundAt")
                .value(Timestamps.format(START.plus(Duration.ofHours(1)))))
        .andExpect(jsonPath("$.titlePhotoId").value(bobTargetPhoto))
        .andExpect(jsonPath("$.photoCount").value(3))
        .andExpect(jsonPath("$.eans.length()").value(2))
        .andExpect(jsonPath("$.eans[0]").value("111111111111"))
        .andExpect(jsonPath("$.eans[1]").value("222222222222"))
        .andExpect(jsonPath("$.places.length()").value(2))
        // Places ordered newest effective first: Alice source T2 before Bob target T1.
        .andExpect(jsonPath("$.places[0].placeText").value("Alice Source Place"))
        .andExpect(jsonPath("$.places[1].placeText").value("Bob Target Place"));

    // GET target with Alice cookie: myFind is her earlier source find (T2), not discoverer.
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.myFind.editionId").value(targetId))
        .andExpect(jsonPath("$.myFind.id").value(aliceSourceFindId))
        .andExpect(jsonPath("$.myFind.isDiscoverer").value(false));

    // GET source: resolves to canonical target.
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(targetId))
        .andExpect(jsonPath("$.name").value("Target"))
        .andExpect(jsonPath("$.mergedIntoId").doesNotExist());

    // DB: Bob find discovery_bonus 10, both Alice finds 0.
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, bobTargetFindId);
    assertThat(bobBonus).isEqualTo(10);
    Integer aliceSourceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aliceSourceFindId);
    assertThat(aliceSourceBonus).isEqualTo(0);
    Integer aliceTargetBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aliceTargetFindId);
    assertThat(aliceTargetBonus).isEqualTo(0);

    // Photos: Bob is_title 1, Alice photos 0.
    Integer bobTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, bobTargetPhoto);
    assertThat(bobTitle).isEqualTo(1);
    Integer aliceSourceTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, aliceSourcePhoto);
    assertThat(aliceSourceTitle).isEqualTo(0);
    Integer aliceTargetTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, aliceTargetPhoto);
    assertThat(aliceTargetTitle).isEqualTo(0);

    // GET target with Bob cookie: myFind Bob find.
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.myFind.id").value(bobTargetFindId))
        .andExpect(jsonPath("$.myFind.isDiscoverer").value(true));

    // clusterIds resolves a merged alias to the full cluster (canonical first).
    assertThat(canonicalResolver.clusterIds(sourceId))
        .containsExactlyInAnyOrder(targetId, sourceId);
  }

  // --- Chain recompute ---

  @Test
  void chainRecompute() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Chain Brand"), "Original");
    String aId = createEdition(bobCookie, flavourId, "A");
    String bId = createEdition(bobCookie, flavourId, "B");
    String cId = createEdition(bobCookie, flavourId, "C");

    // Insert photos and finds: Alice on A T3, Bob on B T2, Carol on C T1.
    String alicePhoto = insertPhoto(aId, aliceId);
    String bobPhoto = insertPhoto(bId, bobId);
    String carolPhoto = insertPhoto(cId, carolId);

    String aliceFindId = insertFind(aId, aliceId, alicePhoto, START.plus(Duration.ofHours(3)));
    String bobFindId = insertFind(bId, bobId, bobPhoto, START.plus(Duration.ofHours(2)));
    String carolFindId = insertFind(cId, carolId, carolPhoto, START.plus(Duration.ofHours(1)));

    // Merge A into B.
    clock.advance(Duration.ofHours(4));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + aId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + bId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.canonicalEditionId").value(bId));

    // Merge B into C.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + bId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + cId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.canonicalEditionId").value(cId));

    // GET C: discoverer Carol (earliest T1), ownerCount 3, title Carol photo, bonuses Carol 10.
    mockMvc
        .perform(get("/api/catalog/editions/" + cId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(carolId))
        .andExpect(jsonPath("$.ownerCount").value(3))
        .andExpect(jsonPath("$.titlePhotoId").value(carolPhoto));

    // DB: Carol bonus 10, Bob/Alice 0.
    Integer carolBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, carolFindId);
    assertThat(carolBonus).isEqualTo(10);
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, bobFindId);
    assertThat(bobBonus).isEqualTo(0);
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aliceFindId);
    assertThat(aliceBonus).isEqualTo(0);

    // GET A and GET B resolve canonical C.
    mockMvc
        .perform(get("/api/catalog/editions/" + aId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(cId));
    mockMvc
        .perform(get("/api/catalog/editions/" + bId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(cId));

    // GET merges history: 2 rows newest first (B->C then A->B), both canonicalEditionId C.
    mockMvc
        .perform(get("/api/catalog/merges").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].sourceEditionId").value(bId))
        .andExpect(jsonPath("$[0].targetEditionId").value(cId))
        .andExpect(jsonPath("$[0].canonicalEditionId").value(cId))
        .andExpect(jsonPath("$[1].sourceEditionId").value(aId))
        .andExpect(jsonPath("$[1].targetEditionId").value(bId))
        .andExpect(jsonPath("$[1].canonicalEditionId").value(cId));
  }

  // --- Single-sided and empty clusters ---

  @Test
  void singleSidedAndEmptyClusters() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Single Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Source no finds -> target no finds: after merge GET target ownerCount 0 discovererId null.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownerCount").value(0))
        .andExpect(jsonPath("$.discovererId").doesNotExist())
        .andExpect(jsonPath("$.titlePhotoId").doesNotExist());

    // Reset: create new editions for the next scenario.
    String source2Id = createEdition(bobCookie, flavourId, "Source 2");
    String target2Id = createEdition(bobCookie, flavourId, "Target 2");

    // Source with find Alice T2 -> target no finds: after merge GET target discoverer Alice, bonus
    // Alice 10.
    String alicePhoto = insertPhoto(source2Id, aliceId);
    String aliceFindId =
        insertFind(source2Id, aliceId, alicePhoto, START.plus(Duration.ofHours(2)));

    clock.advance(Duration.ofHours(3));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + source2Id + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + target2Id + "\"}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + target2Id).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(alicePhoto));

    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aliceFindId);
    assertThat(aliceBonus).isEqualTo(10);

    // Reset: create new editions for the next scenario.
    String source3Id = createEdition(bobCookie, flavourId, "Source 3");
    String target3Id = createEdition(bobCookie, flavourId, "Target 3");

    // Source no finds -> target with Bob T1 find: after merge GET target discoverer Bob bonus Bob
    // 10
    // unchanged.
    String bobPhoto = insertPhoto(target3Id, bobId);
    String bobFindId = insertFind(target3Id, bobId, bobPhoto, START.plus(Duration.ofHours(1)));

    clock.advance(Duration.ofHours(4));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + source3Id + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + target3Id + "\"}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + target3Id).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(bobId));

    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, bobFindId);
    assertThat(bobBonus).isEqualTo(10);
  }

  // --- EAN canonical ---

  @Test
  void eanCanonical() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "EAN Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Insert EAN row on source via SQL.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "123456789012",
        sourceId,
        aliceId,
        Timestamps.format(START));

    // Merge source into target.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // GET EAN: editionId target and nested edition.id target/name target.
    mockMvc
        .perform(get("/api/eans/123456789012").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(targetId))
        .andExpect(jsonPath("$.edition.id").value(targetId))
        .andExpect(jsonPath("$.edition.name").value("Target"));

    // POST new EAN with editionId source (merged): stored DB edition_id target and response
    // editionId target.
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"987654321098\",\"editionId\":\"" + sourceId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(targetId));

    String storedEditionId =
        jdbcTemplate.queryForObject(
            "SELECT edition_id FROM eans WHERE code = ?", String.class, "987654321098");
    assertThat(storedEditionId).isEqualTo(targetId);

    // POST EAN with deleted edition: 404 EDITION_NOT_FOUND.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        targetId);
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"555555555555\",\"editionId\":\"" + targetId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  // --- Duplicate EAN codes across cluster editions ---

  @Test
  void duplicateEanCodeAcrossClusterEditionsReportedOnce() throws Exception {
    String flavourId =
        createFlavour(bobCookie, createBrand(bobCookie, "Dup Code Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Two distinct eans rows sharing one code, attached to the two cluster editions.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "123456789012",
        sourceId,
        aliceId,
        Timestamps.format(START));
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        "123456789012",
        targetId,
        bobId,
        Timestamps.format(START));

    // Merge source into target.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // GET canonical edition detail: the shared code appears exactly once.
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.eans.length()").value(1))
        .andExpect(jsonPath("$.eans[0]").value("123456789012"));

    // GET the merged source alias: resolves to the same canonical detail, also once.
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(targetId))
        .andExpect(jsonPath("$.eans.length()").value(1))
        .andExpect(jsonPath("$.eans[0]").value("123456789012"));
  }

  // --- Sync changes and delta ---

  @Test
  void syncChangesAndDelta() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Sync Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Insert photos and finds on both editions.
    String alicePhoto = insertPhoto(sourceId, aliceId);
    String bobPhoto = insertPhoto(targetId, bobId);
    String carolPhoto = insertPhoto(targetId, carolId);

    String aliceFindId = insertFind(sourceId, aliceId, alicePhoto, START.minus(Duration.ofDays(1)));
    String bobFindId = insertFind(targetId, bobId, bobPhoto, START.minus(Duration.ofDays(2)));
    String carolFindId = insertFind(targetId, carolId, carolPhoto, START.minus(Duration.ofDays(3)));

    long baseline = maxSeq();

    // Merge source into target.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // sync_changes after baseline contains EDITION rows for source and target and FIND row for each
    // find.
    List<Map<String, Object>> changes =
        jdbcTemplate.queryForList(
            "SELECT entity_type, entity_id FROM sync_changes WHERE seq > ? ORDER BY seq", baseline);
    assertThat(changes)
        .contains(
            Map.of("entity_type", "EDITION", "entity_id", sourceId),
            Map.of("entity_type", "EDITION", "entity_id", targetId),
            Map.of("entity_type", "FIND", "entity_id", aliceFindId),
            Map.of("entity_type", "FIND", "entity_id", bobFindId),
            Map.of("entity_type", "FIND", "entity_id", carolFindId));

    // GET /api/sync/catalog?cursor=baseline: editions list includes source (mergedIntoId target,
    // canonicalId target) and target; myFinds reflects updated bonuses.
    Map<String, Object> body = getJson(bobCookie, String.valueOf(baseline));
    assertThat(body.get("fullReset")).isEqualTo(false);

    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(2);

    // Find source edition in the list.
    Map<String, Object> sourceEdition = null;
    Map<String, Object> targetEdition = null;
    for (Map<String, Object> edition : editions) {
      if (sourceId.equals(edition.get("id"))) {
        sourceEdition = edition;
      } else if (targetId.equals(edition.get("id"))) {
        targetEdition = edition;
      }
    }
    assertThat(sourceEdition).isNotNull();
    assertThat(sourceEdition).containsEntry("mergedIntoId", targetId);
    assertThat(sourceEdition).containsEntry("canonicalId", targetId);

    assertThat(targetEdition).isNotNull();
    // mergedIntoId key is always present; null for an unmerged edition.
    assertThat(targetEdition).containsEntry("mergedIntoId", null);

    // myFinds: SyncService maps finds to canonical edition and dedupes per user per cluster, so
    // each user gets exactly one entry. Carol has the earliest find (START-3 days) with a photo,
    // so she is the discoverer with bonus 10; Bob and Alice get 0.
    List<Map<String, Object>> bobFinds = listOfMaps(body.get("myFinds"));
    assertThat(bobFinds).hasSize(1);
    Map<String, Object> bobFind = bobFinds.get(0);
    assertThat(bobFind).containsEntry("id", bobFindId);
    assertThat(bobFind).containsEntry("editionId", targetId);
    assertThat(bobFind).containsEntry("discoveryBonus", 0);
    assertThat(bobFind).containsEntry("isDiscoverer", false);

    Map<String, Object> carolBody = getJson(carolCookie, String.valueOf(baseline));
    List<Map<String, Object>> carolFinds = listOfMaps(carolBody.get("myFinds"));
    assertThat(carolFinds).hasSize(1);
    Map<String, Object> carolFind = carolFinds.get(0);
    assertThat(carolFind).containsEntry("id", carolFindId);
    assertThat(carolFind).containsEntry("editionId", targetId);
    assertThat(carolFind).containsEntry("discoveryBonus", 10);
    assertThat(carolFind).containsEntry("isDiscoverer", true);

    Map<String, Object> aliceBody = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> aliceFinds = listOfMaps(aliceBody.get("myFinds"));
    assertThat(aliceFinds).hasSize(1);
    Map<String, Object> aliceFind = aliceFinds.get(0);
    assertThat(aliceFind).containsEntry("id", aliceFindId);
    // Alice's find was on the merged source edition; it is mapped to the canonical target.
    assertThat(aliceFind).containsEntry("editionId", targetId);
    assertThat(aliceFind).containsEntry("discoveryBonus", 0);
    assertThat(aliceFind).containsEntry("isDiscoverer", false);

    // Source updated_at not null (merged at clock time).
    String sourceUpdatedAt =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, sourceId);
    assertThat(sourceUpdatedAt).isEqualTo(Timestamps.format(START.plus(Duration.ofHours(1))));
  }

  // --- Transaction: invalid cross-flavour merge leaves no trace ---

  @Test
  void transaction() throws Exception {
    String flavourA = createFlavour(bobCookie, createBrand(bobCookie, "Brand A"), "Flavour A");
    String flavourB = createFlavour(bobCookie, createBrand(bobCookie, "Brand B"), "Flavour B");
    String sourceId = createEdition(bobCookie, flavourA, "Source");
    String targetId = createEdition(bobCookie, flavourB, "Target");

    long baseline = maxSeq();

    // Invalid cross-flavour merge.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No edition_merges row and source merged_into_id null.
    Integer mergeCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM edition_merges", Integer.class);
    assertThat(mergeCount).isZero();

    String mergedIntoId =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, sourceId);
    assertThat(mergedIntoId).isNull();

    // No sync changes recorded.
    assertThat(maxSeq()).isEqualTo(baseline);
  }

  // --- Helpers ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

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

  private String insertFind(
      String editionId, String userId, String photoId, Instant effectiveFoundAt) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
        id,
        editionId,
        userId,
        photoId,
        Timestamps.format(effectiveFoundAt),
        Timestamps.format(effectiveFoundAt),
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", id, photoId);
    return id;
  }

  @SuppressWarnings("unchecked")
  private static List<Map<String, Object>> listOfMaps(Object value) {
    return (List<Map<String, Object>>) value;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-merge-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
