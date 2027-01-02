package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.common.RequestBodyLimitFilter;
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

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(PublicBodyLimitIntegrationTest.ClockTestConfiguration.class)
class PublicBodyLimitIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class ClockTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  private MockMvc mockMvc;
  @Autowired private WebApplicationContext webApplicationContext;
  @Autowired private RequestLoggingFilter requestLoggingFilter;
  @Autowired private RequestBodyLimitFilter requestBodyLimitFilter;
  @Autowired private AuthFilter authFilter;
  @Autowired private UserRepository userRepository;
  @Autowired private SessionService sessionService;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private MutableClock clock;
  @Autowired private RateLimiter rateLimiter;

  @BeforeEach
  void setUp() {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, requestBodyLimitFilter, authFilter)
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
    rateLimiter.reset("auth:127.0.0.1");
    rateLimiter.reset("auth-options:127.0.0.1");
    rateLimiter.reset("invite:127.0.0.1");
    rateLimiter.reset("invite-accept:127.0.0.1");
    rateLimiter.reset("recovery:127.0.0.1");
    clock.set(START);
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void setupRejectsOversizedBodyWithoutCreatingState() throws Exception {
    mockMvc
        .perform(
            post("/api/auth/setup")
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.error.message").value("Request body too large"));

    assertThat(userRepository.countAll()).isZero();
    assertThat(challengeCount()).isZero();
    mockMvc
        .perform(get("/api/auth/status"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(false))
        .andExpect(jsonPath("$.setupRequired").value(true));
  }

  @Test
  void passkeyOptionsRejectsOversizedBodyWithoutCreatingChallenge() throws Exception {
    mockMvc
        .perform(
            post("/api/auth/passkeys/options")
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.error.message").value("Request body too large"));

    assertThat(challengeCount()).isZero();
  }

  @Test
  void passkeyCompleteRejectsOversizedBodyWithoutCreatingChallenge() throws Exception {
    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.error.message").value("Request body too large"));

    assertThat(challengeCount()).isZero();
    assertThat(userRepository.countAll()).isZero();
  }

  @Test
  void inviteAcceptRejectsOversizedBodyWithoutCreatingChallenge() throws Exception {
    mockMvc
        .perform(
            post("/invite/sometoken/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.error.message").value("Request body too large"));

    assertThat(challengeCount()).isZero();
  }

  @Test
  void recoveryCompleteRejectsOversizedBodyWithoutCreatingState() throws Exception {
    mockMvc
        .perform(
            post("/recover/sometoken/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.error.message").value("Request body too large"));

    assertThat(challengeCount()).isZero();
    assertThat(userRepository.countAll()).isZero();
  }

  @Test
  void pushPreferencesRejectsOversizedBodyWithoutChangingPreferences() throws Exception {
    String bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    Cookie cookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(bobId));

    mockMvc
        .perform(
            patch("/api/push/preferences")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"))
        .andExpect(jsonPath("$.error.message").value("Request body too large"));

    mockMvc
        .perform(get("/api/push/preferences").cookie(cookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discoveries").value(false))
        .andExpect(jsonPath("$.finds").value(false))
        .andExpect(jsonPath("$.achievements").value(false))
        .andExpect(jsonPath("$.ranking").value(false));
  }

  @Test
  void unauthenticatedOversizedProtectedRequestReturnsUnauthenticated() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  @Test
  void memberOversizedAdminWipeReturnsAdminRequired() throws Exception {
    String bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    Cookie cookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(bobId));

    mockMvc
        .perform(
            post("/api/admin/wipe")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(oversizedBody()))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));
  }

  @Test
  void setupAcceptsSmallValidBody() throws Exception {
    mockMvc
        .perform(
            post("/api/auth/setup")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"Alice\"}"))
        .andExpect(status().isOk());
  }

  private int challengeCount() {
    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM webauthn_challenges", Integer.class);
    return count == null ? 0 : count;
  }

  private static String oversizedBody() {
    return "{\"displayName\":\"" + "x".repeat(150_000) + "\"}";
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-public-body-limit-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
