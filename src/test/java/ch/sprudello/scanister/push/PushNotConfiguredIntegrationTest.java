package ch.sprudello.scanister.push;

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

/** Tests for push behavior when VAPID keys are not configured. */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost",
      "scanister.push.vapid-public-key=",
      "scanister.push.vapid-private-key="
    })
@Import(PushNotConfiguredIntegrationTest.ClockTestConfiguration.class)
class PushNotConfiguredIntegrationTest {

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
  @Autowired private AuthFilter authFilter;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private MutableClock clock;
  @Autowired private RateLimiter rateLimiter;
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
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");
    clock.set(START);
    rateLimiter.reset("auth:127.0.0.1");

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    String aliceToken = sessionService.createSession(aliceId);
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, aliceToken);
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void testSendReturnsNotConfiguredWhenVapidKeysBlank() throws Exception {
    mockMvc
        .perform(post("/api/push/test").cookie(aliceCookie))
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.error.code").value("PUSH_NOT_CONFIGURED"));
  }

  @Test
  void subscribeReturnsNotConfiguredWhenVapidKeysBlank() throws Exception {
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\"https://push.example.com/sub/1\","
                        + "\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}}"))
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.error.code").value("PUSH_NOT_CONFIGURED"));
  }

  @Test
  void pushConfigReportsDisabledWithNullPublicKey() throws Exception {
    mockMvc
        .perform(get("/api/push/config"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(get("/api/push/config").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.enabled").value(false))
        .andExpect(
            org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                .string(org.hamcrest.Matchers.containsString("\"publicKey\":null")));
  }

  @Test
  void vapidPublicKeyReturnsEmptyStringWhenNotConfigured() throws Exception {
    mockMvc
        .perform(get("/api/push/vapid-public-key").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.publicKey").value(""));
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-push-notconfigured-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
