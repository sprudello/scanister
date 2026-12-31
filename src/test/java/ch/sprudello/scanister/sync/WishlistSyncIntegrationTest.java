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
import ch.sprudello.scanister.auth.UserRepository;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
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

/** Focused round-trip tests for WISHLIST_ADD/REMOVE through the mutation sync API (E5-S3). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(WishlistSyncIntegrationTest.WishlistTestConfiguration.class)
class WishlistSyncIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class WishlistTestConfiguration {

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

    // Clear tables in FK-safe order.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM edition_merges");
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

    // Clear the user-insert change rows so each test starts with an empty change log.
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- 1. Round-trip: add through mutation, read through sync ---

  @Test
  void wishlistAddRoundTripThroughMutationAndSync() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    // Add the wish through the mutation API.
    String clientMutationId = UUID.randomUUID().toString();
    String addBody =
        mutationBody(clientMutationId, "WISHLIST_ADD", "{\"editionId\":\"" + editionId + "\"}");

    String first = postMutation(aliceCookie, addBody, "applied");
    assertThat((String) JsonPath.read(first, "$.result.editionId")).isEqualTo(editionId);

    // The wish appears in the sync response.
    Map<String, Object> snapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> wishlist = listOfMaps(snapshot.get("wishlist"));
    assertThat(wishlist).hasSize(1);
    assertThat(wishlist.get(0)).containsEntry("editionId", editionId);

    // Replay: same stored result, no duplicate row.
    String second = postMutation(aliceCookie, addBody, "replayed");
    assertThat((String) JsonPath.read(second, "$.result.editionId")).isEqualTo(editionId);

    Integer wishRows = countWishRows();
    assertThat(wishRows).isEqualTo(1);
  }

  // --- 2. Remove round-trip ---

  @Test
  void wishlistRemoveRoundTrip() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    postMutation(
        aliceCookie,
        mutationBody(
            UUID.randomUUID().toString(), "WISHLIST_ADD", "{\"editionId\":\"" + editionId + "\"}"),
        "applied");

    // Remove the wish.
    String removeBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "WISHLIST_REMOVE",
            "{\"editionId\":\"" + editionId + "\"}");
    String removeResult = postMutation(aliceCookie, removeBody, "applied");
    assertThat((Boolean) JsonPath.read(removeResult, "$.result.removed")).isEqualTo(true);

    // The wish is gone from sync.
    Map<String, Object> snapshot = getJson(aliceCookie, null);
    assertThat(listOfMaps(snapshot.get("wishlist"))).isEmpty();

    // Remove again: 200 with removed false, no error.
    String removeAgainBody =
        mutationBody(
            UUID.randomUUID().toString(),
            "WISHLIST_REMOVE",
            "{\"editionId\":\"" + editionId + "\"}");
    String removeAgainResult = postMutation(aliceCookie, removeAgainBody, "applied");
    assertThat((Boolean) JsonPath.read(removeAgainResult, "$.result.removed")).isEqualTo(false);

    assertThat(countWishRows()).isZero();
  }

  // --- 3. Idempotency: two different clientMutationIds for the same edition ---

  @Test
  void wishlistAddIdempotentAcrossDifferentClientMutationIds() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    postMutation(
        aliceCookie,
        mutationBody(
            UUID.randomUUID().toString(), "WISHLIST_ADD", "{\"editionId\":\"" + editionId + "\"}"),
        "applied");
    postMutation(
        aliceCookie,
        mutationBody(
            UUID.randomUUID().toString(), "WISHLIST_ADD", "{\"editionId\":\"" + editionId + "\"}"),
        "applied");

    // Still exactly one row.
    assertThat(countWishRows()).isEqualTo(1);
  }

  // --- 4. Privacy: Bob's wish does not appear in Alice's sync ---

  @Test
  void wishlistPrivacyBobDoesNotSeeAliceWishes() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    postMutation(
        aliceCookie,
        mutationBody(
            UUID.randomUUID().toString(), "WISHLIST_ADD", "{\"editionId\":\"" + editionId + "\"}"),
        "applied");

    // Bob's sync: empty wishlist.
    Map<String, Object> bobSnapshot = getJson(bobCookie, null);
    assertThat(listOfMaps(bobSnapshot.get("wishlist"))).isEmpty();

    // Alice's sync: one wish.
    Map<String, Object> aliceSnapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> aliceWishlist = listOfMaps(aliceSnapshot.get("wishlist"));
    assertThat(aliceWishlist).hasSize(1);
    assertThat(aliceWishlist.get(0)).containsEntry("editionId", editionId);
  }

  // --- 5. Alias canonical: wish on merged alias maps to canonical id ---

  @Test
  void wishlistAliasMapsToCanonicalId() throws Exception {
    String brandId = createBrandViaHttp(aliceCookie, "WL Alias Brand");
    String flavourId = createFlavourViaHttp(aliceCookie, brandId, "WL Alias Flavour");
    String sourceId = createEditionViaHttp(aliceCookie, flavourId, "WL Alias Source");
    String targetId = createEditionViaHttp(aliceCookie, flavourId, "WL Alias Target");

    // Alice wishes the source edition.
    postMutation(
        aliceCookie,
        mutationBody(
            UUID.randomUUID().toString(), "WISHLIST_ADD", "{\"editionId\":\"" + sourceId + "\"}"),
        "applied");

    // Merge source -> target.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // The wishlist item now reports the canonical (target) id.
    Map<String, Object> snapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> wishlist = listOfMaps(snapshot.get("wishlist"));
    assertThat(wishlist).hasSize(1);
    assertThat(wishlist.get(0)).containsEntry("editionId", targetId);
  }

  // --- 6. Empty delta still carries the full wishlist ---

  @Test
  void emptyDeltaCarriesFullWishlist() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);

    postMutation(
        aliceCookie,
        mutationBody(
            UUID.randomUUID().toString(), "WISHLIST_ADD", "{\"editionId\":\"" + editionId + "\"}"),
        "applied");

    // Catch-up cursor: no changes, but the wishlist is still present.
    long caughtUp = maxSeq();
    Map<String, Object> emptyDelta = getJson(aliceCookie, String.valueOf(caughtUp));
    assertThat(emptyDelta.get("fullReset")).isEqualTo(false);
    List<Map<String, Object>> wishlist = listOfMaps(emptyDelta.get("wishlist"));
    assertThat(wishlist).hasSize(1);
    assertThat(wishlist.get(0)).containsEntry("editionId", editionId);
  }

  // --- 7. client_mutations result stored correctly ---

  @Test
  void clientMutationsResultStoredForWishlistAdd() throws Exception {
    String editionId = createEditionViaHttp(aliceCookie);
    String clientMutationId = UUID.randomUUID().toString();

    postMutation(
        aliceCookie,
        mutationBody(clientMutationId, "WISHLIST_ADD", "{\"editionId\":\"" + editionId + "\"}"),
        "applied");

    // The idempotency row exists.
    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            Integer.class,
            aliceId,
            clientMutationId);
    assertThat(rows).isEqualTo(1);

    // The stored result contains the editionId.
    String resultJson =
        jdbcTemplate.queryForObject(
            "SELECT result_json FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            String.class,
            aliceId,
            clientMutationId);
    assertThat(resultJson).contains(editionId);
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

  private String mutationBody(String clientMutationId, String type, String payloadJson) {
    return "{\"clientMutationId\":\""
        + clientMutationId
        + "\","
        + "\"type\":\""
        + type
        + "\","
        + "\"payload\":"
        + payloadJson
        + "}";
  }

  private int countWishRows() {
    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM wishlist_items", Integer.class);
    return count != null ? count : 0;
  }

  private String createBrandViaHttp(Cookie cookie, String name) throws Exception {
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

  private String createFlavourViaHttp(Cookie cookie, String brandId, String name) throws Exception {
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

  private String createEditionViaHttp(Cookie cookie) throws Exception {
    return createEditionViaHttp(cookie, "");
  }

  private String createEditionViaHttp(Cookie cookie, String suffix) throws Exception {
    String brandId = createBrandViaHttp(cookie, "WL Edition Brand" + suffix);
    String flavourId = createFlavourViaHttp(cookie, brandId, "WL Edition Flavour" + suffix);
    return createEditionViaHttp(cookie, flavourId, "WL Edition" + suffix);
  }

  private String createEditionViaHttp(Cookie cookie, String flavourId, String name)
      throws Exception {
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
      return Files.createTempFile("scanister-wishlist-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
