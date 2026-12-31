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

/** Integration tests for undoing edition merges (E3-S4). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(MergeUndoIntegrationTest.MergeUndoTestConfiguration.class)
class MergeUndoIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class MergeUndoTestConfiguration {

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

  // --- Authentication and validation ---

  @Test
  void authAndValidation() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Auth Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Unauthenticated undo request is rejected.
    mockMvc
        .perform(post("/api/catalog/merges/" + UUID.randomUUID() + "/undo"))
        .andExpect(status().isUnauthorized());

    // Unknown merge id with cookie returns 404 MERGE_NOT_FOUND.
    String unknownId = UUID.randomUUID().toString();
    mockMvc
        .perform(post("/api/catalog/merges/" + unknownId + "/undo").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("MERGE_NOT_FOUND"));

    // Create merge source -> target.
    clock.advance(Duration.ofHours(1));
    String mergeId =
        mockMvc
            .perform(
                post("/api/catalog/editions/" + sourceId + "/merge")
                    .cookie(aliceCookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"targetEditionId\":\"" + targetId + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String mergeIdValue = JsonPath.read(mergeId, "$.id");

    // Bob (MEMBER, not the merger) can undo -> 200, undoneAt set, undoable false.
    clock.advance(Duration.ofHours(1));
    Instant undoTime = clock.instant();
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeIdValue + "/undo").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.undoneAt").value(Timestamps.format(undoTime)))
        .andExpect(jsonPath("$.undoable").value(false));

    // DB: edition_merges undone_by=bobId, undone_at=ISO.
    Map<String, Object> mergeRow =
        jdbcTemplate.queryForMap(
            "SELECT undone_by, undone_at FROM edition_merges WHERE id = ?", mergeIdValue);
    assertThat(mergeRow).containsEntry("undone_by", bobId);
    assertThat(mergeRow).containsEntry("undone_at", Timestamps.format(undoTime));

    // DB: editions source merged_into_id NULL, source updated_at=undo time.
    Map<String, Object> sourceEdition =
        jdbcTemplate.queryForMap(
            "SELECT merged_into_id, updated_at FROM editions WHERE id = ?", sourceId);
    assertThat(sourceEdition).containsEntry("merged_into_id", null);
    assertThat(sourceEdition).containsEntry("updated_at", Timestamps.format(undoTime));

    // GET /api/catalog/merges shows undoneAt and undoable false.
    mockMvc
        .perform(get("/api/catalog/merges").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].id").value(mergeIdValue))
        .andExpect(jsonPath("$[0].undoneAt").value(Timestamps.format(undoTime)))
        .andExpect(jsonPath("$[0].undoable").value(false));

    // Second undo same id -> 409 MERGE_ALREADY_UNDONE no state change.
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeIdValue + "/undo").cookie(bobCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("MERGE_ALREADY_UNDONE"));

    // No state change: undone_by still bobId, source merged_into_id still NULL.
    Map<String, Object> mergeRowAfter =
        jdbcTemplate.queryForMap(
            "SELECT undone_by, undone_at FROM edition_merges WHERE id = ?", mergeIdValue);
    assertThat(mergeRowAfter).containsEntry("undone_by", bobId);
    assertThat(mergeRowAfter).containsEntry("undone_at", Timestamps.format(undoTime));

    Map<String, Object> sourceEditionAfter =
        jdbcTemplate.queryForMap("SELECT merged_into_id FROM editions WHERE id = ?", sourceId);
    assertThat(sourceEditionAfter).containsEntry("merged_into_id", null);

    // Soft-delete source2 and attempt undo -> 409 MERGE_NOT_LATEST (not 404), merge row still
    // active,
    // alias unchanged.
    String source2Id = createEdition(bobCookie, flavourId, "Source2");
    String target2Id = createEdition(bobCookie, flavourId, "Target2");

    clock.advance(Duration.ofHours(1));
    String merge2Id =
        mockMvc
            .perform(
                post("/api/catalog/editions/" + source2Id + "/merge")
                    .cookie(aliceCookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"targetEditionId\":\"" + target2Id + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String merge2IdValue = JsonPath.read(merge2Id, "$.id");

    // Soft-delete source2 edition.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        source2Id);

    // Undo merge with deleted source -> 409 MERGE_NOT_LATEST.
    mockMvc
        .perform(post("/api/catalog/merges/" + merge2IdValue + "/undo").cookie(bobCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("MERGE_NOT_LATEST"));

    // Merge row still active, alias unchanged.
    Map<String, Object> merge2Row =
        jdbcTemplate.queryForMap(
            "SELECT undone_at FROM edition_merges WHERE id = ?", merge2IdValue);
    assertThat(merge2Row).containsEntry("undone_at", null);

    String source2Alias =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, source2Id);
    assertThat(source2Alias).isEqualTo(target2Id);

    // Restore deleted source.
    jdbcTemplate.update("UPDATE editions SET deleted_at = NULL WHERE id = ?", source2Id);

    // Soft-delete target2 and attempt undo -> 409 MERGE_NOT_LATEST.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        target2Id);

    mockMvc
        .perform(post("/api/catalog/merges/" + merge2IdValue + "/undo").cookie(bobCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("MERGE_NOT_LATEST"));

    // Merge row still active, alias unchanged.
    Map<String, Object> merge2RowAfter =
        jdbcTemplate.queryForMap(
            "SELECT undone_at FROM edition_merges WHERE id = ?", merge2IdValue);
    assertThat(merge2RowAfter).containsEntry("undone_at", null);

    String source2AliasAfter =
        jdbcTemplate.queryForObject(
            "SELECT merged_into_id FROM editions WHERE id = ?", String.class, source2Id);
    assertThat(source2AliasAfter).isEqualTo(target2Id);
  }

  // --- Restore discoverer, title, bonus and data preservation ---

  @Test
  void restoreDiscovererTitleBonusAndDataPreservation() throws Exception {
    String flavourId =
        createFlavour(bobCookie, createBrand(bobCookie, "Restore Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Alice find on source T2 photo bonus10 title, Bob find on target T1 earlier photo bonus10
    // title.
    String alicePhotoId = insertPhoto(sourceId, aliceId);
    String bobPhotoId = insertPhoto(targetId, bobId);

    String aliceFindId =
        insertFind(sourceId, aliceId, alicePhotoId, START.plus(Duration.ofHours(2)));
    String bobFindId = insertFind(targetId, bobId, bobPhotoId, START.plus(Duration.ofHours(1)));

    // EAN on source and EAN on target.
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

    long baseline = maxSeq();

    // Merge source->target via POST (Bob merged) => GET target discoverer Bob (earlier), ownerCount
    // 2, bonus Alice 0 Bob 10, title Bob; EAN source resolves target.
    clock.advance(Duration.ofHours(3));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.ownerCount").value(2))
        .andExpect(jsonPath("$.titlePhotoId").value(bobPhotoId));

    Integer aliceBonusAfterMerge =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aliceFindId);
    assertThat(aliceBonusAfterMerge).isEqualTo(0);
    Integer bobBonusAfterMerge =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, bobFindId);
    assertThat(bobBonusAfterMerge).isEqualTo(10);

    mockMvc
        .perform(get("/api/eans/123456789012").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(targetId));

    // Undo merge via POST -> 200.
    clock.advance(Duration.ofHours(1));
    Instant undoTime = clock.instant();
    String undoBody =
        mockMvc
            .perform(
                post("/api/catalog/merges/" + findMergeId(sourceId, targetId) + "/undo")
                    .cookie(bobCookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    Object undoneAt = JsonPath.read(undoBody, "$.undoneAt");
    assertThat(undoneAt).isEqualTo(Timestamps.format(undoTime));

    // Assert GET source returns canonical source id/name, mergedIntoId null, ownerCount 1,
    // discoverer Alice, discovererName Alice, titlePhotoId Alice photo.
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(sourceId))
        .andExpect(jsonPath("$.name").value("Source"))
        .andExpect(jsonPath("$.mergedIntoId").doesNotExist())
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.discovererName").value("Alice"))
        .andExpect(jsonPath("$.titlePhotoId").value(alicePhotoId));

    // GET target returns id target ownerCount 1, discoverer Bob, titlePhotoId Bob photo.
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(targetId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.titlePhotoId").value(bobPhotoId));

    // DB bonuses Alice 10 Bob 10.
    Integer aliceBonusAfterUndo =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aliceFindId);
    assertThat(aliceBonusAfterUndo).isEqualTo(10);
    Integer bobBonusAfterUndo =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, bobFindId);
    assertThat(bobBonusAfterUndo).isEqualTo(10);

    // Photos is_title: Alice source photo 1, Bob target photo 1 (each edition its own).
    Integer aliceTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, alicePhotoId);
    assertThat(aliceTitle).isEqualTo(1);
    Integer bobTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, bobPhotoId);
    assertThat(bobTitle).isEqualTo(1);

    // Find/photo/EAN row ids/counts and edition_id unchanged from before merge (EAN row still
    // edition_id source).
    List<Map<String, Object>> finds = jdbcTemplate.queryForList("SELECT id, edition_id FROM finds");
    assertThat(finds).hasSize(2);
    assertThat(finds)
        .contains(
            Map.of("id", aliceFindId, "edition_id", sourceId),
            Map.of("id", bobFindId, "edition_id", targetId));

    List<Map<String, Object>> photos =
        jdbcTemplate.queryForList("SELECT id, edition_id FROM photos");
    assertThat(photos).hasSize(2);
    assertThat(photos)
        .contains(
            Map.of("id", alicePhotoId, "edition_id", sourceId),
            Map.of("id", bobPhotoId, "edition_id", targetId));

    List<Map<String, Object>> eans = jdbcTemplate.queryForList("SELECT code, edition_id FROM eans");
    assertThat(eans).hasSize(2);
    assertThat(eans)
        .contains(
            Map.of("code", "123456789012", "edition_id", sourceId),
            Map.of("code", "987654321098", "edition_id", targetId));

    // GET `/api/eans/{sourceCode}` editionId source nested edition.id source; target code target.
    mockMvc
        .perform(get("/api/eans/123456789012").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(sourceId))
        .andExpect(jsonPath("$.edition.id").value(sourceId));

    mockMvc
        .perform(get("/api/eans/987654321098").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(targetId))
        .andExpect(jsonPath("$.edition.id").value(targetId));

    // Sync changes after baseline before undo include EDITION/FIND for source and target finds.
    List<Map<String, Object>> changes =
        jdbcTemplate.queryForList(
            "SELECT entity_type, entity_id FROM sync_changes WHERE seq > ? ORDER BY seq", baseline);
    assertThat(changes)
        .contains(
            Map.of("entity_type", "EDITION", "entity_id", sourceId),
            Map.of("entity_type", "EDITION", "entity_id", targetId),
            Map.of("entity_type", "FIND", "entity_id", aliceFindId),
            Map.of("entity_type", "FIND", "entity_id", bobFindId));

    // Delta after baseline includes source mergedIntoId null/canonicalId source and target
    // mergedIntoId null, myFinds for Alice editionId source bonus 10 isDiscoverer true; Bob
    // editionId target bonus 10.
    Map<String, Object> aliceBody = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> aliceEditions = listOfMaps(aliceBody.get("editions"));
    assertThat(aliceEditions).hasSize(2);

    Map<String, Object> aliceSourceEdition = null;
    Map<String, Object> aliceTargetEdition = null;
    for (Map<String, Object> edition : aliceEditions) {
      if (sourceId.equals(edition.get("id"))) {
        aliceSourceEdition = edition;
      } else if (targetId.equals(edition.get("id"))) {
        aliceTargetEdition = edition;
      }
    }
    assertThat(aliceSourceEdition).isNotNull();
    assertThat(aliceSourceEdition).containsEntry("mergedIntoId", null);
    assertThat(aliceSourceEdition).containsEntry("canonicalId", sourceId);

    assertThat(aliceTargetEdition).isNotNull();
    assertThat(aliceTargetEdition).containsEntry("mergedIntoId", null);

    List<Map<String, Object>> aliceFinds = listOfMaps(aliceBody.get("myFinds"));
    assertThat(aliceFinds).hasSize(1);
    Map<String, Object> aliceFind = aliceFinds.get(0);
    assertThat(aliceFind).containsEntry("id", aliceFindId);
    assertThat(aliceFind).containsEntry("editionId", sourceId);
    assertThat(aliceFind).containsEntry("discoveryBonus", 10);
    assertThat(aliceFind).containsEntry("isDiscoverer", true);

    Map<String, Object> bobBody = getJson(bobCookie, String.valueOf(baseline));
    List<Map<String, Object>> bobFinds = listOfMaps(bobBody.get("myFinds"));
    assertThat(bobFinds).hasSize(1);
    Map<String, Object> bobFind = bobFinds.get(0);
    assertThat(bobFind).containsEntry("id", bobFindId);
    assertThat(bobFind).containsEntry("editionId", targetId);
    assertThat(bobFind).containsEntry("discoveryBonus", 10);
    assertThat(bobFind).containsEntry("isDiscoverer", true);
  }

  // --- Duplicate owner collection splits on undo ---

  @Test
  void duplicateOwnerCollectionSplitsOnUndo() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Split Brand"), "Original");
    String sourceId = createEdition(bobCookie, flavourId, "Source");
    String targetId = createEdition(bobCookie, flavourId, "Target");

    // Alice has find on source T2 and target T3 (both photos).
    String aliceSourcePhoto = insertPhoto(sourceId, aliceId);
    String aliceTargetPhoto = insertPhoto(targetId, aliceId);

    String aliceSourceFindId =
        insertFind(sourceId, aliceId, aliceSourcePhoto, START.plus(Duration.ofHours(2)));
    String aliceTargetFindId =
        insertFind(targetId, aliceId, aliceTargetPhoto, START.plus(Duration.ofHours(3)));

    // Merge source->target -> GET `/api/collections/me` Alice 1 item editionId target earliest T2.
    clock.advance(Duration.ofHours(4));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(targetId))
        .andExpect(jsonPath("$[0].findId").value(aliceSourceFindId));

    // Undo -> GET collection 2 items (one source T2, one target T3), order newest effective first
    // (target T3 then source T2); source item isDiscoverer/title cluster for source; target item
    // for target.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/merges/" + findMergeId(sourceId, targetId) + "/undo")
                .cookie(bobCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        // Newest effective first: target T3 then source T2.
        .andExpect(jsonPath("$[0].editionId").value(targetId))
        .andExpect(jsonPath("$[0].findId").value(aliceTargetFindId))
        .andExpect(jsonPath("$[1].editionId").value(sourceId))
        .andExpect(jsonPath("$[1].findId").value(aliceSourceFindId));

    // Source item isDiscoverer/title cluster for source.
    mockMvc
        .perform(get("/api/catalog/editions/" + sourceId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(aliceSourcePhoto));

    // Target item for target.
    mockMvc
        .perform(get("/api/catalog/editions/" + targetId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(aliceTargetPhoto));

    // Also brand/flavour ownedEditionCount returns appropriate after split (Alice owns 2 canonical
    // editions).
    String brandId =
        JsonPath.read(
            mockMvc
                .perform(get("/api/catalog/brands").cookie(aliceCookie))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString(),
            "$[0].id");

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(2));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(2));
  }

  // --- Chain reverse order ---

  @Test
  void chainReverseOrder() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Chain Brand"), "Original");
    String aId = createEdition(bobCookie, flavourId, "A");
    String bId = createEdition(bobCookie, flavourId, "B");
    String cId = createEdition(bobCookie, flavourId, "C");

    // Add finds on each A/B/C with photo times T3/T2/T1 to verify splits.
    String aPhoto = insertPhoto(aId, aliceId);
    String bPhoto = insertPhoto(bId, bobId);
    String cPhoto = insertPhoto(cId, carolId);

    String aFindId = insertFind(aId, aliceId, aPhoto, START.plus(Duration.ofHours(3)));
    String bFindId = insertFind(bId, bobId, bPhoto, START.plus(Duration.ofHours(2)));
    String cFindId = insertFind(cId, carolId, cPhoto, START.plus(Duration.ofHours(1)));

    // A->B (M1), B->C (M2).
    clock.advance(Duration.ofHours(4));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + aId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + bId + "\"}"))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + bId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + cId + "\"}"))
        .andExpect(status().isOk());

    // GET merges undoable flags: M2 true, M1 false.
    String m2Id = findMergeId(bId, cId);
    String m1Id = findMergeId(aId, bId);

    mockMvc
        .perform(get("/api/catalog/merges").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].id").value(m2Id))
        .andExpect(jsonPath("$[0].undoable").value(true))
        .andExpect(jsonPath("$[1].id").value(m1Id))
        .andExpect(jsonPath("$[1].undoable").value(false));

    // Attempt undo M1 -> 409 MERGE_NOT_LATEST, DB state unchanged (A->B, B->C, M1/M2 active), sync
    // seq unchanged.
    long baseline = maxSeq();

    mockMvc
        .perform(post("/api/catalog/merges/" + m1Id + "/undo").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("MERGE_NOT_LATEST"));

    // DB state unchanged.
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT merged_into_id FROM editions WHERE id = ?", String.class, aId))
        .isEqualTo(bId);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT merged_into_id FROM editions WHERE id = ?", String.class, bId))
        .isEqualTo(cId);

    Integer activeMerges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM edition_merges WHERE undone_at IS NULL", Integer.class);
    assertThat(activeMerges).isEqualTo(2);

    // Sync seq unchanged.
    assertThat(maxSeq()).isEqualTo(baseline);

    // Undo M2 -> 200: B merged_into null, C canonical, A still merged into B; GET B returns id B
    // cluster A+B, GET C returns id C; M1 now undoable true in history, M2 false.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + m2Id + "/undo").cookie(bobCookie))
        .andExpect(status().isOk());

    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT merged_into_id FROM editions WHERE id = ?", String.class, bId))
        .isNull();

    mockMvc
        .perform(get("/api/catalog/editions/" + bId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(bId))
        .andExpect(jsonPath("$.ownerCount").value(2));

    mockMvc
        .perform(get("/api/catalog/editions/" + cId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(cId))
        .andExpect(jsonPath("$.ownerCount").value(1));

    // M1 now undoable true in history, M2 false.
    mockMvc
        .perform(get("/api/catalog/merges").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].id").value(m2Id))
        .andExpect(jsonPath("$[0].undoable").value(false))
        .andExpect(jsonPath("$[1].id").value(m1Id))
        .andExpect(jsonPath("$[1].undoable").value(true));

    // Undo M1 -> 200: A and B split; GET A/B/C each canonical id; all cluster owner counts/bonuses/
    // titles recomputed per edition.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + m1Id + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + aId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(aId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(aPhoto));

    mockMvc
        .perform(get("/api/catalog/editions/" + bId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(bId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.titlePhotoId").value(bPhoto));

    mockMvc
        .perform(get("/api/catalog/editions/" + cId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(cId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(carolId))
        .andExpect(jsonPath("$.titlePhotoId").value(cPhoto));

    // DB all three find bonuses 10.
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aFindId);
    assertThat(aliceBonus).isEqualTo(10);
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, bFindId);
    assertThat(bobBonus).isEqualTo(10);
    Integer carolBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, cFindId);
    assertThat(carolBonus).isEqualTo(10);
  }

  // --- Side branch does not block ---

  @Test
  void sideBranchDoesNotBlock() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Side Brand"), "Original");
    String sourceAId = createEdition(bobCookie, flavourId, "Source A");
    String sourceBId = createEdition(bobCookie, flavourId, "Source B");
    String cId = createEdition(bobCookie, flavourId, "C");

    // Finds on each.
    String aPhoto = insertPhoto(sourceAId, aliceId);
    String bPhoto = insertPhoto(sourceBId, bobId);
    String cPhoto = insertPhoto(cId, carolId);

    String aFindId = insertFind(sourceAId, aliceId, aPhoto, START.plus(Duration.ofHours(3)));
    String bFindId = insertFind(sourceBId, bobId, bPhoto, START.plus(Duration.ofHours(2)));
    String cFindId = insertFind(cId, carolId, cPhoto, START.plus(Duration.ofHours(1)));

    // sourceA->C (M1) and sourceB->C (M2), both active.
    clock.advance(Duration.ofHours(4));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceAId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + cId + "\"}"))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceBId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + cId + "\"}"))
        .andExpect(status().isOk());

    String m1Id = findMergeId(sourceAId, cId);
    String m2Id = findMergeId(sourceBId, cId);

    // Undo M1 allowed -> 200; C still canonical with B merged (GET C ownerCount accounts B+C finds;
    // GET B resolves C); A split canonical.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + m1Id + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + cId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(cId))
        .andExpect(jsonPath("$.ownerCount").value(2));

    mockMvc
        .perform(get("/api/catalog/editions/" + sourceBId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(cId));

    mockMvc
        .perform(get("/api/catalog/editions/" + sourceAId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(sourceAId))
        .andExpect(jsonPath("$.ownerCount").value(1));

    // History M1 undone false undoable, M2 active undoable true.
    mockMvc
        .perform(get("/api/catalog/merges").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].id").value(m2Id))
        .andExpect(jsonPath("$[0].undoable").value(true))
        .andExpect(jsonPath("$[1].id").value(m1Id))
        .andExpect(jsonPath("$[1].undoneAt").isNotEmpty())
        .andExpect(jsonPath("$[1].undoable").value(false));

    // Undo M2 -> 200 all three canonical.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + m2Id + "/undo").cookie(bobCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + sourceAId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(sourceAId));

    mockMvc
        .perform(get("/api/catalog/editions/" + sourceBId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(sourceBId));

    mockMvc
        .perform(get("/api/catalog/editions/" + cId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(cId));

    // All bonuses restored.
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, aFindId);
    assertThat(aliceBonus).isEqualTo(10);
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, bFindId);
    assertThat(bobBonus).isEqualTo(10);
    Integer carolBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE id = ?", Integer.class, cFindId);
    assertThat(carolBonus).isEqualTo(10);
  }

  // --- Empty clusters and re-merge ---

  @Test
  void emptyClustersAndRemege() throws Exception {
    String flavourId = createFlavour(bobCookie, createBrand(bobCookie, "Empty Brand"), "Original");
    String aId = createEdition(bobCookie, flavourId, "A");
    String bId = createEdition(bobCookie, flavourId, "B");

    // Merge empty A->B.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + aId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + bId + "\"}"))
        .andExpect(status().isOk());

    // Undo -> both canonical ownerCount 0 discoverer null title null.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + findMergeId(aId, bId) + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/editions/" + aId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownerCount").value(0))
        .andExpect(jsonPath("$.discovererId").doesNotExist())
        .andExpect(jsonPath("$.titlePhotoId").doesNotExist());

    mockMvc
        .perform(get("/api/catalog/editions/" + bId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownerCount").value(0))
        .andExpect(jsonPath("$.discovererId").doesNotExist())
        .andExpect(jsonPath("$.titlePhotoId").doesNotExist());

    // Then re-merge A->B creates new merge row (new id, old row remains undone), new merge undoable
    // true.
    clock.advance(Duration.ofHours(1));
    String newMergeId =
        JsonPath.read(
            mockMvc
                .perform(
                    post("/api/catalog/editions/" + aId + "/merge")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetEditionId\":\"" + bId + "\"}"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString(),
            "$.id");

    mockMvc
        .perform(get("/api/catalog/merges").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].id").value(newMergeId))
        .andExpect(jsonPath("$[0].undoable").value(true))
        .andExpect(jsonPath("$[1].undoneAt").isNotEmpty())
        .andExpect(jsonPath("$[1].undoable").value(false));

    // Undo new row works.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + newMergeId + "/undo").cookie(bobCookie))
        .andExpect(status().isOk());

    // History length 2 with both undone newest first.
    mockMvc
        .perform(get("/api/catalog/merges").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].id").value(newMergeId))
        .andExpect(jsonPath("$[0].undoneAt").isNotEmpty())
        .andExpect(jsonPath("$[1].undoneAt").isNotEmpty());
  }

  // --- Failed undo leaves no trace; valid undo records once ---

  @Test
  void failedUndoLeavesNoTraceAndValidUndoRecordsOnce() throws Exception {
    String flavourId =
        createFlavour(bobCookie, createBrand(bobCookie, "Rollback Brand"), "Original");
    String aId = createEdition(bobCookie, flavourId, "A");
    String bId = createEdition(bobCookie, flavourId, "B");
    String cId = createEdition(bobCookie, flavourId, "C");

    // Create chain A->B (M1), B->C (M2).
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + aId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + bId + "\"}"))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + bId + "/merge")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + cId + "\"}"))
        .andExpect(status().isOk());

    String m1Id = findMergeId(aId, bId);
    String m2Id = findMergeId(bId, cId);

    // Baseline before the first rejected undo attempt.
    long baseline = maxSeq();
    String aUpdatedAtBefore =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, aId);
    Map<String, Object> m1RowBefore =
        jdbcTemplate.queryForMap(
            "SELECT undone_by, undone_at FROM edition_merges WHERE id = ?", m1Id);
    Map<String, Object> m2RowBefore =
        jdbcTemplate.queryForMap(
            "SELECT undone_by, undone_at FROM edition_merges WHERE id = ?", m2Id);

    // Try undo not-undoable chain M1 while target merged -> verify no merge row changed, aliases
    // unchanged, updated_at unchanged, no new sync_changes after baseline.
    mockMvc
        .perform(post("/api/catalog/merges/" + m1Id + "/undo").cookie(aliceCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("MERGE_NOT_LATEST"));

    // No merge row changed: M1 and M2 still active (undone_by/undone_at null).
    Map<String, Object> m1Row =
        jdbcTemplate.queryForMap(
            "SELECT undone_by, undone_at FROM edition_merges WHERE id = ?", m1Id);
    assertThat(m1Row).containsEntry("undone_by", null);
    assertThat(m1Row).containsEntry("undone_at", null);
    assertThat(m1Row).isEqualTo(m1RowBefore);
    Map<String, Object> m2Row =
        jdbcTemplate.queryForMap(
            "SELECT undone_by, undone_at FROM edition_merges WHERE id = ?", m2Id);
    assertThat(m2Row).containsEntry("undone_by", null);
    assertThat(m2Row).containsEntry("undone_at", null);
    assertThat(m2Row).isEqualTo(m2RowBefore);

    // Aliases unchanged.
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT merged_into_id FROM editions WHERE id = ?", String.class, aId))
        .isEqualTo(bId);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT merged_into_id FROM editions WHERE id = ?", String.class, bId))
        .isEqualTo(cId);

    // Source updated_at unchanged even after the clock moved on.
    clock.advance(Duration.ofHours(1));

    mockMvc
        .perform(post("/api/catalog/merges/" + m1Id + "/undo").cookie(aliceCookie))
        .andExpect(status().isConflict());

    String aUpdatedAtAfter =
        jdbcTemplate.queryForObject(
            "SELECT updated_at FROM editions WHERE id = ?", String.class, aId);
    assertThat(aUpdatedAtAfter).isEqualTo(aUpdatedAtBefore);

    // No new sync_changes after baseline.
    assertThat(maxSeq()).isEqualTo(baseline);

    // Valid undo creates sync changes only once.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/catalog/merges/" + m2Id + "/undo").cookie(bobCookie))
        .andExpect(status().isOk());

    long afterValidUndo = maxSeq();
    assertThat(afterValidUndo).isGreaterThan(baseline);

    // Second attempt on already-undone M2 does not create more sync changes.
    mockMvc
        .perform(post("/api/catalog/merges/" + m2Id + "/undo").cookie(bobCookie))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("MERGE_ALREADY_UNDONE"));

    assertThat(maxSeq()).isEqualTo(afterValidUndo);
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

  /** Finds the active merge record id for source -> target. */
  private String findMergeId(String sourceId, String targetId) {
    return jdbcTemplate.queryForObject(
        "SELECT id FROM edition_merges WHERE source_edition_id = ? AND target_edition_id = ?"
            + " AND undone_at IS NULL",
        String.class,
        sourceId,
        targetId);
  }

  @SuppressWarnings("unchecked")
  private static List<Map<String, Object>> listOfMaps(Object value) {
    return (List<Map<String, Object>>) value;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-merge-undo-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
