package ch.sprudello.scanister.sync;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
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
import java.util.Base64;
import java.util.List;
import java.util.Map;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for the idempotent client mutation sync API (E2-S3). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(MutationIntegrationTest.MutationTestConfiguration.class)
class MutationIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class MutationTestConfiguration {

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
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);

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

  // --- 1. Authentication ---

  @Test
  void unauthenticatedReturns401() throws Exception {
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"clientMutationId\":\"m-1\",\"type\":\"CREATE_BRAND\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  // --- 2. Idempotent apply and replay ---

  @Test
  void createBrandAppliedThenReplayedWithoutDuplicateEffect() throws Exception {
    String clientMutationId = UUID.randomUUID().toString();
    String body = mutationBody(clientMutationId, "CREATE_BRAND", "{\"name\":\"Red Bull\"}", null);

    String first = postMutation(aliceCookie, body, "applied");
    String brandId = (String) JsonPath.read(first, "$.result.id");
    assertThat(brandId).isNotBlank();

    String second = postMutation(aliceCookie, body, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.id")).isEqualTo(brandId);

    // Exactly one brand and exactly one BRAND change row: the replay recorded nothing.
    List<Map<String, Object>> brands = listBrands(aliceCookie);
    assertThat(brands).hasSize(1);
    assertThat(brands.get(0)).containsEntry("id", brandId).containsEntry("name", "Red Bull");

    Integer brandChanges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'BRAND'", Integer.class);
    assertThat(brandChanges).isEqualTo(1);

    // The idempotency row stores the result.
    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(rows).isEqualTo(1);
  }

  // --- 3. Full catalog chain through mutations ---

  @Test
  void createFlavourEditionEanChain() throws Exception {
    String brandBody =
        mutationBody(UUID.randomUUID().toString(), "CREATE_BRAND", "{\"name\":\"Red Bull\"}", null);
    String brandId =
        (String) JsonPath.read(postMutation(aliceCookie, brandBody, "applied"), "$.result.id");

    String flavourBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FLAVOUR",
            "{\"brandId\":\""
                + brandId
                + "\",\"name\":\"Original\",\"source\":\"OPEN_FOOD_FACTS\"}",
            null);
    String flavourId =
        (String) JsonPath.read(postMutation(aliceCookie, flavourBody, "applied"), "$.result.id");

    String editionBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Original 330ml\"}",
            null);
    String editionId =
        (String) JsonPath.read(postMutation(aliceCookie, editionBody, "applied"), "$.result.id");

    String eanBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "ATTACH_EAN",
            "{\"code\":\"9000123456789\",\"editionId\":\"" + editionId + "\"}",
            null);
    String eanCode =
        (String) JsonPath.read(postMutation(aliceCookie, eanBody, "applied"), "$.result.code");
    assertThat(eanCode).isEqualTo("9000123456789");

    // The created entities are readable through the existing endpoints.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.flavourId").value(flavourId));

    mockMvc
        .perform(get("/api/eans/9000123456789").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("9000123456789"))
        .andExpect(jsonPath("$.editionId").value(editionId));

    // Source passed through for the flavour.
    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.source").value("OPEN_FOOD_FACTS"));
  }

  // --- 4. CREATE_FIND with photo, plus replay ---

  @Test
  void createFindWithPhotoStoresPhotoAndFindAndReplay() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FIND",
            "{\"editionId\":\""
                + editionId
                + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\",\"placeText\":\"Berlin\",\"placeCountry\":\"de\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String findId = (String) JsonPath.read(first, "$.result.id");
    String photoId = (String) JsonPath.read(first, "$.result.photoId");
    assertThat(findId).isNotBlank();
    assertThat(photoId).isNotBlank();
    assertThat((String) JsonPath.read(first, "$.result.editionId")).isEqualTo(editionId);
    assertThat((String) JsonPath.read(first, "$.result.userId")).isEqualTo(aliceId);
    assertThat((Boolean) JsonPath.read(first, "$.result.isDiscoverer")).isEqualTo(true);
    assertThat((Integer) JsonPath.read(first, "$.result.discoveryBonus")).isEqualTo(10);
    assertThat((String) JsonPath.read(first, "$.result.placeText")).isEqualTo("Berlin");
    assertThat((String) JsonPath.read(first, "$.result.placeCountry")).isEqualTo("DE");

    // The photo is served as JPEG to authenticated users.
    mockMvc
        .perform(get("/api/photos/" + photoId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(content().contentTypeCompatibleWith(MediaType.IMAGE_JPEG));

    // Edition shows the new owner and discoverer/title state.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(photoId));

    // Replay: same find id, no new rows or files.
    String second = postMutation(aliceCookie, body, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.id")).isEqualTo(findId);

    Integer photoRows = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM photos", Integer.class);
    assertThat(photoRows).isEqualTo(1);
    Integer findRows = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM finds", Integer.class);
    assertThat(findRows).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 5. Invalid photo fails cleanly and the id stays retryable ---

  @Test
  void createFindInvalidPhotoFailsCleanlyAndCanRetry() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    // Corrupt base64.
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
                        "{\"fullBase64\":\"!!!not-base64!!!\",\"previewBase64\":\""
                            + Base64.getEncoder().encodeToString(jpegBytes(200, 150))
                            + "\"}")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Valid base64 but not a JPEG.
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
                        photoJsonWithFullBytes(pngBytes(), jpegBytes(200, 150)))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_TYPE"));

    // No side effects: no rows, no files, no cached failure.
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();

    // Retry with the same clientMutationId and a valid JPEG succeeds (failure was not cached).
    String retry =
        postMutation(
            aliceCookie,
            mutationBody(
                clientMutationId,
                "CREATE_FIND",
                "{\"editionId\":\"" + editionId + "\"}",
                photoJson(800, 600, 200, 150)),
            "applied");
    assertThat((String) JsonPath.read(retry, "$.result.editionId")).isEqualTo(editionId);

    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 6. Duplicate find rolls back the photo upload and the mutation row ---

  @Test
  void createFindDuplicateRollsBackPhotoAndMutation() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    // First find via the existing endpoints: upload a photo, then create the find.
    String photoId = uploadPhotoViaHttp(aliceCookie, editionId);
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photoId + "\"}"))
        .andExpect(status().isOk());

    // Capture the sync_changes count before the failed mutation so the rollback
    // assertion stays deterministic regardless of how many changes earlier steps recorded.
    Integer syncChangesBeforeFailedMutation =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM sync_changes", Integer.class);

    // Now the mutation tries to create a second find with a fresh valid photo.
    String clientMutationId = UUID.randomUUID().toString();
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
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("FIND_ALREADY_EXISTS"));

    // Only the original photo/find remain; no files or mutation row from the failed attempt.
    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(mutationRows).isZero();

    // The failed mutation rolled back its sync_changes: the count is unchanged.
    Integer syncChangeCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM sync_changes", Integer.class);
    assertThat(syncChangeCount).isEqualTo(syncChangesBeforeFailedMutation);
  }

  // --- 7. Validation errors have no side effects ---

  @Test
  void validationErrors() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    // Missing clientMutationId.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"type\":\"CREATE_BRAND\",\"payload\":{\"name\":\"X\"}}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Unsupported type (wish list storage is E5-S3).
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        UUID.randomUUID().toString(), "WISHLIST_ADD", "{\"code\":\"123\"}", null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Non-object payload.
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mutationBody(UUID.randomUUID().toString(), "CREATE_BRAND", "[1,2]", null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // CREATE_FIND without a photo object.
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
                        null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // CREATE_FIND with a photo that is not an object.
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
                        "\"not-a-map\"")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // CREATE_FIND with a photo missing fullBase64.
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
                        "{\"previewBase64\":\""
                            + Base64.getEncoder().encodeToString(jpegBytes(200, 150))
                            + "\"}")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // CREATE_FIND with a photo missing previewBase64.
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
                        "{\"fullBase64\":\""
                            + Base64.getEncoder().encodeToString(jpegBytes(800, 600))
                            + "\"}")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No side effects anywhere. The edition created by the helper is expected; nothing else is.
    assertThat(countRows("brands")).isEqualTo(1);
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 8. Idempotency is scoped per user ---

  @Test
  void sameClientMutationIdIsScopedPerUser() throws Exception {
    String clientMutationId = UUID.randomUUID().toString();
    String aliceBody =
        mutationBody(clientMutationId, "CREATE_BRAND", "{\"name\":\"Alice Brand\"}", null);
    String bobBody =
        mutationBody(clientMutationId, "CREATE_BRAND", "{\"name\":\"Bob Brand\"}", null);

    String aliceBrandId =
        (String) JsonPath.read(postMutation(aliceCookie, aliceBody, "applied"), "$.result.id");
    String bobBrandId =
        (String) JsonPath.read(postMutation(bobCookie, bobBody, "applied"), "$.result.id");

    assertThat(aliceBrandId).isNotEqualTo(bobBrandId);
    List<Map<String, Object>> brands = listBrands(aliceCookie);
    assertThat(brands).hasSize(2);
  }

  // --- 9. Oversized request body rejected before parsing ---

  @Test
  void oversizedBodyRejected() throws Exception {
    // Build a body larger than the 750_000 character cap (e.g. 760_000 chars).
    String largePayload = "x".repeat(760_000);
    String body =
        "{\"clientMutationId\":\"m-oversized\",\"type\":\"CREATE_BRAND\",\"payload\":{\"name\":\""
            + largePayload
            + "\"}}";

    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));

    // No rows or files created.
    assertThat(countRows("client_mutations")).isZero();
    assertThat(countRows("brands")).isZero();
    assertThat(listPhotosDir()).isEmpty();
  }

  // --- 10. Replay before validation and type mismatch detection ---

  @Test
  void replayBeforeValidationAndTypeMismatch() throws Exception {
    String clientMutationId = UUID.randomUUID().toString();

    // Apply CREATE_BRAND with id X.
    String brandBody =
        mutationBody(clientMutationId, "CREATE_BRAND", "{\"name\":\"Red Bull\"}", null);
    String first = postMutation(aliceCookie, brandBody, "applied");
    String brandId = (String) JsonPath.read(first, "$.result.id");

    // Replay same id X with type CREATE_BRAND and empty payload -> 200 replayed, same result.
    String replayEmptyPayload = mutationBody(clientMutationId, "CREATE_BRAND", "{}", null);
    String second = postMutation(aliceCookie, replayEmptyPayload, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.id")).isEqualTo(brandId);

    // Replay same id X with type CREATE_FLAVOUR -> 400 VALIDATION_ERROR (type mismatch).
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId,
                        "CREATE_FLAVOUR",
                        "{\"brandId\":\"" + brandId + "\",\"name\":\"Original\"}",
                        null)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Apply CREATE_FIND with a photo.
    String editionId = createEditionViaHttp(aliceCookie);
    String findMutationId = UUID.randomUUID().toString();
    String findBody =
        mutationBody(
            findMutationId,
            "CREATE_FIND",
            "{\"editionId\":\""
                + editionId
                + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\",\"placeText\":\"Berlin\",\"placeCountry\":\"de\"}",
            photoJson(800, 600, 200, 150));
    String findFirst = postMutation(aliceCookie, findBody, "applied");
    String findId = (String) JsonPath.read(findFirst, "$.result.id");

    // Replay CREATE_FIND id with photo omitted -> replayed, same find id (no new files/rows).
    String findReplayNoPhoto =
        mutationBody(findMutationId, "CREATE_FIND", "{\"editionId\":\"" + editionId + "\"}", null);
    String findSecond = postMutation(aliceCookie, findReplayNoPhoto, "replayed");
    assertThat((String) JsonPath.read(findSecond, "$.result.id")).isEqualTo(findId);

    // Replay CREATE_FIND id with photo {} -> replayed, same find id.
    String findReplayEmptyPhoto =
        mutationBody(findMutationId, "CREATE_FIND", "{\"editionId\":\"" + editionId + "\"}", "{}");
    String findThird = postMutation(aliceCookie, findReplayEmptyPhoto, "replayed");
    assertThat((String) JsonPath.read(findThird, "$.result.id")).isEqualTo(findId);

    // No extra rows or files from replays.
    assertThat(countRows("client_mutations")).isEqualTo(2);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 11. Photo validation failures after upload clean up files and rows ---

  @Test
  void createFindValidationAfterUploadCleansFiles() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    // CREATE_FIND with valid JPEG but dimensions > 2048 -> 400 PHOTO_DIMENSION_INVALID.
    String clientMutationId1 = UUID.randomUUID().toString();
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId1,
                        "CREATE_FIND",
                        "{\"editionId\":\""
                            + editionId
                            + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\",\"placeText\":\"Berlin\",\"placeCountry\":\"de\"}",
                        photoJsonWithFullBytes(jpegBytes(2049, 1), jpegBytes(200, 150)))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_DIMENSION_INVALID"));

    // No rows or files from the failed attempt.
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();

    // CREATE_FIND with valid photo but invalid placeText (201+ chars) -> 400 VALIDATION_ERROR.
    String clientMutationId2 = UUID.randomUUID().toString();
    String longPlaceText = "x".repeat(201);
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mutationBody(
                        clientMutationId2,
                        "CREATE_FIND",
                        "{\"editionId\":\""
                            + editionId
                            + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\",\"placeText\":\""
                            + longPlaceText
                            + "\",\"placeCountry\":\"de\"}",
                        photoJson(800, 600, 200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Failure after upload cleaned: no rows, no files, no idempotency row.
    assertThat(countRows("photos")).isZero();
    assertThat(countRows("finds")).isZero();
    assertThat(countRows("client_mutations")).isZero();
    assertThat(listPhotosDir()).isEmpty();

    // Same clientMutationId with a valid body applies successfully (failure was not cached).
    String retry =
        postMutation(
            aliceCookie,
            mutationBody(
                clientMutationId2,
                "CREATE_FIND",
                "{\"editionId\":\""
                    + editionId
                    + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\",\"placeText\":\"Berlin\",\"placeCountry\":\"de\"}",
                photoJson(800, 600, 200, 150)),
            "applied");
    assertThat((String) JsonPath.read(retry, "$.result.editionId")).isEqualTo(editionId);

    assertThat(countRows("photos")).isEqualTo(1);
    assertThat(countRows("finds")).isEqualTo(1);
    assertThat(listPhotosDir()).hasSize(2);
  }

  // --- 12. Legacy raw stored result replays using the request type ---

  @Test
  void legacyRawStoredResultReplaysUsingRequestType() throws Exception {
    String clientMutationId = UUID.randomUUID().toString();

    // Simulate a legacy idempotency row: raw result JSON without the {type, result} wrapper.
    jdbcTemplate.update(
        "INSERT INTO client_mutations (user_id, client_mutation_id, result_json, created_at)"
            + " VALUES (?, ?, ?, ?)",
        aliceId,
        clientMutationId,
        "{\"id\":\"legacy-brand\",\"name\":\"Legacy\"}",
        Timestamps.format(clock.instant()));

    // Replay with type CREATE_BRAND: 200 replayed using the request type; no new brand is created.
    String replay =
        postMutation(
            aliceCookie,
            mutationBody(clientMutationId, "CREATE_BRAND", "{\"name\":\"Other\"}", null),
            "replayed");
    assertThat((String) JsonPath.read(replay, "$.type")).isEqualTo("CREATE_BRAND");
    assertThat((String) JsonPath.read(replay, "$.result.id")).isEqualTo("legacy-brand");
    assertThat(countRows("brands")).isZero();

    // No side effects: only the pre-inserted legacy row exists, no brand or flavour created.
    assertThat(countRows("client_mutations")).isEqualTo(1);
    assertThat(countRows("brands")).isZero();
    assertThat(countRows("flavours")).isZero();
  }

  // --- 13. Concurrent same-id mutations: one applied, one replayed (in-transaction recheck) ---

  @Test
  void concurrentSameIdMutationsOneAppliedOneReplayed() throws Exception {
    String clientMutationId = UUID.randomUUID().toString();
    String body = mutationBody(clientMutationId, "CREATE_BRAND", "{\"name\":\"Concurrent\"}", null);

    ExecutorService executor = Executors.newFixedThreadPool(2);
    CountDownLatch startGate = new CountDownLatch(1);

    try {
      // Two threads race to POST the same (user, clientMutationId). Both must succeed with 200:
      // one applies and records the result, the other replays it. The in-transaction recheck
      // catches the case where the second thread waits for the sole SQLite connection while the
      // first commits; without the recheck it would dispatch again and hit DUPLICATE_BRAND (409).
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

      // Both responses carry the same brand id (the applied result is replayed).
      String firstBrandId = (String) JsonPath.read(firstResponse, "$.result.id");
      String secondBrandId = (String) JsonPath.read(secondResponse, "$.result.id");
      assertThat(firstBrandId).isEqualTo(secondBrandId);

      // Exactly one brand row and exactly one BRAND change: the replay recorded nothing.
      List<Map<String, Object>> brands = listBrands(aliceCookie);
      assertThat(brands).hasSize(1);
      assertThat(brands.get(0)).containsEntry("id", firstBrandId);

      Integer brandChanges =
          jdbcTemplate.queryForObject(
              "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'BRAND'", Integer.class);
      assertThat(brandChanges).isEqualTo(1);

      // Exactly one idempotency row for this (user, clientMutationId).
      Integer mutationRows =
          jdbcTemplate.queryForObject(
              "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
              Integer.class,
              aliceId,
              clientMutationId);
      assertThat(mutationRows).isEqualTo(1);

    } finally {
      executor.shutdownNow();
    }
  }

  // --- 14. Outbox CREATE_FIND uses effective-time clamp and discoverer logic ---

  @Test
  void outboxFindClampsClientFoundAtAndCanTakeOverDiscovery() throws Exception {
    // Create an edition via HTTP for this test.
    String editionId = createEditionViaHttp(aliceCookie);

    // Alice creates a direct find with clientFoundAt 1 hour before START (within clamp).
    String alicePhoto = uploadPhotoViaHttp(aliceCookie, editionId);
    Instant aliceClientTime = START.minus(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + alicePhoto
                        + "\",\"clientFoundAt\":\""
                        + Timestamps.format(aliceClientTime)
                        + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.isDiscoverer").value(true));

    // Bob creates a find via outbox mutation with clientFoundAt 2 hours before START (earlier than
    // Alice's, within clamp). Advance clock so receivedAt differs.
    clock.advance(Duration.ofMinutes(30));
    Instant bobClientTime = START.minus(Duration.ofHours(2));

    String bobMutationBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FIND",
            "{\"editionId\":\""
                + editionId
                + "\",\"clientFoundAt\":\""
                + Timestamps.format(bobClientTime)
                + "\"}",
            photoJson(800, 600, 200, 150));

    String bobResponse = postMutation(bobCookie, bobMutationBody, "applied");
    String bobFindId = (String) JsonPath.read(bobResponse, "$.result.id");
    String bobPhotoId = (String) JsonPath.read(bobResponse, "$.result.photoId");

    // Verify the response has the raw clientFoundAt and effectiveFoundAt within clamp.
    assertThat((String) JsonPath.read(bobResponse, "$.result.clientFoundAt"))
        .isEqualTo(Timestamps.format(bobClientTime));
    assertThat((String) JsonPath.read(bobResponse, "$.result.effectiveFoundAt"))
        .isEqualTo(Timestamps.format(bobClientTime));
    assertThat((Boolean) JsonPath.read(bobResponse, "$.result.isDiscoverer")).isEqualTo(true);

    // Bob's effective time is earlier than Alice's, so he becomes the discoverer.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.titlePhotoId").value(bobPhotoId))
        .andExpect(jsonPath("$.ownerCount").value(2));

    // Verify bonuses in DB: Bob gets 10, Alice gets 0.
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, bobId);
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, aliceId);
    assertThat(bobBonus).isEqualTo(10);
    assertThat(aliceBonus).isEqualTo(0);

    // Create a second edition for the future-clamp test.
    String secondEditionId = createEditionViaHttp(aliceCookie, "2");

    // Alice creates a find via outbox with clientFoundAt 3 days in the future (beyond receivedAt).
    Instant futureClientTime = START.plus(Duration.ofDays(3));
    String futureMutationBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FIND",
            "{\"editionId\":\""
                + secondEditionId
                + "\",\"clientFoundAt\":\""
                + Timestamps.format(futureClientTime)
                + "\"}",
            photoJson(800, 600, 200, 150));

    String futureResponse = postMutation(aliceCookie, futureMutationBody, "applied");

    // The response should have the raw future clientFoundAt but effectiveFoundAt clamped to
    // receivedAt (which is now START + 30 minutes due to the clock advance above).
    Instant expectedReceivedAt = START.plus(Duration.ofMinutes(30));
    assertThat((String) JsonPath.read(futureResponse, "$.result.clientFoundAt"))
        .isEqualTo(Timestamps.format(futureClientTime));
    assertThat((String) JsonPath.read(futureResponse, "$.result.effectiveFoundAt"))
        .isEqualTo(Timestamps.format(expectedReceivedAt));

    // Create a third edition for the past-beyond-max test.
    String thirdEditionId = createEditionViaHttp(aliceCookie, "3");

    // Bob creates a find via outbox with clientFoundAt 45 days before START (beyond 30-day max).
    Instant tooOldClientTime = START.minus(Duration.ofDays(45));
    String oldMutationBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FIND",
            "{\"editionId\":\""
                + thirdEditionId
                + "\",\"clientFoundAt\":\""
                + Timestamps.format(tooOldClientTime)
                + "\"}",
            photoJson(800, 600, 200, 150));

    String oldResponse = postMutation(bobCookie, oldMutationBody, "applied");

    // The effectiveFoundAt should be clamped to receivedAt - 30 days.
    Instant expectedLowerBound = expectedReceivedAt.minus(Duration.ofDays(30));
    assertThat((String) JsonPath.read(oldResponse, "$.result.clientFoundAt"))
        .isEqualTo(Timestamps.format(tooOldClientTime));
    assertThat((String) JsonPath.read(oldResponse, "$.result.effectiveFoundAt"))
        .isEqualTo(Timestamps.format(expectedLowerBound));
  }

  @Test
  void outboxFindWithMissingClientFoundAtDefaultsToReceivedAt() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    // Bob creates a find via outbox without clientFoundAt (should default to receivedAt).
    clock.advance(Duration.ofHours(2));
    Instant expectedReceivedAt = START.plus(Duration.ofHours(2));

    String mutationBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FIND",
            "{\"editionId\":\"" + editionId + "\"}",
            photoJson(800, 600, 200, 150));

    String response = postMutation(bobCookie, mutationBody, "applied");

    // Both clientFoundAt and effectiveFoundAt should equal receivedAt.
    assertThat((String) JsonPath.read(response, "$.result.clientFoundAt"))
        .isEqualTo(Timestamps.format(expectedReceivedAt));
    assertThat((String) JsonPath.read(response, "$.result.effectiveFoundAt"))
        .isEqualTo(Timestamps.format(expectedReceivedAt));
    assertThat((Boolean) JsonPath.read(response, "$.result.isDiscoverer")).isEqualTo(true);
  }

  // --- Outbox newer scan does not take over discoverer from an earlier direct find ---

  @Test
  void outboxNewerScanDoesNotTakeOverDiscoverer() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    // Alice creates a direct find with clientFoundAt 1 hour before START (within clamp).
    String alicePhoto = uploadPhotoViaHttp(aliceCookie, editionId);
    Instant aliceClientTime = START.minus(Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + alicePhoto
                        + "\",\"clientFoundAt\":\""
                        + Timestamps.format(aliceClientTime)
                        + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.isDiscoverer").value(true));

    // Advance the clock so receivedAt differs from Alice's find time.
    clock.advance(Duration.ofMinutes(30));

    // Bob creates a find via outbox with clientFoundAt START: newer than Alice's earlier find,
    // still before receivedAt (START + 30 min), so within clamp and returned unchanged.
    Instant bobClientTime = START;
    String bobResponse =
        postMutation(
            bobCookie,
            mutationBody(
                UUID.randomUUID().toString(),
                "CREATE_FIND",
                "{\"editionId\":\""
                    + editionId
                    + "\",\"clientFoundAt\":\""
                    + Timestamps.format(bobClientTime)
                    + "\"}",
                photoJson(800, 600, 200, 150)),
            "applied");

    assertThat((String) JsonPath.read(bobResponse, "$.result.clientFoundAt"))
        .isEqualTo(Timestamps.format(bobClientTime));
    assertThat((String) JsonPath.read(bobResponse, "$.result.effectiveFoundAt"))
        .isEqualTo(Timestamps.format(bobClientTime));
    // Bob's find is newer than Alice's earlier effective time, so he does not become discoverer.
    assertThat((Boolean) JsonPath.read(bobResponse, "$.result.isDiscoverer")).isEqualTo(false);

    // The edition keeps Alice as discoverer and title photo owner; both are owners.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.titlePhotoId").value(alicePhoto))
        .andExpect(jsonPath("$.ownerCount").value(2));

    // Bonuses in DB: Alice keeps the +10, Bob gets 0.
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, aliceId);
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, bobId);
    assertThat(aliceBonus).isEqualTo(10);
    assertThat(bobBonus).isEqualTo(0);
  }

  // --- E11-S3: Standard edition type in CREATE_EDITION ---

  @Test
  void createEditionWithStandardTypeAppliesWithoutName() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION",
            "{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}",
            null);

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    assertThat(editionId).isNotBlank();
    assertThat((String) JsonPath.read(first, "$.result.editionType")).isEqualTo("STANDARD");
    assertThat((String) JsonPath.read(first, "$.result.name")).isEqualTo("Standard");

    // Exactly one edition row with type STANDARD and name "Standard".
    String dbEditionType =
        jdbcTemplate.queryForObject(
            "SELECT edition_type FROM editions WHERE id = ?", String.class, editionId);
    assertThat(dbEditionType).isEqualTo("STANDARD");
    String dbName =
        jdbcTemplate.queryForObject(
            "SELECT name FROM editions WHERE id = ?", String.class, editionId);
    assertThat(dbName).isEqualTo("Standard");

    // Exactly one EDITION change row.
    Integer editionChanges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'EDITION'", Integer.class);
    assertThat(editionChanges).isEqualTo(1);
  }

  @Test
  void createEditionSecondStandardReturns409WithExistingEditionId() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // First Standard edition.
    String firstBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION",
            "{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}",
            null);
    String first = postMutation(aliceCookie, firstBody, "applied");
    String existingEditionId = (String) JsonPath.read(first, "$.result.id");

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
                        "CREATE_EDITION",
                        "{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}",
                        null)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("STANDARD_EDITION_EXISTS"))
        .andExpect(jsonPath("$.error.existingEditionId").value(existingEditionId));

    // No second edition row and no idempotency row for the failed attempt.
    assertThat(countRows("editions")).isEqualTo(1);
    Integer mutationRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            secondClientMutationId);
    assertThat(mutationRows).isZero();

    // Only one EDITION change row (from the first successful create).
    Integer editionChanges =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE entity_type = 'EDITION'", Integer.class);
    assertThat(editionChanges).isEqualTo(1);
  }

  @Test
  void createEditionLegacyNameStandardWithoutTypeIsStandard() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    // Legacy payload: name "Standard" without editionType -> treated as STANDARD.
    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION",
            "{\"flavourId\":\"" + flavourId + "\",\"name\":\"Standard\"}",
            null);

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
  void createEditionSpecialWithExplicitNameWorks() throws Exception {
    String flavourId = createFlavourViaHttp(aliceCookie);

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION",
            "{\"flavourId\":\""
                + flavourId
                + "\",\"editionType\":\"SPECIAL\",\"name\":\"Cherry Edition\"}",
            null);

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
        .andExpect(header().string("Cache-Control", "private, no-store"))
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
    return photoJsonWithFullBytes(
        jpegBytes(fullWidth, fullHeight), jpegBytes(previewWidth, previewHeight));
  }

  private String photoJsonWithFullBytes(byte[] full, byte[] preview) {
    return "{\"fullBase64\":\""
        + Base64.getEncoder().encodeToString(full)
        + "\",\"previewBase64\":\""
        + Base64.getEncoder().encodeToString(preview)
        + "\"}";
  }

  /** Creates a brand and flavour through the existing HTTP endpoints and returns the flavour id. */
  private String createFlavourViaHttp(Cookie cookie) throws Exception {
    // Unique names so repeated calls in the same test context never collide on name uniqueness.
    String unique = UUID.randomUUID().toString();

    String brandBody =
        mockMvc
            .perform(
                post("/api/catalog/brands")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"Type Brand " + unique + "\"}"))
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
                    .content(
                        "{\"brandId\":\""
                            + brandId
                            + "\",\"name\":\"Type Flavour "
                            + unique
                            + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return (String) JsonPath.read(flavourBody, "$.id");
  }

  private List<Map<String, Object>> listBrands(Cookie cookie) throws Exception {
    String body =
        mockMvc
            .perform(get("/api/catalog/brands").cookie(cookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return (List<Map<String, Object>>) JsonPath.read(body, "$");
  }

  /**
   * Creates brand/flavour/edition through the existing HTTP endpoints and returns the edition id.
   */
  private String createEditionViaHttp(Cookie cookie) throws Exception {
    return createEditionViaHttp(cookie, "");
  }

  /**
   * Creates brand/flavour/edition with unique names (base name plus {@code suffix}) through the
   * existing HTTP endpoints and returns the edition id. The suffix avoids duplicate-name conflicts
   * when a test creates multiple editions.
   */
  private String createEditionViaHttp(Cookie cookie, String suffix) throws Exception {
    String brandBody =
        mockMvc
            .perform(
                post("/api/catalog/brands")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"Find Brand" + suffix + "\"}"))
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
                    .content(
                        "{\"brandId\":\""
                            + brandId
                            + "\",\"name\":\"Find Flavour"
                            + suffix
                            + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String flavourId = (String) JsonPath.read(flavourBody, "$.id");

    String editionBody =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"flavourId\":\""
                            + flavourId
                            + "\",\"name\":\"Find Edition"
                            + suffix
                            + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return (String) JsonPath.read(editionBody, "$.id");
  }

  /** Uploads a photo through the existing multipart endpoint and returns its id. */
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
    return (String) JsonPath.read(body, "$.id");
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

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-mutation-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-mutation-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
