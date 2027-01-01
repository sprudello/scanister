package ch.sprudello.scanister.sync;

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
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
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

/** Integration tests for the CREATE_EDITION_FIND sync mutation (E11-S2). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(MutationEditionFindIntegrationTest.EditionFindTestConfiguration.class)
class MutationEditionFindIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class EditionFindTestConfiguration {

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
  private Cookie aliceCookie;

  @BeforeEach
  void setUp() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    // Clear tables in FK-safe order. finds.photo_id references photos and photos.find_id
    // references finds (circular), so unlink first.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");

    clock.set(START);

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    aliceCookie = sessionCookie(aliceId);

    // The user inserts above record USER change rows; clear them so each test starts with an
    // empty change log.
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");

    try {
      cleanPhotosDir();
    } catch (IOException e) {
      throw new IllegalStateException("Cannot clean photos directory", e);
    }
  }

  @AfterAll
  static void cleanup() throws IOException {
    // Delete photo files before the directory to avoid DirectoryNotEmptyException.
    try (var stream = Files.list(PHOTOS_DIR)) {
      for (Path file : stream.toList()) {
        Files.deleteIfExists(file);
      }
    } catch (IOException e) {
      // Best effort cleanup; ignore if directory is already gone or empty.
    }
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
    Files.deleteIfExists(PHOTOS_DIR);
  }

  // --- 1. CREATE_EDITION_FIND succeeds and creates edition, photo, find atomically ---

  @Test
  void createEditionFindSucceeds() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\""
                + flavourId
                + "\",\"name\":\"Original 330ml\",\"source\":\"OPEN_FOOD_FACTS\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\",\"placeText\":\"Berlin\",\"placeCountry\":\"de\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    String findId = (String) JsonPath.read(first, "$.result.find.id");
    String photoId = (String) JsonPath.read(first, "$.result.find.photoId");

    assertThat(editionId).isNotBlank();
    assertThat(findId).isNotBlank();
    assertThat(photoId).isNotBlank();

    // Verify the find details in the response.
    assertThat((String) JsonPath.read(first, "$.result.find.editionId")).isEqualTo(editionId);
    assertThat((String) JsonPath.read(first, "$.result.find.userId")).isEqualTo(aliceId);
    assertThat((Boolean) JsonPath.read(first, "$.result.find.isDiscoverer")).isEqualTo(true);
    assertThat((Integer) JsonPath.read(first, "$.result.find.discoveryBonus")).isEqualTo(10);
    assertThat((String) JsonPath.read(first, "$.result.find.placeText")).isEqualTo("Berlin");
    assertThat((String) JsonPath.read(first, "$.result.find.placeCountry")).isEqualTo("DE");
    assertThat((String) JsonPath.read(first, "$.result.find.effectiveFoundAt")).isNotBlank();

    // The edition is readable through the existing endpoint and shows the new owner/discoverer.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.titlePhotoId").value(photoId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId));

    // The find appears in the collection.
    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].findId").value(findId))
        .andExpect(jsonPath("$[0].editionId").value(editionId));

    // Exactly one edition, one photo, one find, one client_mutations row.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            JsonPath.read(first, "$.clientMutationId"));
    assertThat(mutationRows).isEqualTo(1);

    // sync_changes: one successful CREATE_EDITION_FIND records two EDITION rows (catalog insert +
    // find recompute) and one FIND row, all for the same edition entity_id.
    Integer editionChanges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'EDITION'", Integer.class);
    assertThat(editionChanges).isEqualTo(2);
    Integer distinctEditionEntities =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(DISTINCT entity_id) FROM sync_changes WHERE entity_type = 'EDITION'",
            Integer.class);
    assertThat(distinctEditionEntities).isEqualTo(1);
    Integer findChanges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'FIND'", Integer.class);
    assertThat(findChanges).isEqualTo(1);

    // Photo files exist on disk (full + preview).
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 2. Replay returns the stored result without creating duplicates ---

  @Test
  void replayReturnsStoredResultWithoutDuplicates() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    String body =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    String findId = (String) JsonPath.read(first, "$.result.find.id");

    // Replay: same clientMutationId returns the stored result.
    String second = postMutation(aliceCookie, body, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.id")).isEqualTo(editionId);
    assertThat((String) JsonPath.read(second, "$.result.find.id")).isEqualTo(findId);

    // Counts remain 1 each; no extra rows or files from the replay.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);

    // sync_changes not increased by the replay: still two EDITION rows (catalog + find recompute)
    // and one FIND row from the original apply.
    Integer editionChanges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'EDITION'", Integer.class);
    assertThat(editionChanges).isEqualTo(2);
    Integer findChanges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'FIND'", Integer.class);
    assertThat(findChanges).isEqualTo(1);
  }

  // --- 3. Rollback: invalid placeText leaves no rows or files behind ---

  @Test
  void rollbackOnInvalidPlaceText() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    // Capture file count and sync_changes count before the failed mutation.
    int filesBefore = listPhotosDir().size();
    int syncChangesBefore = countRows("sync_changes");

    // CREATE_EDITION_FIND with valid JPEG but placeText > 100 chars -> 400 VALIDATION_ERROR.
    String longPlaceText = "x".repeat(201);
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\""
                            + flavourId
                            + "\",\"name\":\"Original 330ml\",\"placeText\":\""
                            + longPlaceText
                            + "\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No edition, photo, find, or client_mutations rows from the failed attempt.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(mutationRows).isZero();

    // Photo files cleaned up: count unchanged.
    assertThat(listPhotosDir()).hasSize(filesBefore);

    // sync_changes unchanged by the failed attempt.
    assertThat(countRows("sync_changes")).isEqualTo(syncChangesBefore);
  }

  // --- 4. Rollback: duplicate edition name returns 409 and cleans up ---

  @Test
  void rollbackOnDuplicateEditionName() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Create an edition first via HTTP so the mutation will hit a duplicate.
    String existingEditionId = createEditionViaHttp(aliceCookie, flavourId, "Original 330ml");

    String clientMutationId = UUID.randomUUID().toString();

    // Capture file count and sync_changes count before the failed mutation.
    int filesBefore = listPhotosDir().size();
    int syncChangesBefore = countRows("sync_changes");

    // CREATE_EDITION_FIND with the same name -> 409 DUPLICATE_EDITION.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"))
        .andExpect(jsonPath("$.error.existingEditionId").value(existingEditionId));

    // No new edition, photo, find, or client_mutations rows from the failed attempt.
    assertThat(countRows("editions")).isEqualTo(1); // Only the one created via HTTP.
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(mutationRows).isZero();

    // Photo files cleaned up: count unchanged.
    assertThat(listPhotosDir()).hasSize(filesBefore);

    // sync_changes unchanged by the failed attempt.
    assertThat(countRows("sync_changes")).isEqualTo(syncChangesBefore);
  }

  // --- 5. Missing photo returns 400 and creates nothing ---

  @Test
  void missingPhotoReturns400() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // CREATE_EDITION_FIND without a photo object -> 400 VALIDATION_ERROR.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
                        null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No rows or files created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 6. Invalid photo (bad base64 / non-JPEG) returns 400 and creates nothing ---

  @Test
  void invalidPhotoReturns400() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Bad base64 -> 400 VALIDATION_ERROR.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
                        "{\"fullBase64\":\"!!!not-base64!!!\",\"previewBase64\":\""
                            + Base64.getEncoder().encodeToString(jpegBytes(200, 150))
                            + "\"}")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Valid base64 but not an image (PNG is accepted now, so use plain text bytes) -> 400
    // PHOTO_INVALID_TYPE.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
                        photoJsonWithFullBytes(
                            "not an image".getBytes(StandardCharsets.UTF_8), jpegBytes(200, 150)))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_TYPE"))
        .andExpect(
            jsonPath("$.error.message")
                .value(
                    "This photo format is not supported. Please choose a JPG, PNG or WebP photo."));

    // No rows or files created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 7. Unknown flavourId returns 404 and cleans up prepared files ---

  @Test
  void unknownFlavourReturns404() throws Exception {
    String clientMutationId = UUID.randomUUID().toString();

    // Capture file count before the failed mutation.
    int filesBefore = listPhotosDir().size();

    // CREATE_EDITION_FIND with a non-existent flavourId -> 404 FLAVOUR_NOT_FOUND.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"nonexistent\",\"name\":\"Original 330ml\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    // No rows created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(mutationRows).isZero();

    // Photo files cleaned up: count unchanged.
    assertThat(listPhotosDir()).hasSize(filesBefore);
  }

  // --- 8. Soft-deleted flavour returns 404 and creates nothing ---

  @Test
  void softDeletedFlavourReturns404() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Soft-delete the flavour via SQL.
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);

    String clientMutationId = UUID.randomUUID().toString();

    // CREATE_EDITION_FIND under a soft-deleted flavour -> 404 FLAVOUR_NOT_FOUND.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    // No rows created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(mutationRows).isZero();

    // Photo files cleaned up.
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 9. Replay with photo omitted returns stored result without new files ---

  @Test
  void replayWithPhotoOmittedReturnsStoredResult() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    String body =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    String findId = (String) JsonPath.read(first, "$.result.find.id");

    // Replay: same clientMutationId/type but photo omitted -> replayed, same result ids.
    String replayNoPhoto =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            null);
    String second = postMutation(aliceCookie, replayNoPhoto, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.id")).isEqualTo(editionId);
    assertThat((String) JsonPath.read(second, "$.result.find.id")).isEqualTo(findId);

    // Counts remain 1 each; no extra rows or files from the replay.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 10. Replay with different photo does not create extra files/rows ---

  @Test
  void replayWithDifferentPhotoDoesNotCreateDuplicates() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    String body =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");

    // Replay: same clientMutationId/type but different photo -> replayed, same result ids.
    String replayDifferentPhoto =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            photoJson(800, 601, 201, 151));
    String second = postMutation(aliceCookie, replayDifferentPhoto, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.id")).isEqualTo(editionId);

    // Counts remain 1 each; no extra rows or files from the replay.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 11. Same clientMutationId with different type returns 400 ---

  @Test
  void sameClientMutationIdWithDifferentTypeReturns400() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    // Apply CREATE_EDITION_FIND first.
    String body =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            photoJson(800, 600, 200, 150));
    postMutation(aliceCookie, body, "applied");

    // Retry with same clientMutationId but type CREATE_FIND -> 400 VALIDATION_ERROR.
    String editionId =
        (String)
            JsonPath.read(
                mockMvc
                    .perform(get("/api/collections/me").cookie(aliceCookie))
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString(),
                "$[0].editionId");

    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_FIND",
                        "{\"editionId\":\"" + editionId + "\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No rows/files changed.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 12. Failure not cached: retry after removing conflict succeeds ---

  @Test
  void failureNotCachedRetryAfterRemovingConflictSucceeds() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Create an edition first so the mutation will hit a duplicate.
    String existingEditionId = createEditionViaHttp(aliceCookie, flavourId, "Original 330ml");

    String clientMutationId = UUID.randomUUID().toString();

    // First attempt: duplicate -> 409.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"));

    // Remove the conflicting edition via SQL so the retry can succeed.
    jdbcTemplate.update("DELETE FROM editions WHERE id = ?", existingEditionId);

    // Retry with same clientMutationId and corrected payload -> applied.
    String retry =
        postMutation(
            aliceCookie,
            mutationBody(
                clientMutationId,
                "CREATE_EDITION_FIND",
                "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
                photoJson(800, 600, 200, 150)),
            "applied");
    String newEditionId = (String) JsonPath.read(retry, "$.result.id");
    assertThat(newEditionId).isNotBlank();

    // Counts: one edition, one photo, one find.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 13. Concurrent duplicate: one applied, one replayed (in-transaction recheck) ---

  @Test
  void concurrentDuplicateOneAppliedOneReplayed() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();
    String body =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            photoJson(800, 600, 200, 150));

    ExecutorService executor = Executors.newFixedThreadPool(2);
    CountDownLatch startGate = new CountDownLatch(1);

    try {
      // Two threads race to POST the same (user, clientMutationId). Both must succeed with 200:
      // one applies and records the result, the other replays it. The in-transaction recheck
      // catches the case where the second thread waits for the sole SQLite connection while the
      // first commits; without the recheck it would dispatch again and hit DUPLICATE_EDITION (409).
      Future<String> first =
          executor.submit(() -> {
            startGate.await();
            return mockMvc
                .perform(
                    post("/api/sync/mutations")
                        .cookie(aliceCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();
          });
      Future<String> second =
          executor.submit(() -> {
            startGate.await();
            return mockMvc
                .perform(
                    post("/api/sync/mutations")
                        .cookie(aliceCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();
          });

      // Release both threads as close to simultaneously as possible.
      startGate.countDown();

      String firstResponse = first.get(10, TimeUnit.SECONDS);
      String secondResponse = second.get(10, TimeUnit.SECONDS);

      String firstStatus = (String) JsonPath.read(firstResponse, "$.status");
      String secondStatus = (String) JsonPath.read(secondResponse, "$.status");

      // Exactly one applied and one replayed; order is non-deterministic.
      assertThat(List.of(firstStatus, secondStatus))
          .containsExactlyInAnyOrder("applied", "replayed");

      // Both responses carry the same edition id (the applied result is replayed).
      String firstEditionId = (String) JsonPath.read(firstResponse, "$.result.id");
      String secondEditionId = (String) JsonPath.read(secondResponse, "$.result.id");
      assertThat(firstEditionId).isEqualTo(secondEditionId);

      // Exactly one edition, photo, find, and client_mutations row.
      assertThat(countRows("editions")).isEqualTo(1);
      assertThat(countRows("photos")).isEqualTo(1);
      assertThat(countRows("finds")).isEqualTo(1);
      Integer mutationRows =
          jdbcTemplate.queryForObject(
              "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
              Integer.class,
              aliceId,
              clientMutationId);
      assertThat(mutationRows).isEqualTo(1);

      // Photo files on disk: exactly 2 (full + preview).
      assertThat(listPhotosDir()).hasSize(2);

    } finally {
      executor.shutdownNow();
    }
  }

  // --- 14. Successful creation returns edition with points, titlePhotoId, ownerCount, discoverer
  // ---

  @Test
  void successfulCreationReturnsEditionWithPointsAndDiscoverer() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    String photoId = (String) JsonPath.read(first, "$.result.find.photoId");

    // The edition endpoint shows points object, titlePhotoId, ownerCount=1, discoverer.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.points").exists())
        .andExpect(jsonPath("$.titlePhotoId").value(photoId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId));

    // Photo files exist on disk (full + preview).
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 15. Cross-user idempotency isolation: same clientMutationId, different users apply
  // independently
  // ---

  @Test
  void crossUserIdempotencyIsolation() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Create a second user (Bob) and session.
    String bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    Cookie bobCookie = sessionCookie(bobId);

    String clientMutationId = UUID.randomUUID().toString();

    // Alice applies CREATE_EDITION_FIND with name "Alice Edition".
    String aliceBody =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Alice Edition\"}",
            photoJson(800, 600, 200, 150));
    String aliceResponse = postMutation(aliceCookie, aliceBody, "applied");
    String aliceEditionId = (String) JsonPath.read(aliceResponse, "$.result.id");

    // Bob applies CREATE_EDITION_FIND with the same clientMutationId but name "Bob Edition".
    // Idempotency is per-user, so this must apply independently and create a second edition.
    String bobBody =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Bob Edition\"}",
            photoJson(800, 600, 200, 150));
    String bobResponse = postMutation(bobCookie, bobBody, "applied");
    String bobEditionId = (String) JsonPath.read(bobResponse, "$.result.id");

    // Both users get their own edition with distinct ids.
    assertThat(aliceEditionId).isNotBlank();
    assertThat(bobEditionId).isNotBlank();
    assertThat(aliceEditionId).isNotEqualTo(bobEditionId);

    // Two editions, two photos, two finds created.
    assertThat(countRows("editions")).isEqualTo(2);
    assertThat(countRows("photos")).isEqualTo(2);
    assertThat(countRows("finds")).isEqualTo(2);

    // Each user has their own client_mutations row for the same clientMutationId.
    Integer aliceMutations =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    Integer bobMutations =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            bobId,
            clientMutationId);
    assertThat(aliceMutations).isEqualTo(1);
    assertThat(bobMutations).isEqualTo(1);

    // Four photo files on disk (two per user: full + preview).
    assertThat(listPhotosDir()).hasSize(4);
  }

  // --- 16. Unauthenticated POST returns 401 and creates nothing ---

  @Test
  void unauthenticatedPostReturns401() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Capture counts before the unauthenticated attempt.
    int editionsBefore = countRows("editions");
    int photosBefore = countRows("photos");
    int findsBefore = countRows("finds");
    int mutationsBefore = countRows("client_mutations");
    int filesBefore = listPhotosDir().size();

    // POST without a session cookie -> 401.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Unauth Edition\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isUnauthorized());

    // No rows or files created.
    assertThat(countRows("editions")).isEqualTo(editionsBefore);
    assertThat(countRows("photos")).isEqualTo(photosBefore);
    assertThat(countRows("finds")).isEqualTo(findsBefore);
    assertThat(countRows("client_mutations")).isEqualTo(mutationsBefore);
    assertThat(listPhotosDir()).hasSize(filesBefore);
  }

  // --- 17. Soft-deleted brand returns 404 and creates nothing ---

  @Test
  void softDeletedBrandReturns404() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Get the brand id for this flavour via SQL.
    String brandId =
        jdbcTemplate.queryForObject(
            "SELECT brand_id FROM flavours WHERE id = ?", String.class, flavourId);

    // Soft-delete the brand via SQL.
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);

    String clientMutationId = UUID.randomUUID().toString();

    // CREATE_EDITION_FIND under a soft-deleted brand -> 404 FLAVOUR_NOT_FOUND (brand guard in
    // createEdition).
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Deleted Brand Edition\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    // No rows created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(mutationRows).isZero();

    // Photo files cleaned up.
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 18. Photo with EXIF/GPS metadata is accepted and stored sanitised ---

  @Test
  void exifGpsPhotoAcceptedAndStoredSanitised() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Real iPhone fixture with GPS/EXIF metadata: accepted, edition+find+photo created.
    String response =
        postMutation(
            aliceCookie,
            mutationBody(
                UUID.randomUUID().toString(),
                "CREATE_EDITION_FIND",
                "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Gps Edition\"}",
                photoJsonWithFullBytes(fixture("iphone-gps.jpg"), jpegBytes(200, 150))),
            "applied");
    String photoId = (String) JsonPath.read(response, "$.result.find.photoId");
    assertThat(photoId).isNotBlank();
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);

    String fileKey =
        jdbcTemplate.queryForObject(
            "SELECT file_key FROM photos WHERE id = ?", String.class, photoId);
    String previewKey =
        jdbcTemplate.queryForObject(
            "SELECT preview_key FROM photos WHERE id = ?", String.class, photoId);
    byte[] storedFull = Files.readAllBytes(PHOTOS_DIR.resolve(fileKey));
    byte[] storedPreview = Files.readAllBytes(PHOTOS_DIR.resolve(previewKey));
    assertSanitised(storedFull);
    assertSanitised(storedPreview);
    assertThat(storedFull.length).isBetween(1, 307200);
    assertThat(storedPreview.length).isBetween(1, 30720);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT bytes FROM photos WHERE id = ?", Integer.class, photoId))
        .isEqualTo(storedFull.length);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT preview_bytes FROM photos WHERE id = ?", Integer.class, photoId))
        .isEqualTo(storedPreview.length);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT width FROM photos WHERE id = ?", Integer.class, photoId))
        .isEqualTo(800);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT height FROM photos WHERE id = ?", Integer.class, photoId))
        .isEqualTo(600);
  }

  @Test
  void brokenPhotoReturns400AndCreatesNothing() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // JPEG magic but no decodable image -> 400 PHOTO_INVALID_IMAGE, nothing created.
    byte[] broken = new byte[64];
    broken[0] = (byte) 0xFF;
    broken[1] = (byte) 0xD8;
    broken[2] = (byte) 0xFF;
    for (int i = 3; i < broken.length; i++) {
      broken[i] = (byte) (i % 251);
    }

    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Broken Edition\"}",
                        photoJsonWithFullBytes(broken, jpegBytes(200, 150)))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_IMAGE"))
        .andExpect(
            jsonPath("$.error.message")
                .value(
                    "This photo could not be read. Please choose another photo or take a new one."));

    // No rows or files created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 19. Invalid photo dimension (oversized) returns 400 and creates nothing ---

  @Test
  void invalidPhotoDimensionReturns400() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Create a JPEG with dimensions exceeding the max (2048px). Use 2049x1 so bytes are small
    // and the validator returns PHOTO_DIMENSION_INVALID before any base64 size cap is hit.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Oversized Edition\"}",
                        photoJsonWithFullBytes(jpegBytes(2049, 1), jpegBytes(200, 150)))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_DIMENSION_INVALID"));

    // No rows or files created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 20. Invalid placeCountry returns 400 and creates nothing ---

  @Test
  void invalidPlaceCountryReturns400() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    int syncChangesBefore = countRows("sync_changes");

    // CREATE_EDITION_FIND with placeCountry > 2 chars -> 400 VALIDATION_ERROR.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\""
                            + flavourId
                            + "\",\"name\":\"Invalid Country\",\"placeCountry\":\"XYZ\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No rows or files created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(listPhotosDir()).isEmpty();

    // sync_changes unchanged.
    assertThat(countRows("sync_changes")).isEqualTo(syncChangesBefore);
  }

  // --- 21. Invalid clientFoundAt returns 400 and creates nothing ---

  @Test
  void invalidClientFoundAtReturns400() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    int syncChangesBefore = countRows("sync_changes");

    // CREATE_EDITION_FIND with clientFoundAt not ISO-8601 -> 400 VALIDATION_ERROR.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\""
                            + flavourId
                            + "\",\"name\":\"Invalid Date\",\"clientFoundAt\":\"not-a-date\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No rows or files created.
    assertThat(countRows("editions")).isZero();
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(listPhotosDir()).isEmpty();

    // sync_changes unchanged.
    assertThat(countRows("sync_changes")).isEqualTo(syncChangesBefore);
  }

  // --- 22. Stronger success assertions: exact points values, second user not discoverer ---

  @Test
  void strongerSuccessAssertionsPointsAndDiscoverer() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Alice creates the edition and find with an explicit earlier clientFoundAt (60s before START)
    // so her effectiveFoundAt is deterministically earlier than Bob's (Bob has no clientFoundAt ->
    // received_at = fixed clock). This makes Alice the discoverer.
    Instant aliceClientTime = clock.instant().minusSeconds(60);
    String aliceBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\""
                + flavourId
                + "\",\"name\":\"Original 330ml\",\"clientFoundAt\":\""
                + Timestamps.format(aliceClientTime)
                + "\"}",
            photoJson(800, 600, 200, 150));
    String aliceResponse = postMutation(aliceCookie, aliceBody, "applied");
    String editionId = (String) JsonPath.read(aliceResponse, "$.result.id");

    // Check Alice's points: discoverer bonus 10, rarity bonus for new edition, active bonus.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.discovererBonus").value(10))
        .andExpect(jsonPath("$.points.ownerCount").value(1));

    // Create a second user (Bob) and have him create a find on the same edition.
    String bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    Cookie bobCookie = sessionCookie(bobId);

    String bobBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FIND",
            "{\"editionId\":\"" + editionId + "\"}",
            photoJson(800, 600, 200, 150));
    postMutation(bobCookie, bobBody, "applied");

    // Alice remains discoverer with bonus 10; Bob is not discoverer and has bonus 0.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.ownerCount").value(2));

    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, aliceId);
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, bobId);
    assertThat(aliceBonus).isEqualTo(10);
    assertThat(bobBonus).isZero();

    // Alice's effectiveFoundAt equals her supplied clientFoundAt (60s back is within the clamp
    // window, so it is not clamped). The column is TEXT; parse it and compare to the response.
    String aliceFindId = (String) JsonPath.read(aliceResponse, "$.result.find.id");
    String aliceEffectiveFoundAtResponse =
        (String) JsonPath.read(aliceResponse, "$.result.find.effectiveFoundAt");
    String aliceEffectiveDb =
        jdbcTemplate.queryForObject(
            "SELECT effective_found_at FROM finds WHERE id = ?", String.class, aliceFindId);
    assertThat(aliceEffectiveDb).isNotNull();
    Instant.parse(aliceEffectiveDb); // Must be parseable as ISO-8601.
    assertThat(aliceEffectiveDb).isEqualTo(aliceEffectiveFoundAtResponse);
    assertThat(aliceEffectiveDb).isEqualTo(Timestamps.format(aliceClientTime));
  }

  // --- 23. Soft-deleted flavour blocks CREATE_FIND on existing edition ---

  @Test
  void softDeletedFlavourBlocksCreateFind() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String editionId = createEditionViaHttp(aliceCookie, flavourId, "Original 330ml");

    // Soft-delete the flavour via SQL.
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);

    int filesBefore = listPhotosDir().size();
    int syncChangesBefore = countRows("sync_changes");

    // CREATE_FIND on the existing edition with a soft-deleted flavour -> 404 EDITION_NOT_FOUND.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_FIND",
                        "{\"editionId\":\"" + editionId + "\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // No finds created (the setup edition has no find yet).
    assertThat(countRows("finds")).isZero();
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ?", Integer.class, aliceId);
    assertThat(mutationRows).isZero();

    // No photo rows or files created (FindService rejects before saving the photo).
    assertThat(countRows("photos")).isZero();
    assertThat(listPhotosDir()).hasSize(filesBefore);

    // sync_changes unchanged by the failed attempt.
    assertThat(countRows("sync_changes")).isEqualTo(syncChangesBefore);
  }

  // --- 24. Soft-deleted brand blocks CREATE_FIND on existing edition ---

  @Test
  void softDeletedBrandBlocksCreateFind() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String editionId = createEditionViaHttp(aliceCookie, flavourId, "Original 330ml");

    // Get the brand id for this flavour via SQL.
    String brandId =
        jdbcTemplate.queryForObject(
            "SELECT brand_id FROM flavours WHERE id = ?", String.class, flavourId);

    // Soft-delete the brand via SQL (flavour and edition remain active).
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);

    int filesBefore = listPhotosDir().size();
    int syncChangesBefore = countRows("sync_changes");

    // CREATE_FIND on the existing edition with a soft-deleted brand -> 404 EDITION_NOT_FOUND.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(),
                        "CREATE_FIND",
                        "{\"editionId\":\"" + editionId + "\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // No finds created (the setup edition has no find yet).
    assertThat(countRows("finds")).isZero();
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ?", Integer.class, aliceId);
    assertThat(mutationRows).isZero();

    // No photo rows or files created (FindService rejects before saving the photo).
    assertThat(countRows("photos")).isZero();
    assertThat(listPhotosDir()).hasSize(filesBefore);

    // sync_changes unchanged by the failed attempt.
    assertThat(countRows("sync_changes")).isEqualTo(syncChangesBefore);
  }

  // --- E11-S3: Standard edition type in CREATE_EDITION_FIND ---

  @Test
  void createEditionFindWithStandardTypeCreatesAtomicEditionPhotoAndFind() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    String findId = (String) JsonPath.read(first, "$.result.find.id");
    String photoId = (String) JsonPath.read(first, "$.result.find.photoId");

    assertThat(editionId).isNotBlank();
    assertThat(findId).isNotBlank();
    assertThat(photoId).isNotBlank();
    assertThat((String) JsonPath.read(first, "$.result.editionType")).isEqualTo("STANDARD");
    assertThat((String) JsonPath.read(first, "$.result.name")).isEqualTo("Standard");

    // Exactly one edition, photo and find created atomically.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);

    String dbEditionType =
        jdbcTemplate.queryForObject(
            "SELECT edition_type FROM editions WHERE id = ?", String.class, editionId);
    assertThat(dbEditionType).isEqualTo("STANDARD");
  }

  @Test
  void createEditionFindSecondStandardReturns409WithRollbackAndCleanup() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // First Standard edition+find via mutation.
    String firstBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}",
            photoJson(800, 600, 200, 150));
    String first = postMutation(aliceCookie, firstBody, "applied");
    String existingEditionId = (String) JsonPath.read(first, "$.result.id");

    int filesBefore = listPhotosDir().size();
    int syncChangesBefore = countRows("sync_changes");

    // Second Standard edition under the same flavour -> 409 STANDARD_EDITION_EXISTS.
    String secondClientMutationId = UUID.randomUUID().toString();
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        secondClientMutationId,
                        "CREATE_EDITION_FIND",
                        "{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("STANDARD_EDITION_EXISTS"))
        .andExpect(jsonPath("$.error.existingEditionId").value(existingEditionId));

    // Rollback: only the first edition, photo and find remain.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);

    // No idempotency row for the failed attempt.
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            secondClientMutationId);
    assertThat(mutationRows).isZero();

    // Photo files cleaned up: count unchanged.
    assertThat(listPhotosDir()).hasSize(filesBefore);

    // sync_changes unchanged by the failed attempt.
    assertThat(countRows("sync_changes")).isEqualTo(syncChangesBefore);
  }

  @Test
  void createEditionFindSpecialWithExplicitNameWorks() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\""
                + flavourId
                + "\",\"editionType\":\"SPECIAL\",\"name\":\"Cherry Edition\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    assertThat(editionId).isNotBlank();
    assertThat((String) JsonPath.read(first, "$.result.editionType")).isEqualTo("SPECIAL");
    assertThat((String) JsonPath.read(first, "$.result.name")).isEqualTo("Cherry Edition");

    String dbEditionType =
        jdbcTemplate.queryForObject(
            "SELECT edition_type FROM editions WHERE id = ?", String.class, editionId);
    assertThat(dbEditionType).isEqualTo("SPECIAL");
  }

  @Test
  void createEditionFindLegacyNameStandardWithoutTypeIsStandard() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Legacy payload: name "Standard" without editionType -> treated as STANDARD.
    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Standard\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    assertThat(editionId).isNotBlank();
    assertThat((String) JsonPath.read(first, "$.result.editionType")).isEqualTo("STANDARD");
    assertThat((String) JsonPath.read(first, "$.result.name")).isEqualTo("Standard");

    String dbEditionType =
        jdbcTemplate.queryForObject(
            "SELECT edition_type FROM editions WHERE id = ?", String.class, editionId);
    assertThat(dbEditionType).isEqualTo("STANDARD");
  }

  @Test
  void createEditionFindReplayReturnsStoredEditionType() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    String body =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");

    // Replay: same clientMutationId returns the stored result including editionType.
    String second = postMutation(aliceCookie, body, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.id")).isEqualTo(editionId);
    assertThat((String) JsonPath.read(second, "$.result.editionType")).isEqualTo("STANDARD");
    assertThat((String) JsonPath.read(second, "$.result.name")).isEqualTo("Standard");

    // Counts remain 1 each; no extra rows or files from the replay.
    assertThat(countRows("editions")).isEqualTo(1);
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- Helpers ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  private String postMutation(Cookie cookie, String body, String expectedStatus) throws Exception {
    return mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value(expectedStatus))
        .andReturn()
        .getResponse()
        .getContentAsString();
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

  private String photoJsonWithFullBytes(byte[] full, byte[] preview) {
    return "{\"fullBase64\":\""
        + Base64.getEncoder().encodeToString(full)
        + "\",\"previewBase64\":\""
        + Base64.getEncoder().encodeToString(preview)
        + "\"}";
  }

  /** Creates a flavour through the existing HTTP endpoint and returns its id. */
  private String createFlavourViaHttp(Cookie cookie) throws Exception {
    String brandBody =
        mockMvc
            .perform(
                post("/api/catalog/brands")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"Test Brand\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String brandId = (String) JsonPath.read(brandBody, "$.id");

    String flavourBody =
        mockMvc
            .perform(
                post("/api/catalog/flavours")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"brandId\":\"" + brandId + "\",\"name\":\"Test Flavour\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return (String) JsonPath.read(flavourBody, "$.id");
  }

  /** Creates an edition through the existing HTTP endpoint and returns its id. */
  private String createEditionViaHttp(Cookie cookie, String flavourId, String name)
      throws Exception {
    String editionBody =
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
    return (String) JsonPath.read(editionBody, "$.id");
  }

  private static byte[] fixture(String name) throws IOException {
    try (InputStream in =
        MutationEditionFindIntegrationTest.class.getResourceAsStream("/photos/" + name)) {
      assertThat(in).as("fixture /photos/%s", name).isNotNull();
      return in.readAllBytes();
    }
  }

  /**
   * Asserts a stored file is a metadata-free JPEG: SOI/EOI, only APP0 plus image segments before
   * SOS, and no metadata markers in the header before SOS. The ASCII search is restricted to the
   * header because compressed scan data after SOS can contain any short byte sequence by chance.
   */
  private static void assertSanitised(byte[] bytes) {
    assertThat(bytes.length).isGreaterThan(10);
    assertThat(bytes[0] & 0xFF).isEqualTo(0xFF);
    assertThat(bytes[1] & 0xFF).isEqualTo(0xD8);
    assertThat(bytes[bytes.length - 2] & 0xFF).isEqualTo(0xFF);
    assertThat(bytes[bytes.length - 1] & 0xFF).isEqualTo(0xD9);
    int headerEnd = bytes.length;
    int i = 2;
    while (i + 1 < bytes.length) {
      assertThat(bytes[i] & 0xFF).as("marker prefix at %d", i).isEqualTo(0xFF);
      int markerPos = i + 1;
      while (markerPos < bytes.length && (bytes[markerPos] & 0xFF) == 0xFF) {
        markerPos++;
      }
      assertThat(markerPos).isLessThan(bytes.length);
      int marker = bytes[markerPos] & 0xFF;
      if (marker == 0xD9 || marker == 0xDA) {
        headerEnd = i; // EOI or SOS: entropy data follows.
        break;
      }
      if (marker == 0x00 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xD8)) {
        i = markerPos + 1;
        continue;
      }
      assertThat(marker == 0xE0 || marker == 0xDB || marker == 0xC4 || isSofMarkerValue(marker))
          .as("only APP0 (E0) plus image segments allowed, found FF %02X", marker)
          .isTrue();
      int afterMarker = markerPos + 1;
      assertThat(afterMarker + 1).isLessThan(bytes.length);
      int segmentLength = ((bytes[afterMarker] & 0xFF) << 8) | (bytes[afterMarker + 1] & 0xFF);
      assertThat(segmentLength).isGreaterThanOrEqualTo(2);
      i = afterMarker + segmentLength;
    }
    assertThat(containsBytes(bytes, headerEnd, "Exif\u0000\u0000".getBytes(StandardCharsets.UTF_8)))
        .isFalse();
    assertThat(
            containsBytes(bytes, headerEnd, "http://ns.adobe.com".getBytes(StandardCharsets.UTF_8)))
        .isFalse();
    assertThat(containsBytes(bytes, headerEnd, "ICC_PROFILE".getBytes(StandardCharsets.UTF_8)))
        .isFalse();
    assertThat(containsBytes(bytes, headerEnd, "GPS".getBytes(StandardCharsets.UTF_8))).isFalse();
  }

  private static boolean isSofMarkerValue(int marker) {
    return (marker >= 0xC0 && marker <= 0xC3)
        || (marker >= 0xC5 && marker <= 0xC7)
        || (marker >= 0xC9 && marker <= 0xCB)
        || (marker >= 0xCD && marker <= 0xCF);
  }

  private static boolean containsBytes(byte[] haystack, int limit, byte[] needle) {
    outer:
    for (int i = 0; i + needle.length <= limit; i++) {
      for (int j = 0; j < needle.length; j++) {
        if (haystack[i + j] != needle[j]) {
          continue outer;
        }
      }
      return true;
    }
    return false;
  }

  private int countRows(String table) {
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class);
    return count != null ? count : 0;
  }

  private List<Path> listPhotosDir() throws IOException {
    try (var stream = Files.list(PHOTOS_DIR)) {
      return stream.toList();
    }
  }

  private void cleanPhotosDir() throws IOException {
    for (Path file : listPhotosDir()) {
      Files.deleteIfExists(file);
    }
  }

  /** Writes a JPEG of the given dimensions using ImageIO (no EXIF segments). */
  private static byte[] jpegBytes(int width, int height) throws IOException {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    // Random pixels so larger images exceed small size thresholds when needed.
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

  private static byte[] pngBytes() throws IOException {
    ByteArrayOutputStream baos = new ByteArrayOutputStream();
    ImageIO.write(new BufferedImage(800, 600, BufferedImage.TYPE_INT_RGB), "png", baos);
    return baos.toByteArray();
  }

  /** Inserts a JPEG segment (marker + length + payload) right after the SOI marker. */
  private static byte[] insertSegment(byte[] jpeg, int marker, byte[] payload) {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    // SOI (FFD8) then the injected segment, then the rest of the original file.
    out.write(jpeg, 0, 2);
    out.write(0xFF);
    out.write(marker);
    int length = payload.length + 2;
    out.write((length >> 8) & 0xFF);
    out.write(length & 0xFF);
    out.write(payload, 0, payload.length);
    out.write(jpeg, 2, jpeg.length - 2);
    return out.toByteArray();
  }

  /** Minimal EXIF-like APP1 payload (Exif header + padding). */
  private static byte[] exifPayload() {
    byte[] payload = new byte[32];
    payload[0] = 'E';
    payload[1] = 'x';
    payload[2] = 'i';
    payload[3] = 'f';
    payload[4] = 0;
    payload[5] = 0;
    return payload;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-edition-find-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-edition-find-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
