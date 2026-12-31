package ch.sprudello.scanister.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for GET/PATCH /api/push/preferences (E7-S4). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost",
      "scanister.push.vapid-public-key=test-public-key",
      "scanister.push.vapid-private-key=test-private-key",
      "scanister.push.vapid-subject=mailto:test@example.com"
    })
@Import(PushPreferencesIntegrationTest.PushPreferencesTestConfiguration.class)
class PushPreferencesIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class PushPreferencesTestConfiguration {

    @Bean
    @Primary
    PushTransport fakePushTransport() {
      return (endpoint, p256dh, auth, payload) -> new PushTransport.DeliveryResult(201);
    }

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
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM feed_events");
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
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(aliceId));
    bobCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(bobId));
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void preferencesRequireAuth() throws Exception {
    mockMvc
        .perform(get("/api/push/preferences"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"finds\":true}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void getDefaultsAllFalseWithoutCreatingRow() throws Exception {
    String body =
        mockMvc
            .perform(get("/api/push/preferences").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andExpect(jsonPath("$.discoveries").value(false))
            .andExpect(jsonPath("$.finds").value(false))
            .andExpect(jsonPath("$.achievements").value(false))
            .andExpect(jsonPath("$.ranking").value(false))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(body).doesNotContain("lastNotifiedAt");
    assertThat(body).doesNotContain("last_notified_at");
    assertThat(preferenceRowCount()).isZero();
  }

  @Test
  void patchPartialUpdatePreservesUnspecifiedAndPersists() throws Exception {
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"discoveries\":true,\"ranking\":true}"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.discoveries").value(true))
        .andExpect(jsonPath("$.finds").value(false))
        .andExpect(jsonPath("$.achievements").value(false))
        .andExpect(jsonPath("$.ranking").value(true));

    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"finds\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discoveries").value(true))
        .andExpect(jsonPath("$.finds").value(true))
        .andExpect(jsonPath("$.ranking").value(true));

    mockMvc
        .perform(get("/api/push/preferences").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discoveries").value(true))
        .andExpect(jsonPath("$.finds").value(true))
        .andExpect(jsonPath("$.achievements").value(false))
        .andExpect(jsonPath("$.ranking").value(true));

    // Bob is unaffected.
    mockMvc
        .perform(get("/api/push/preferences").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discoveries").value(false))
        .andExpect(jsonPath("$.finds").value(false));
  }

  @Test
  void patchEmptyObjectIsNoOpWithoutCreatingRow() throws Exception {
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discoveries").value(false))
        .andExpect(jsonPath("$.finds").value(false));
    assertThat(preferenceRowCount()).isZero();
  }

  @Test
  void patchBlankMissingMalformedAndNonObjectBodiesAreInvalidRequest() throws Exception {
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("   "))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(patch("/api/push/preferences").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{not json"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("[true]"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("\"finds\""))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  @Test
  void patchKnownKeyWithWrongTypeIsValidationError() throws Exception {
    for (String bad : new String[] {"null", "\"yes\"", "1", "[true]", "{\"x\":true}"}) {
      mockMvc
          .perform(
              patch("/api/push/preferences")
                  .cookie(aliceCookie)
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"finds\":" + bad + "}"))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }
    assertThat(preferenceRowCount()).isZero();
  }

  @Test
  void patchUnknownKeysAreIgnoredEvenWithInvalidValues() throws Exception {
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"unknown\":123,\"other\":null,\"finds\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.finds").value(true))
        .andExpect(jsonPath("$.discoveries").value(false));
  }

  @Test
  void patchCanTurnAllCategoriesOffAgain() throws Exception {
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"discoveries\":true,\"finds\":true,\"achievements\":true,\"ranking\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ranking").value(true));
    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"discoveries\":false,\"finds\":false,\"achievements\":false,\"ranking\":false}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discoveries").value(false))
        .andExpect(jsonPath("$.finds").value(false))
        .andExpect(jsonPath("$.achievements").value(false))
        .andExpect(jsonPath("$.ranking").value(false));
  }

  private int preferenceRowCount() {
    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM notification_preferences", Integer.class);
    return count == null ? 0 : count;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-push-prefs-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
