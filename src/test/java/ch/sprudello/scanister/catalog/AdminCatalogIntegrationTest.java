package ch.sprudello.scanister.catalog;

import static org.assertj.core.api.Assertions.assertThat;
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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for admin catalogue operations (E3-S5). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(AdminCatalogIntegrationTest.AdminCatalogTestConfiguration.class)
class AdminCatalogIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class AdminCatalogTestConfiguration {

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

  // --- Permissions and validation ---

  @Test
  void permissionsAndValidation() throws Exception {
    String brandId = createBrand(bobCookie, "Admin Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Test Edition");

    // Unauthenticated requests are rejected.
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore"))
        .andExpect(status().isUnauthorized());

    mockMvc.perform(get("/api/admin/editions/deleted")).andExpect(status().isUnauthorized());

    // Non-admin member is forbidden.
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(bobCookie))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(bobCookie))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(get("/api/admin/editions/deleted").cookie(bobCookie))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    // Admin delete/restore of unknown edition returns 404.
    mockMvc
        .perform(post("/api/admin/editions/nonexistent/delete").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    mockMvc
        .perform(post("/api/admin/editions/nonexistent/restore").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Admin delete succeeds.
    clock.advance(Duration.ofHours(1));
    Instant now = clock.instant();
    long maxSeqBefore = maxSeq();

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.name").value("Test Edition"))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.deleted").value(true))
        .andExpect(jsonPath("$.deletedAt").value(Timestamps.format(now)))
        .andExpect(jsonPath("$.deletedBy").value(aliceId));

    // DB state: deleted_at and deleted_by set, updated_at equals now.
    String deletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionId);
    assertThat(deletedAt).isEqualTo(Timestamps.format(now));

    String deletedBy =
        jdbcTemplate.queryForObject(
            "SELECT deleted_by FROM editions WHERE id = ?", String.class, editionId);
    assertThat(deletedBy).isEqualTo(aliceId);

    String updatedAt =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionId);
    assertThat(updatedAt).isEqualTo(Timestamps.format(now));

    // sync_changes increased.
    long maxSeqAfter = maxSeq();
    assertThat(maxSeqAfter).isGreaterThan(maxSeqBefore);

    // Audit trail: one EDITION_DELETE row for alice at now.
    Integer deleteAuditCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_DELETE' AND edition_id = ? AND actor_id = ?",
            Integer.class,
            editionId,
            aliceId);
    assertThat(deleteAuditCount).isEqualTo(1);

    String deleteAuditCreatedAt =
        jdbcTemplate.queryForObject(
            "SELECT created_at FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_DELETE' AND edition_id = ? AND actor_id = ?",
            String.class,
            editionId,
            aliceId);
    assertThat(deleteAuditCreatedAt).isEqualTo(Timestamps.format(now));

    // Delete again returns 409 EDITION_ALREADY_DELETED.
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_ALREADY_DELETED"));

    // Restore succeeds.
    clock.advance(Duration.ofHours(1));
    Instant restoreTime = clock.instant();

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.name").value("Test Edition"))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.deleted").value(false))
        .andExpect(jsonPath("$.deletedAt").doesNotExist())
        .andExpect(jsonPath("$.deletedBy").doesNotExist());

    // DB state: deleted_at and deleted_by cleared.
    String restoredDeletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionId);
    assertThat(restoredDeletedAt).isNull();

    String restoredDeletedBy =
        jdbcTemplate.queryForObject(
            "SELECT deleted_by FROM editions WHERE id = ?", String.class, editionId);
    assertThat(restoredDeletedBy).isNull();

    // Restore again returns 409 EDITION_NOT_DELETED.
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_DELETED"));

    // Audit trail: one EDITION_RESTORE row for alice at restoreTime.
    Integer restoreAuditCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_RESTORE' AND edition_id = ? AND actor_id = ?",
            Integer.class,
            editionId,
            aliceId);
    assertThat(restoreAuditCount).isEqualTo(1);

    String restoreAuditCreatedAt =
        jdbcTemplate.queryForObject(
            "SELECT created_at FROM catalog_admin_audit"
                + " WHERE action = 'EDITION_RESTORE' AND edition_id = ? AND actor_id = ?",
            String.class,
            editionId,
            aliceId);
    assertThat(restoreAuditCreatedAt).isEqualTo(Timestamps.format(restoreTime));
  }

  // --- Hidden and restore with data ---

  @Test
  void hiddenAndRestoreWithData() throws Exception {
    String brandId = createBrand(bobCookie, "Data Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Data Edition");

    // Insert photo and find for Alice with place and discovery_bonus 10.
    String photoId = insertPhoto(editionId, aliceId);
    jdbcTemplate.update("UPDATE photos SET is_title = 1 WHERE id = ?", photoId);

    Instant effectiveTime = START.plus(Duration.ofHours(2));
    String findId = insertFind(editionId, aliceId, photoId, effectiveTime, "Zurich");
    jdbcTemplate.update("UPDATE finds SET discovery_bonus = 10 WHERE id = ?", findId);

    // Insert EAN.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at) VALUES (?, ?, ?, 'OURS',"
            + " ?, ?)",
        UUID.randomUUID().toString(),
        "4006381333931",
        editionId,
        aliceId,
        Timestamps.format(START));

    // GET edition: ownerCount 1, discoverer Alice, title photo.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(photoId));

    long baseline = maxSeq();

    // Admin delete edition.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // GET edition returns 404 EDITION_NOT_FOUND.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // GET flavour: editions length 0, ownedEditionCount 0.
    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editions.length()").value(0))
        .andExpect(jsonPath("$.ownedEditionCount").value(0));

    // GET brand detail: flavour present, its editionCount 0 and ownedEditionCount 0.
    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(0))
        .andExpect(jsonPath("$.flavours.length()").value(1))
        .andExpect(jsonPath("$.flavours[0].editionCount").value(0))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(0));

    // GET brands list: bob's brand has editionCount 0 and ownedEditionCount 0.
    mockMvc
        .perform(get("/api/catalog/brands").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].editionCount").value(0))
        .andExpect(jsonPath("$[0].ownedEditionCount").value(0));

    // GET collection: empty.
    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));

    // GET EAN returns 404 EAN_NOT_FOUND.
    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EAN_NOT_FOUND"));

    // GET sync/catalog: fullReset true, editions list contains edition with deleted true.
    MvcResult fullSync =
        mockMvc
            .perform(get("/api/sync/catalog").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn();
    String fullBody = fullSync.getResponse().getContentAsString();
    Map<String, Object> fullJson = JsonPath.read(fullBody, "$");
    assertThat(fullJson.get("fullReset")).isEqualTo(true);

    List<Map<String, Object>> fullEditions = listOfMaps(fullJson.get("editions"));
    Map<String, Object> deletedEdition = null;
    for (Map<String, Object> edition : fullEditions) {
      if (editionId.equals(edition.get("id"))) {
        deletedEdition = edition;
        break;
      }
    }
    assertThat(deletedEdition).isNotNull();
    assertThat(deletedEdition).containsEntry("deleted", true);
    assertThat(deletedEdition.get("deletedAt")).isNotNull();

    // GET sync/catalog?cursor=baseline: delta editions contains edition deleted true.
    MvcResult deltaSync =
        mockMvc
            .perform(
                get("/api/sync/catalog")
                    .cookie(aliceCookie)
                    .param("cursor", String.valueOf(baseline)))
            .andExpect(status().isOk())
            .andReturn();
    String deltaBody = deltaSync.getResponse().getContentAsString();
    Map<String, Object> deltaJson = JsonPath.read(deltaBody, "$");

    List<Map<String, Object>> deltaEditions = listOfMaps(deltaJson.get("editions"));
    Map<String, Object> deltaDeletedEdition = null;
    for (Map<String, Object> edition : deltaEditions) {
      if (editionId.equals(edition.get("id"))) {
        deltaDeletedEdition = edition;
        break;
      }
    }
    assertThat(deltaDeletedEdition).isNotNull();
    assertThat(deltaDeletedEdition).containsEntry("deleted", true);

    // Restore edition.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    // GET edition: ownerCount 1, discoverer Alice, title photo.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(photoId));

    // GET flavour: editions length 1.
    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editions.length()").value(1))
        .andExpect(jsonPath("$.editions[0].id").value(editionId));

    // GET collection: length 1, editionId matches.
    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(editionId));

    // GET EAN: 200, editionId matches.
    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(editionId));

    // DB: find/photo/ean row ids unchanged, discovery_bonus still 10.
    String restoredFindId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM finds WHERE edition_id = ?", String.class, editionId);
    assertThat(restoredFindId).isEqualTo(findId);

    Integer bonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, findId);
    assertThat(bonus).isEqualTo(10);

    String restoredPhotoId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM photos WHERE edition_id = ?", String.class, editionId);
    assertThat(restoredPhotoId).isEqualTo(photoId);

    String restoredEanEditionId =
        jdbcTemplate.queryForObject(
            "SELECT edition_id FROM eans WHERE code = ?", String.class, "4006381333931");
    assertThat(restoredEanEditionId).isEqualTo(editionId);

    // GET sync/catalog?cursor=baseline: delta edition deleted false/deletedAt null.
    MvcResult finalSync =
        mockMvc
            .perform(
                get("/api/sync/catalog")
                    .cookie(aliceCookie)
                    .param("cursor", String.valueOf(baseline)))
            .andExpect(status().isOk())
            .andReturn();
    String finalBody = finalSync.getResponse().getContentAsString();
    Map<String, Object> finalJson = JsonPath.read(finalBody, "$");

    List<Map<String, Object>> finalEditions = listOfMaps(finalJson.get("editions"));
    Map<String, Object> finalRestoredEdition = null;
    for (Map<String, Object> edition : finalEditions) {
      if (editionId.equals(edition.get("id"))) {
        finalRestoredEdition = edition;
        break;
      }
    }
    assertThat(finalRestoredEdition).isNotNull();
    assertThat(finalRestoredEdition).containsEntry("deleted", false);
    assertThat(finalRestoredEdition.get("deletedAt")).isNull();
  }

  @Test
  void mergedInteractions() throws Exception {
    String brandId = createBrand(bobCookie, "Merge Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "A");
    String editionB = createEdition(bobCookie, flavourId, "B");

    // Merge A into B.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionA + "/merge")
                .cookie(aliceCookie)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionB + "\"}"))
        .andExpect(status().isOk());

    String mergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, editionA);
    assertThat(mergeId).isNotNull();

    // Deleting merged edition A returns 409 EDITION_MERGED with canonicalEditionId B.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(editionB));

    // Deleting canonical edition B returns 409 EDITION_HAS_MERGES.
    mockMvc
        .perform(post("/api/admin/editions/" + editionB + "/delete").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_HAS_MERGES"));

    // Verify A merged_into_id B and B deleted_at null.
    String mergedIntoId =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, editionA);
    assertThat(mergedIntoId).isEqualTo(editionB);

    String bDeletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionB);
    assertThat(bDeletedAt).isNull();

    // Undo merge.
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Delete A now succeeds.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // The API cannot reach a deleted+merged state through normal operations: delete rejects
    // merged editions (EDITION_MERGED) and merge rejects deleted editions. We simulate it via
    // direct SQL to verify the service defensively handles this edge case.

    // Simulate deleted A having merged_into_id B so restore hits EDITION_MERGED.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", editionB, editionA);

    // Restore A returns 409 EDITION_MERGED with canonicalEditionId B.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/restore").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_MERGED"))
        .andExpect(jsonPath("$.error.canonicalEditionId").value(editionB));

    // Verify A deleted_at is non-null.
    String aDeletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionA);
    assertThat(aDeletedAt).isNotNull();

    // Reset A merged_into_id to NULL.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = NULL WHERE id = ?", editionA);

    // Restore A now succeeds.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Verify A deleted_at is null.
    String restoredDeletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionA);
    assertThat(restoredDeletedAt).isNull();
  }

  @Test
  void restoreNameCollision() throws Exception {
    String brandId = createBrand(bobCookie, "Collision Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "250ml");

    // Delete A.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Create B with same name under same flavour.
    String body =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(bobCookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"250ml\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String editionB = JsonPath.read(body, "$.id");

    // Restore A returns 409 DUPLICATE_EDITION with existingEditionId B.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/restore").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"))
        .andExpect(jsonPath("$.error.existingEditionId").value(editionB));

    // Verify A still deleted.
    String aDeletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM editions WHERE id = ?", String.class, editionA);
    assertThat(aDeletedAt).isNotNull();

    // Delete B.
    mockMvc
        .perform(post("/api/admin/editions/" + editionB + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Restore A now succeeds.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Restore B returns 409 DUPLICATE_EDITION with existingEditionId A.
    mockMvc
        .perform(post("/api/admin/editions/" + editionB + "/restore").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"))
        .andExpect(jsonPath("$.error.existingEditionId").value(editionA));
  }

  @Test
  void deletedListAudit() throws Exception {
    String brandId = createBrand(bobCookie, "Audit Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "A edition");
    String editionB = createEdition(bobCookie, flavourId, "B edition");

    // Advance clock and delete A.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Advance clock and delete B.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/admin/editions/" + editionB + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // GET deleted list: length 2, order [0] B [1] A.
    MvcResult deletedResult =
        mockMvc
            .perform(get("/api/admin/editions/deleted").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(2))
            .andReturn();

    String deletedBody = deletedResult.getResponse().getContentAsString();
    List<Map<String, Object>> deletedList = JsonPath.read(deletedBody, "$");

    assertThat(deletedList.get(0).get("id")).isEqualTo(editionB);
    assertThat(deletedList.get(1).get("id")).isEqualTo(editionA);

    // Assert keys for [0] B.
    Map<String, Object> firstDeleted = deletedList.get(0);
    assertThat(firstDeleted).containsKeys("id", "name", "flavourName", "brandName");
    assertThat(firstDeleted).containsEntry("deleted", true);
    assertThat(firstDeleted.get("deletedAt")).isNotNull();
    assertThat(firstDeleted.get("deletedBy")).isEqualTo(aliceId);
    assertThat(firstDeleted.get("deletedByName")).isEqualTo("Alice");

    // Restore A.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    // GET deleted list: length 1, id B.
    mockMvc
        .perform(get("/api/admin/editions/deleted").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].id").value(editionB));

    // Mark Alice as deleted.
    jdbcTemplate.update(
        "UPDATE users SET deleted_at = ?, disabled_at = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));

    // Create Carol Admin.
    String carolId = userRepository.insert("Carol Admin", "ADMIN", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);

    // GET deleted list with Carol: [0].id B, deletedByName "Former member".
    mockMvc
        .perform(get("/api/admin/editions/deleted").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].id").value(editionB))
        .andExpect(jsonPath("$[0].deletedByName").value("Former member"));
  }

  @Test
  void errorsLeaveNoTrace() throws Exception {
    String brandId = createBrand(bobCookie, "Trace Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "A");
    String editionB = createEdition(bobCookie, flavourId, "B");

    // Capture baseline maxSeq.
    long baselineMaxSeq = maxSeq();

    // Delete A.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Capture A updated_at (deleted time).
    String aUpdatedAtAfterDelete =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionA);

    // Advance clock.
    clock.advance(Duration.ofHours(1));

    // Attempt delete A again: 409 EDITION_ALREADY_DELETED.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_ALREADY_DELETED"));

    // Verify A updated_at unchanged and maxSeq unchanged (no sync on error).
    String aUpdatedAtAfterFailedDelete =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionA);
    assertThat(aUpdatedAtAfterFailedDelete).isEqualTo(aUpdatedAtAfterDelete);

    long maxSeqAfterFailedDelete = maxSeq();
    assertThat(maxSeqAfterFailedDelete)
        .isGreaterThan(baselineMaxSeq); // The delete recorded a sync change.

    // Attempt restore non-deleted B: 409 EDITION_NOT_DELETED.
    String bUpdatedAtBefore =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionB);
    long maxSeqBeforeFailedRestore = maxSeq();

    mockMvc
        .perform(post("/api/admin/editions/" + editionB + "/restore").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_DELETED"));

    // Verify B updated_at unchanged and maxSeq unchanged.
    String bUpdatedAtAfterFailedRestore =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionB);
    assertThat(bUpdatedAtAfterFailedRestore).isEqualTo(bUpdatedAtBefore);

    long maxSeqAfterFailedRestore = maxSeq();
    assertThat(maxSeqAfterFailedRestore).isEqualTo(maxSeqBeforeFailedRestore);

    // Create C edition.
    String editionC = createEdition(bobCookie, flavourId, "C");

    // Merge C into B (B is active canonical).
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionC + "/merge")
                .cookie(aliceCookie)
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionB + "\"}"))
        .andExpect(status().isOk());

    // Capture baseline2 after merge.
    long baseline2 = maxSeq();

    // Attempt delete B (canonical with active child C): 409 EDITION_HAS_MERGES.
    String bUpdatedAtBeforeDeleteAttempt =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionB);
    String cMergedIntoIdBefore =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, editionC);

    mockMvc
        .perform(post("/api/admin/editions/" + editionB + "/delete").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("EDITION_HAS_MERGES"));

    // Verify B updated_at equals pre-attempt, merged/alias unchanged, maxSeq == baseline2.
    String bUpdatedAtAfterFailedDelete =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, editionB);
    assertThat(bUpdatedAtAfterFailedDelete).isEqualTo(bUpdatedAtBeforeDeleteAttempt);

    String cMergedIntoIdAfter =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, editionC);
    assertThat(cMergedIntoIdAfter).isEqualTo(cMergedIntoIdBefore);

    long finalMaxSeq = maxSeq();
    assertThat(finalMaxSeq).isEqualTo(baseline2);
  }

  @Test
  void auditTrailSurvivesRestoreAndMultipleDeleteCycles() throws Exception {
    String brandId = createBrand(bobCookie, "Audit Cycle Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Cycle Edition");

    // T1: Alice deletes.
    clock.advance(Duration.ofHours(1));
    Instant t1 = clock.instant();
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // T2: Carol (admin) restores.
    clock.advance(Duration.ofHours(1));
    Instant t2 = clock.instant();
    String carolId = userRepository.insert("Carol Admin", "ADMIN", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(carolCookie))
        .andExpect(status().isOk());

    // T3: Alice deletes again.
    clock.advance(Duration.ofHours(1));
    Instant t3 = clock.instant();
    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Query audit rows ordered by created_at: expect 3 rows.
    List<Map<String, Object>> auditRows =
        jdbcTemplate.queryForList(
            "SELECT action, actor_id, created_at FROM catalog_admin_audit"
                + " WHERE edition_id = ? ORDER BY rowid",
            editionId);

    assertThat(auditRows).hasSize(3);

    // Row 1: EDITION_DELETE by alice at T1.
    assertThat(auditRows.get(0).get("action")).isEqualTo("EDITION_DELETE");
    assertThat(auditRows.get(0).get("actor_id")).isEqualTo(aliceId);
    assertThat(auditRows.get(0).get("created_at")).isEqualTo(Timestamps.format(t1));

    // Row 2: EDITION_RESTORE by carol at T2.
    assertThat(auditRows.get(1).get("action")).isEqualTo("EDITION_RESTORE");
    assertThat(auditRows.get(1).get("actor_id")).isEqualTo(carolId);
    assertThat(auditRows.get(1).get("created_at")).isEqualTo(Timestamps.format(t2));

    // Row 3: EDITION_DELETE by alice at T3.
    assertThat(auditRows.get(2).get("action")).isEqualTo("EDITION_DELETE");
    assertThat(auditRows.get(2).get("actor_id")).isEqualTo(aliceId);
    assertThat(auditRows.get(2).get("created_at")).isEqualTo(Timestamps.format(t3));

    // Deleted list shows the edition with deletedAt T3 and deletedBy alice.
    MvcResult deletedResult =
        mockMvc
            .perform(get("/api/admin/editions/deleted").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn();
    String deletedBody = deletedResult.getResponse().getContentAsString();
    List<Map<String, Object>> deletedList = JsonPath.read(deletedBody, "$");

    Map<String, Object> cycleEdition = null;
    for (Map<String, Object> entry : deletedList) {
      if (editionId.equals(entry.get("id"))) {
        cycleEdition = entry;
        break;
      }
    }
    assertThat(cycleEdition).isNotNull();
    assertThat(cycleEdition.get("deletedAt")).isEqualTo(Timestamps.format(t3));
    assertThat(cycleEdition.get("deletedBy")).isEqualTo(aliceId);
  }

  @Test
  void eanVisibilityOnExistingConflictAndDeletedFlavour() throws Exception {
    String brandId = createBrand(bobCookie, "EAN Vis Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "Edition A");
    String editionB = createEdition(bobCookie, flavourId, "Edition B");

    // Insert EAN pointing at edition A.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, edition_id, source, created_by, created_at) VALUES (?, ?, ?, 'OURS',"
            + " ?, ?)",
        UUID.randomUUID().toString(),
        "4006381333931",
        editionA,
        aliceId,
        Timestamps.format(START));

    // Delete edition A.
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // POST same code with a different (active) edition: succeeds and adds a second target row
    // (multi-target E11-S5); the deleted target is filtered from the response.
    MvcResult conflictResult =
        mockMvc
            .perform(
                post("/api/eans")
                    .cookie(aliceCookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"code\":\"4006381333931\",\"editionId\":\"" + editionB + "\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.existing").value(false))
            .andReturn();
    String conflictBody = conflictResult.getResponse().getContentAsString();
    assertThat(conflictBody).doesNotContain("Edition A");

    // GET lookup of the code returns only the active target.
    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.targets.length()").value(1))
        .andExpect(jsonPath("$.targets[0].editionId").value(editionB));

    // Restore edition A, then POST same code again: the soft-deleted target row for edition A
    // was retained, so createEan finds the existing semantic target and returns existing true
    // (no new row).
    mockMvc
        .perform(post("/api/admin/editions/" + editionA + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"editionId\":\"" + editionA + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.existing").value(true));

    // Both targets are now visible.
    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.targets.length()").value(2));

    // --- Deleted flavour visibility ---

    // Insert EAN pointing at a flavour.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, flavour_id, source, created_by, created_at) VALUES (?, ?, ?, 'OURS',"
            + " ?, ?)",
        UUID.randomUUID().toString(),
        "4006381333932",
        flavourId,
        aliceId,
        Timestamps.format(START));

    // Soft-delete the flavour.
    clock.advance(Duration.ofHours(1));
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ?, deleted_by = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        aliceId,
        flavourId);

    // GET that EAN: 404 EAN_NOT_FOUND (deleted flavour target).
    mockMvc
        .perform(get("/api/eans/4006381333932").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EAN_NOT_FOUND"));

    // POST new code with deleted flavour: 404 FLAVOUR_NOT_FOUND.
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333933\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));
  }

  // --- Helper methods ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  private long maxSeq() {
    Long value =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(seq),0) FROM sync_changes", Long.class);
    return value != null ? value : 0L;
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

  private String insertFind(
      String editionId, String userId, String photoId, Instant effectiveFoundAt, String placeText) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at, place_text)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
        id,
        editionId,
        userId,
        photoId,
        Timestamps.format(effectiveFoundAt),
        Timestamps.format(effectiveFoundAt),
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        placeText);
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", id, photoId);
    return id;
  }

  @SuppressWarnings("unchecked")
  private static List<Map<String, Object>> listOfMaps(Object value) {
    return (List<Map<String, Object>>) value;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-admin-catalog-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-admin-catalog-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
