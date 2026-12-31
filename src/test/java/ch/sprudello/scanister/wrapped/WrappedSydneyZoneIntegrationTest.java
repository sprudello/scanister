package ch.sprudello.scanister.wrapped;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/**
 * Yearly Wrapped year boundaries in a non-default group time zone (Australia/Sydney, AEDT in
 * January) to prove DST-aware {@code ZoneId} handling outside Europe/Zurich.
 */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost",
      "scanister.group-time-zone=Australia/Sydney"
    })
@Import(WrappedSydneyZoneIntegrationTest.SydneyTestConfiguration.class)
class WrappedSydneyZoneIntegrationTest {

  private static final Instant START = Instant.parse("2026-06-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class SydneyTestConfiguration {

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
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM wrapped_snapshots");
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM user_achievements");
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
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");

    clock.set(START);
    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(aliceId));
    jdbcTemplate.update("DELETE FROM sync_changes");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void sydneyAedtYearBoundaryFinds() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertEdition("e2", "f1", "Edition Two", "SPECIAL");
    // 2024-12-31T12:59:59Z = 23:59:59 AEDT on 31 Dec 2024.
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2024-12-31T12:59:59Z"));
    // 2024-12-31T13:00:00Z = 00:00 AEDT on 1 Jan 2025.
    insertFind(
        "find2",
        "e2",
        aliceId,
        insertPhoto("p2", "e2", aliceId),
        Instant.parse("2024-12-31T13:00:00Z"));

    mockMvc
        .perform(get("/api/wrapped/2024").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.cansOwned").value(1))
        .andExpect(jsonPath("$.discoveries").value(1));
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.cansOwned").value(2))
        .andExpect(jsonPath("$.discoveries").value(1));
  }

  @Test
  void currentYearIsEvaluatedInGroupZone() throws Exception {
    // 2025-12-31T15:00:00Z is 2026-01-01 02:00 AEDT in Sydney (UTC+11), so 2025 is
    // completed there, while UTC and Europe/Zurich are still on 31 Dec 2025. This
    // instant is well away from any DST transition.
    clock.set(Instant.parse("2025-12-31T15:00:00Z"));
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.year").value(2025));
    mockMvc
        .perform(get("/api/wrapped/2026").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  private void insertBrand(String id, String name) {
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        name,
        name.toLowerCase(),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
  }

  private void insertFlavour(String id, String brandId, String name) {
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        brandId,
        name,
        name.toLowerCase(),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
  }

  private void insertEdition(String id, String flavourId, String name, String type) {
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, edition_type, name, normalized_name, source,"
            + " created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        flavourId,
        type,
        name,
        name.toLowerCase(),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
  }

  private String insertPhoto(String id, String editionId, String userId) {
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

  private void insertFind(
      String id, String editionId, String userId, String photoId, Instant effective) {
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, place_text, place_country, discovery_bonus,"
            + " created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, NULL, NULL, 0, ?)",
        id,
        editionId,
        userId,
        photoId,
        Timestamps.format(effective),
        Timestamps.format(effective),
        Timestamps.format(effective));
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-wrapped-sydney-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-wrapped-sydney-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
