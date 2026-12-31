package ch.sprudello.scanister.off;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RateLimiter;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.http.Cookie;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** E10-S1: OFF contributions against a fake local HTTP server only; never external services. */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(OffContributionIntegrationTest.OffTestConfiguration.class)
class OffContributionIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();
  private static final String EAN = "4006381333931";
  private static final String SECRET_PASSWORD = "off-secret-sentinel-123";

  private static volatile int preflightStatus = 404;
  private static volatile int patchStatus = 200;
  private static volatile String patchBody = "{\"status\":\"success\"}";
  private static volatile int imageStatus = 200;
  private static volatile String imageBody = "{\"status\":\"success\"}";
  private static volatile boolean preflightSlow = false;

  /** When true, a valid PATCH marks the product as existing for later preflights. */
  private static volatile boolean productExistsAfterPatch = false;

  private static volatile boolean productExists = false;

  /** Expected HTTP Basic Authorization header value (base64 of user:password). */
  private static volatile String expectedBasicAuth =
      Base64.getEncoder().encodeToString("off:off".getBytes(StandardCharsets.UTF_8));

  private static volatile String lastUserAgent;

  private static final List<String> patchBodies = new CopyOnWriteArrayList<>();
  private static final List<String> imageBodies = new CopyOnWriteArrayList<>();
  private static final List<String> preflightPaths = new CopyOnWriteArrayList<>();
  private static HttpServer fakeOff;

  static {
    try {
      fakeOff = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      fakeOff.createContext("/api/v3/product/", OffContributionIntegrationTest::handleProduct);
      fakeOff.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
      fakeOff.start();
    } catch (IOException e) {
      throw new IllegalStateException("Cannot start fake OFF server", e);
    }
  }

  private static void handleProduct(HttpExchange exchange) throws IOException {
    lastUserAgent = exchange.getRequestHeaders().getFirst("User-Agent");
    String method = exchange.getRequestMethod();
    String path = exchange.getRequestURI().getPath();
    // Staging-style HTTP Basic auth: every request must carry the expected header.
    if (!("Basic " + expectedBasicAuth)
        .equals(exchange.getRequestHeaders().getFirst("Authorization"))) {
      respond(exchange, 401, "{\"status\":\"failure\"}");
      return;
    }
    if ("GET".equals(method)) {
      preflightPaths.add(path);
      if (preflightSlow) {
        // Simulate a slow upstream so the client's bounded read timeout fires.
        try {
          Thread.sleep(9000);
        } catch (InterruptedException e) {
          Thread.currentThread().interrupt();
        }
      }
      if (productExists) {
        respond(exchange, 200, "{\"status\":\"success\",\"product\":{\"product_name_en\":\"x\"}}");
      } else {
        respond(
            exchange,
            preflightStatus,
            "{\"status\":\"success\",\"product\":{\"product_name_en\":\"x\"}}");
      }
      return;
    }
    String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    if ("PATCH".equals(method)) {
      patchBodies.add(body);
      if (patchStatus != 200 || !patchBody.equals("{\"status\":\"success\"}")) {
        respond(exchange, patchStatus, patchBody);
      } else if (!isValidPatchBody(body)) {
        // Emulate OFF: unrecognized fields are flagged, not applied.
        respond(
            exchange,
            200,
            "{\"status\":\"success_with_warnings\",\"warnings\":[{\"message\":{\"id\":\"unrecognized_field\"},\"field\":{\"id\":\"product_name\"}}],\"errors\":[],\"product\":{}}");
      } else {
        if (productExistsAfterPatch) {
          productExists = true;
        }
        respond(exchange, 200, "{\"status\":\"success\"}");
      }
    } else if ("POST".equals(method) && path.endsWith("/images")) {
      imageBodies.add(body);
      if (imageStatus != 200 || !imageBody.equals("{\"status\":\"success\"}")) {
        respond(exchange, imageStatus, imageBody);
      } else if (body.contains("\"selected\":\"")) {
        respond(exchange, 400, "{\"status\":\"failure\"}");
      } else {
        respond(exchange, 200, "{\"status\":\"success\"}");
      }
    } else {
      respond(exchange, 405, "{\"status\":\"failure\"}");
    }
  }

  /** Validates the OFF v3 write shape: language-suffixed name, brands_tags array, quantity. */
  private static boolean isValidPatchBody(String body) {
    return body.contains("\"lc\":\"en\"")
        && body.contains("\"tags_lc\":\"en\"")
        && body.contains("\"lang\":\"en\"")
        && body.contains("\"product_name_en\":")
        && !body.contains("\"product_name\":")
        && body.contains("\"brands_tags\":[")
        && !body.contains("\"brands\":")
        && body.contains("\"quantity\":");
  }

  private static void respond(HttpExchange exchange, int status, String body) throws IOException {
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().set("Content-Type", "application/json");
    exchange.sendResponseHeaders(status, bytes.length);
    try (OutputStream out = exchange.getResponseBody()) {
      out.write(bytes);
    }
  }

  @DynamicPropertySource
  static void offProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
    registry.add(
        "scanister.off.write-base-url", () -> "http://127.0.0.1:" + fakeOff.getAddress().getPort());
    registry.add("scanister.off.write-user-id", () -> "scanister-test");
    registry.add("scanister.off.write-password", () -> SECRET_PASSWORD);
    registry.add("scanister.off.app-name", () -> "Scanister");
    registry.add("scanister.off.app-version", () -> "1.0");
    registry.add("scanister.off.contact", () -> "scanister@example.invalid");
    registry.add("scanister.off.write-basic-auth", () -> "off:off");
  }

  @TestConfiguration
  static class OffTestConfiguration {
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
  @Autowired private RateLimiter rateLimiter;

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;
  private String brandId;
  private String flavourId;
  private String editionId;
  private final List<Path> createdFiles = new ArrayList<>();

  @BeforeAll
  static void resetFake() {
    preflightStatus = 404;
    patchStatus = 200;
    patchBody = "{\"status\":\"success\"}";
    imageStatus = 200;
    imageBody = "{\"status\":\"success\"}";
    preflightSlow = false;
    productExistsAfterPatch = false;
    productExists = false;
    expectedBasicAuth =
        Base64.getEncoder().encodeToString("off:off".getBytes(StandardCharsets.UTF_8));
  }

  @AfterAll
  static void stopFake() throws IOException {
    fakeOff.stop(0);
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @BeforeEach
  void setUp() throws IOException {
    preflightStatus = 404;
    patchStatus = 200;
    patchBody = "{\"status\":\"success\"}";
    imageStatus = 200;
    imageBody = "{\"status\":\"success\"}";
    preflightSlow = false;
    productExistsAfterPatch = false;
    productExists = false;
    expectedBasicAuth =
        Base64.getEncoder().encodeToString("off:off".getBytes(StandardCharsets.UTF_8));
    patchBodies.clear();
    imageBodies.clear();
    preflightPaths.clear();
    rateLimiter.reset("off-contribution:127.0.0.1");

    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM finds");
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
    jdbcTemplate.update("DELETE FROM app_metadata WHERE key = 'off_app_uuid_salt'");
    for (Path file : createdFiles) {
      Files.deleteIfExists(file);
    }
    createdFiles.clear();

    clock.set(START);
    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(aliceId));
    bobCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(bobId));
    brandId = insertBrand("Red Bull");
    flavourId = insertFlavour(brandId, "Original");
    editionId = insertEdition(flavourId, "Summer Edition 330ml");
    insertEan(EAN, flavourId, null);
  }

  // --- GET eligibility ---

  @Test
  void getRequiresAuth() throws Exception {
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId + "/off-contribution"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void getUnknownEditionIs404() throws Exception {
    mockMvc
        .perform(get("/api/catalog/editions/nope/off-contribution").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  @Test
  void getAbsentProductIsEligible() throws Exception {
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.enabled").value(true))
        .andExpect(jsonPath("$.eligible").value(true))
        .andExpect(jsonPath("$.reason").value("ok"));
    assertThat(preflightPaths).containsExactly("/api/v3/product/" + EAN);
  }

  @Test
  void getExistingProductIsNotEligible() throws Exception {
    preflightStatus = 200;
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.eligible").value(false))
        .andExpect(jsonPath("$.reason").value("already-exists"));
  }

  @Test
  void getNoEanIsNotEligible() throws Exception {
    String otherFlavour = insertFlavour(brandId, "No Barcode Flavour");
    String other = insertEdition(otherFlavour, "No Barcode");
    mockMvc
        .perform(get("/api/catalog/editions/" + other + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.reason").value("no-ean"));
    assertThat(preflightPaths).isEmpty();
  }

  @Test
  void getPreflightServerErrorIs502() throws Exception {
    preflightStatus = 500;
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isBadGateway())
        .andExpect(jsonPath("$.error.code").value("OFF_UNAVAILABLE"));
  }

  // --- POST validation ---

  @Test
  void postRequiresAuth() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void postMissingBodyIsInvalidRequest() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  @Test
  void postMalformedJsonIsInvalidRequest() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{not json"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  @Test
  void postBlankAndOversizedSizeRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"  \"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"" + "x".repeat(51) + "\"}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void postWrongTypesRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":42}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\",\"includePhoto\":\"yes\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void postPhotoWithoutConsentRejected() throws Exception {
    String photoId = insertPhoto(editionId, aliceId, jpegBytes());
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\"" + photoId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_CONSENT_REQUIRED"));
    assertThat(patchBodies).isEmpty();
  }

  // --- POST behaviour ---

  @Test
  void postCreatesWhitelistedPayloadOnly() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":false,\"finder\":\"Alice\",\"place\":\"Berlin\",\"editionName\":\"Summer Edition 330ml\",\"userId\":\""
                        + aliceId
                        + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("sent"));
    assertThat(patchBodies).hasSize(1);
    String body = patchBodies.get(0);
    // Exact OFF v3 write shape: language-suffixed name, brands_tags array, lang/lc.
    assertThat(body).contains("\"product_name_en\":\"Original\"");
    assertThat(body).contains("\"brands_tags\":[\"Red Bull\"]");
    assertThat(body).contains("\"lang\":\"en\"");
    assertThat(body).contains("\"lc\":\"en\"");
    assertThat(body).contains("\"tags_lc\":\"en\"");
    assertThat(body).contains("\"quantity\":\"330ml\"");
    assertThat(body).contains("\"user_id\":\"scanister-test\"");
    assertThat(body).contains("\"app_name\":\"Scanister\"");
    assertThat(body).contains("\"app_version\":\"1.0\"");
    assertThat(body).contains("\"app_uuid\":\"");
    // Old wrong keys must never be sent.
    assertThat(body).doesNotContain("\"product_name\":");
    assertThat(body).doesNotContain("\"brands\":");
    assertThat(body).doesNotContain("Summer Edition");
    assertThat(body).doesNotContain("Berlin");
    assertThat(body).doesNotContain(aliceId);
    assertThat(body).doesNotContain("finder");
    assertThat(body).doesNotContain("placeCountry");
    assertThat(body).doesNotContain("clientFoundAt");
    assertThat(imageBodies).isEmpty();
  }

  @Test
  void appUuidStablePerMemberDifferentBetweenMembersAndSaltPersistedOnce() throws Exception {
    contribute(aliceCookie);
    contribute(aliceCookie);
    contribute(bobCookie);
    assertThat(patchBodies).hasSize(3);
    String aliceUuid = extract(patchBodies.get(0), "app_uuid");
    assertThat(extract(patchBodies.get(1), "app_uuid")).isEqualTo(aliceUuid);
    assertThat(extract(patchBodies.get(2), "app_uuid")).isNotEqualTo(aliceUuid);
    assertThat(aliceUuid).matches("[0-9a-f]{64}");
    Integer saltRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM app_metadata WHERE key = 'off_app_uuid_salt'", Integer.class);
    assertThat(saltRows).isEqualTo(1);
  }

  @Test
  void postExistingProductDoesNotWrite() throws Exception {
    preflightStatus = 200;
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("already-exists"));
    assertThat(patchBodies).isEmpty();
    assertThat(imageBodies).isEmpty();
  }

  @Test
  void postNoEanFailsWithoutExternalWrite() throws Exception {
    String otherFlavour = insertFlavour(brandId, "No Barcode Flavour");
    String other = insertEdition(otherFlavour, "No Barcode");
    mockMvc
        .perform(
            post("/api/catalog/editions/" + other + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
    assertThat(patchBodies).isEmpty();
  }

  @Test
  void postPreflightFailureFailsWithoutWrite() throws Exception {
    preflightStatus = 503;
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
    assertThat(patchBodies).isEmpty();
  }

  @Test
  void postOffServerErrorFailsWithSingleAttemptAndNoDbMutation() throws Exception {
    patchStatus = 500;
    patchBody = "{\"status\":\"failure\"}";
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
    assertThat(patchBodies).hasSize(1);
    Integer editions = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM editions", Integer.class);
    assertThat(editions).isEqualTo(1);
  }

  @Test
  void postOffConflictCountsAsAlreadyExists() throws Exception {
    patchStatus = 409;
    patchBody = "{\"status\":\"failure\"}";
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("already-exists"));
  }

  @Test
  void postPreflightTimeoutFails() throws Exception {
    preflightSlow = true;
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
    assertThat(patchBodies).isEmpty();
  }

  @Test
  void postWithPhotoSendsStrippedReencodedJpegAndLeavesStoredPhotoUntouched() throws Exception {
    byte[] withExif =
        insertApp1(jpegBytes(), "Exif\0\0GPS-LATITUDE-SENTINEL".getBytes(StandardCharsets.UTF_8));
    String photoId = insertPhoto(editionId, aliceId, withExif);
    Path stored = PHOTOS_DIR.resolve(photoId + ".jpg");
    byte[] before = Files.readAllBytes(stored);

    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("sent"));

    assertThat(imageBodies).hasSize(1);
    String imageBody = imageBodies.get(0);
    assertThat(imageBody).contains("\"selected\":{\"front\":{\"en\":{}}}");
    assertThat(imageBody).doesNotContain("\"selected\":\"");
    assertThat(imageBody).doesNotContain("GPS-LATITUDE-SENTINEL");
    assertThat(imageBody).doesNotContain(photoId + ".jpg");
    String base64 = extract(imageBody, "image_data_base64");
    byte[] decoded = Base64.getDecoder().decode(base64);
    boolean hasApp1 = false;
    for (int i = 0; i + 1 < decoded.length; i++) {
      if ((decoded[i] & 0xFF) == 0xFF && (decoded[i + 1] & 0xFF) == 0xE1) {
        hasApp1 = true;
      }
    }
    assertThat(hasApp1).isFalse();
    assertThat(Files.readAllBytes(stored)).isEqualTo(before);
  }

  @Test
  void postPhotoOwnedByOtherMemberRejected() throws Exception {
    String photoId = insertPhoto(editionId, bobId, jpegBytes());
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_OWNED"));
    assertThat(patchBodies).isEmpty();
  }

  @Test
  void postPhotoFromOtherEditionRejected() throws Exception {
    String other = insertEdition(flavourId, "Other Edition");
    String photoId = insertPhoto(other, aliceId, jpegBytes());
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_EDITION_MISMATCH"));
  }

  @Test
  void rateLimitChargesPostCostTwoThenResets() throws Exception {
    // Each no-photo POST charges 2 (preflight + create) of the shared 15/min budget.
    for (int i = 0; i < 7; i++) {
      contribute(aliceCookie);
    }
    assertThat(patchBodies).hasSize(7);
    var limited =
        mockMvc
            .perform(
                post("/api/catalog/editions/" + editionId + "/off-contribution")
                    .cookie(aliceCookie)
                    .contentType("application/json")
                    .content("{\"size\":\"330ml\"}"))
            .andExpect(status().isTooManyRequests())
            .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"))
            .andReturn();
    String retryAfter = limited.getResponse().getHeader("Retry-After");
    assertThat(retryAfter).isNotNull();
    assertThat(Integer.parseInt(retryAfter)).isBetween(1, 60);
    clock.advance(Duration.ofSeconds(61));
    contribute(aliceCookie);
    assertThat(patchBodies).hasSize(8);
  }

  @Test
  void rateLimitChargesGetCostOneAndSharesBudgetWithPost() throws Exception {
    for (int i = 0; i < 15; i++) {
      mockMvc
          .perform(
              get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
          .andExpect(status().isOk());
    }
    var limitedGet =
        mockMvc
            .perform(
                get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
            .andExpect(status().isTooManyRequests())
            .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"))
            .andReturn();
    String retryAfter = limitedGet.getResponse().getHeader("Retry-After");
    assertThat(retryAfter).isNotNull();
    assertThat(Integer.parseInt(retryAfter)).isBetween(1, 60);
    // A POST also finds the shared budget exhausted.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isTooManyRequests());
    clock.advance(Duration.ofSeconds(61));
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isOk());
  }

  @Test
  void validationAndEditionErrorsDoNotConsumeQuota() throws Exception {
    for (int i = 0; i < 20; i++) {
      mockMvc
          .perform(
              post("/api/catalog/editions/" + editionId + "/off-contribution")
                  .cookie(aliceCookie)
                  .contentType("application/json")
                  .content("{\"size\":\"\"}"))
          .andExpect(status().isBadRequest());
      mockMvc
          .perform(get("/api/catalog/editions/nope/off-contribution").cookie(aliceCookie))
          .andExpect(status().isNotFound());
    }
    contribute(aliceCookie);
    assertThat(patchBodies).hasSize(1);
  }

  @Test
  @ExtendWith(OutputCaptureExtension.class)
  void contributionLogsContainNoCredentials(CapturedOutput output) throws Exception {
    contribute(aliceCookie);
    assertThat(output.getAll()).doesNotContain(SECRET_PASSWORD);
    assertThat(output.getAll()).doesNotContain("scanister-test");
  }

  @Test
  void mergedAwayEditionIsNotFound() throws Exception {
    String target = insertEdition(flavourId, "Canonical Edition");
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", target, editionId);
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isNotFound());
    assertThat(preflightPaths).isEmpty();
  }

  @Test
  void deletedFlavourAncestorIsNotFound() throws Exception {
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isNotFound());
  }

  @Test
  void clusterEanFromMergedAliasIsUsedWhenEditionHasNone() throws Exception {
    String alias = insertEdition(flavourId, "Alias Edition");
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", editionId, alias);
    insertEan("4006381333999", flavourId, alias);
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.eligible").value(true));
    assertThat(preflightPaths).containsExactly("/api/v3/product/4006381333999");
  }

  @Test
  void editionOwnEanWinsOverClusterAndFlavourEans() throws Exception {
    String alias = insertEdition(flavourId, "Alias Edition");
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", editionId, alias);
    insertEan("4006381333999", flavourId, alias);
    insertEan("4006381333000", flavourId, editionId);
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(preflightPaths).containsExactly("/api/v3/product/4006381333000");
  }

  @Test
  void offPreflightRateLimitIs502AndWriteRateLimitFails() throws Exception {
    preflightStatus = 429;
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isBadGateway());
    preflightStatus = 404;
    patchStatus = 429;
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
    assertThat(patchBodies).hasSize(1);
  }

  @Test
  void offWarningsResponseIsNotSent() throws Exception {
    patchBody =
        "{\"status\":\"success_with_warnings\",\"warnings\":[{\"message\":{\"id\":\"unrecognized_field\"}}],\"errors\":[],\"product\":{}}";
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
  }

  @Test
  void imageFailureAfterCreateReportsDistinctMessage() throws Exception {
    String photoId = insertPhoto(editionId, aliceId, jpegBytes());
    imageStatus = 500;
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"))
        .andExpect(jsonPath("$.message").value("Product added, photo could not be sent."));
    assertThat(patchBodies).hasSize(1);
    assertThat(imageBodies).hasSize(1);
  }

  @Test
  void corruptSaltFailsClosedAndIsNotOverwritten() throws Exception {
    jdbcTemplate.update(
        "INSERT INTO app_metadata (key, value, updated_at) VALUES ('off_app_uuid_salt', '!!!not-base64!!!', ?)",
        Timestamps.format(clock.instant()));
    // Fail closed: the corrupt salt surfaces as a server error, not a silent regeneration.
    org.assertj.core.api.Assertions.assertThatThrownBy(() ->
            mockMvc
                .perform(
                    post("/api/catalog/editions/" + editionId + "/off-contribution")
                        .cookie(aliceCookie)
                        .contentType("application/json")
                        .content("{\"size\":\"330ml\"}"))
                .andReturn())
        .hasRootCauseInstanceOf(IllegalStateException.class);
    String stored =
        jdbcTemplate.queryForObject(
            "SELECT value FROM app_metadata WHERE key = 'off_app_uuid_salt'", String.class);
    assertThat(stored).isEqualTo("!!!not-base64!!!");
  }

  @Test
  void concurrentContributionsForSameEanCreateAtMostOnce() throws Exception {
    productExistsAfterPatch = true;
    java.util.concurrent.ExecutorService pool =
        java.util.concurrent.Executors.newFixedThreadPool(2);
    java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
    java.util.concurrent.Future<String> first =
        pool.submit(() -> {
          start.await();
          return postStatus(aliceCookie);
        });
    java.util.concurrent.Future<String> second =
        pool.submit(() -> {
          start.await();
          return postStatus(bobCookie);
        });
    start.countDown();
    String a = first.get(30, java.util.concurrent.TimeUnit.SECONDS);
    String b = second.get(30, java.util.concurrent.TimeUnit.SECONDS);
    pool.shutdown();
    assertThat(patchBodies).hasSize(1);
    assertThat(java.util.List.of(a, b)).containsExactlyInAnyOrder("sent", "already-exists");
  }

  @Test
  void deletedEditionIsNotFound() throws Exception {
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        editionId);
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
    assertThat(preflightPaths).isEmpty();
  }

  @Test
  void deletedBrandAncestorIsNotFound() throws Exception {
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isNotFound());
  }

  @Test
  void successWithErrorsOrUnrecognizedFieldIsFailed() throws Exception {
    patchBody =
        "{\"status\":\"success\",\"warnings\":[],\"errors\":[{\"message\":{\"id\":\"bad_field\"}}],\"product\":{}}";
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
    patchBody =
        "{\"status\":\"success\",\"warnings\":[],\"errors\":[],\"unrecognized_field\":[\"product_name\"],\"product\":{}}";
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("failed"));
  }

  @Test
  void oversizePhotoRejectedBeforeQuotaAndPreflight() throws Exception {
    String photoId = insertPhoto(editionId, aliceId, jpegBytesOf(3000, 100));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID"));
    assertThat(preflightPaths).isEmpty();
    assertThat(patchBodies).isEmpty();
    // Quota untouched: the full cost-2 budget still fits.
    for (int i = 0; i < 7; i++) {
      contribute(aliceCookie);
    }
    assertThat(patchBodies).hasSize(7);
  }

  @Test
  void photoNotOwnedMakesNoOffCallAndConsumesNoQuota() throws Exception {
    String photoId = insertPhoto(editionId, bobId, jpegBytes());
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_OWNED"));
    assertThat(preflightPaths).isEmpty();
    assertThat(patchBodies).isEmpty();
    for (int i = 0; i < 7; i++) {
      contribute(aliceCookie);
    }
    assertThat(patchBodies).hasSize(7);
  }

  @Test
  void postWithPhotoChargesCostThreeAndRetryAfterIsSet() throws Exception {
    String photoId = insertPhoto(editionId, aliceId, jpegBytes());
    for (int i = 0; i < 5; i++) {
      mockMvc
          .perform(
              post("/api/catalog/editions/" + editionId + "/off-contribution")
                  .cookie(aliceCookie)
                  .contentType("application/json")
                  .content(
                      "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                          + photoId
                          + "\",\"photoConsent\":true}"))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.status").value("sent"));
    }
    var result =
        mockMvc
            .perform(
                post("/api/catalog/editions/" + editionId + "/off-contribution")
                    .cookie(aliceCookie)
                    .contentType("application/json")
                    .content(
                        "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                            + photoId
                            + "\",\"photoConsent\":true}"))
            .andExpect(status().isTooManyRequests())
            .andReturn();
    String retryAfter = result.getResponse().getHeader("Retry-After");
    assertThat(retryAfter).isNotNull();
    assertThat(Integer.parseInt(retryAfter)).isBetween(1, 60);
    clock.advance(Duration.ofSeconds(61));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("sent"));
  }

  @Test
  void missingBasicAuthFailsPreflightAndUserAgentFormat() throws Exception {
    expectedBasicAuth =
        Base64.getEncoder().encodeToString("wrong:creds".getBytes(StandardCharsets.UTF_8));
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isBadGateway());
    assertThat(lastUserAgent).isEqualTo("Scanister/1.0 (scanister@example.invalid)");
  }

  @Test
  void concurrentWithFirstPhotoFailureCreatesAtMostOnce() throws Exception {
    productExistsAfterPatch = true;
    String badPhoto = insertPhoto(editionId, aliceId, jpegBytesOf(3000, 100));
    java.util.concurrent.ExecutorService pool =
        java.util.concurrent.Executors.newFixedThreadPool(3);
    java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
    java.util.concurrent.Future<String> bad =
        pool.submit(() -> {
          start.await();
          return postRaw(aliceCookie, badPhoto);
        });
    java.util.concurrent.Future<String> first =
        pool.submit(() -> {
          start.await();
          return postRaw(aliceCookie, null);
        });
    java.util.concurrent.Future<String> second =
        pool.submit(() -> {
          start.await();
          return postRaw(bobCookie, null);
        });
    start.countDown();
    assertThat(bad.get(30, java.util.concurrent.TimeUnit.SECONDS)).startsWith("400");
    assertThat(
            java.util.List.of(
                first.get(30, java.util.concurrent.TimeUnit.SECONDS),
                second.get(30, java.util.concurrent.TimeUnit.SECONDS)))
        .containsExactlyInAnyOrder("200:sent", "200:already-exists");
    pool.shutdown();
    assertThat(patchBodies).hasSize(1);
  }

  private String postRaw(Cookie cookie, String photoId) throws Exception {
    String content =
        photoId == null
            ? "{\"size\":\"330ml\"}"
            : "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                + photoId
                + "\",\"photoConsent\":true}";
    var result =
        mockMvc
            .perform(
                post("/api/catalog/editions/" + editionId + "/off-contribution")
                    .cookie(cookie)
                    .contentType("application/json")
                    .content(content))
            .andReturn();
    int code = result.getResponse().getStatus();
    if (code != 200) {
      return Integer.toString(code);
    }
    String body = result.getResponse().getContentAsString();
    int idx = body.indexOf("\"status\"");
    int start = body.indexOf('"', body.indexOf(':', idx) + 1);
    return "200:" + body.substring(start + 1, body.indexOf('"', start + 1));
  }

  private String postStatus(Cookie cookie) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/editions/" + editionId + "/off-contribution")
                    .cookie(cookie)
                    .contentType("application/json")
                    .content("{\"size\":\"330ml\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    int idx = body.indexOf("\"status\"");
    int start = body.indexOf('"', body.indexOf(':', idx) + 1);
    return body.substring(start + 1, body.indexOf('"', start + 1));
  }

  private void contribute(Cookie cookie) throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(cookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("sent"));
  }

  private static String extract(String body, String key) {
    int idx = body.indexOf("\"" + key + "\"");
    int colon = body.indexOf(':', idx);
    int start = body.indexOf('"', colon);
    int end = body.indexOf('"', start + 1);
    return body.substring(start + 1, end);
  }

  private String insertBrand(String name) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        name,
        name.toLowerCase(Locale.ROOT),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    return id;
  }

  private String insertFlavour(String brandId, String name) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        brandId,
        name,
        name.toLowerCase(Locale.ROOT),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    return id;
  }

  private String insertEdition(String flavourId, String name) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        flavourId,
        name,
        name.toLowerCase(Locale.ROOT),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    return id;
  }

  private void insertEan(String code, String flavourId, String editionId) {
    // EANs are either flavour-level or edition-level, never both.
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, flavour_id, edition_id, source, created_by, created_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        code,
        editionId != null ? null : flavourId,
        editionId,
        aliceId,
        Timestamps.format(clock.instant()));
  }

  private String insertPhoto(String editionId, String userId, byte[] bytes) throws IOException {
    String id = UUID.randomUUID().toString();
    Path file = PHOTOS_DIR.resolve(id + ".jpg");
    Files.write(file, bytes);
    createdFiles.add(file);
    Path preview = PHOTOS_DIR.resolve(id + "-preview.jpg");
    Files.write(preview, bytes);
    createdFiles.add(preview);
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes, preview_bytes, width, height, is_title, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)",
        id,
        editionId,
        userId,
        id + ".jpg",
        id + "-preview.jpg",
        bytes.length,
        bytes.length,
        100,
        100,
        Timestamps.format(clock.instant()));
    return id;
  }

  @Test
  void photoReencodingOverMaxBytesRejectedBeforeQuotaAndPreflight() throws Exception {
    // Random-noise JPEG re-encodes well over the 300 KiB cap (dimension is
    // within limits), so preparePhoto must reject it before any OFF call.
    String photoId = insertPhoto(editionId, aliceId, noisyJpegBytes(1024, 1024));
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content(
                    "{\"size\":\"330ml\",\"includePhoto\":true,\"photoId\":\""
                        + photoId
                        + "\",\"photoConsent\":true}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID"));
    assertThat(preflightPaths).isEmpty();
    assertThat(patchBodies).isEmpty();
    // Quota untouched: the full cost-2 budget still fits.
    for (int i = 0; i < 7; i++) {
      contribute(aliceCookie);
    }
    assertThat(patchBodies).hasSize(7);
  }

  private static byte[] jpegBytes() throws IOException {
    return jpegBytesOf(100, 100);
  }

  private static byte[] noisyJpegBytes(int width, int height) throws IOException {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    java.util.Random random = new java.util.Random(42L);
    for (int y = 0; y < height; y++) {
      for (int x = 0; x < width; x++) {
        image.setRGB(x, y, random.nextInt());
      }
    }
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "jpg", out);
    return out.toByteArray();
  }

  private static byte[] jpegBytesOf(int width, int height) throws IOException {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    image.getGraphics().setColor(Color.RED);
    image.getGraphics().fillRect(0, 0, width, height);
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "jpg", out);
    return out.toByteArray();
  }

  /** Inserts an APP1 segment right after the JPEG SOI marker. */
  private static byte[] insertApp1(byte[] jpeg, byte[] payload) {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    out.write(jpeg, 0, 2);
    out.write(0xFF);
    out.write(0xE1);
    int length = payload.length + 2;
    out.write((length >> 8) & 0xFF);
    out.write(length & 0xFF);
    out.write(payload, 0, payload.length);
    out.write(jpeg, 2, jpeg.length - 2);
    return out.toByteArray();
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-off-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-off-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
