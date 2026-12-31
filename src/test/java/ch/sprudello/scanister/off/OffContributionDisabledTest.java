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
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** E10-S1: without OFF write credentials the feature is disabled and makes no external call. */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost",
      "scanister.off.write-user-id=",
      "scanister.off.write-password="
    })
@Import(OffContributionDisabledTest.DisabledTestConfiguration.class)
class OffContributionDisabledTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class DisabledTestConfiguration {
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

  private Cookie aliceCookie;
  private String editionId;

  @BeforeEach
  void setUp() {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");
    clock.set(START);
    String aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(aliceId));
    String brandId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, 'Red Bull', 'red bull', 'OURS', ?, ?, ?)",
        brandId,
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    String flavourId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, 'Original', 'original', 'OURS', ?, ?, ?)",
        flavourId,
        brandId,
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    editionId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, 'Original 330ml', 'original 330ml', 'OURS', ?, ?, ?)",
        editionId,
        flavourId,
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, flavour_id, edition_id, source, created_by, created_at) VALUES (?, '4006381333931', ?, NULL, 'OURS', ?, ?)",
        UUID.randomUUID().toString(),
        flavourId,
        aliceId,
        Timestamps.format(clock.instant()));
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void getReportsDisabledWithoutExternalCall() throws Exception {
    mockMvc
        .perform(
            get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.enabled").value(false))
        .andExpect(jsonPath("$.eligible").value(false))
        .andExpect(jsonPath("$.reason").value("disabled"));
  }

  @Test
  void postReportsDisabled() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionId + "/off-contribution")
                .cookie(aliceCookie)
                .contentType("application/json")
                .content("{\"size\":\"330ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("disabled"));
  }

  @Test
  void repeatedDisabledCallsConsumeNoRateLimitQuota() throws Exception {
    for (int i = 0; i < 20; i++) {
      mockMvc
          .perform(
              get("/api/catalog/editions/" + editionId + "/off-contribution").cookie(aliceCookie))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.reason").value("disabled"));
      mockMvc
          .perform(
              post("/api/catalog/editions/" + editionId + "/off-contribution")
                  .cookie(aliceCookie)
                  .contentType("application/json")
                  .content("{\"size\":\"330ml\"}"))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.status").value("disabled"));
    }
    // The full 15/min budget for this IP is still available.
    assertThat(rateLimiter.tryAcquire("off-contribution:127.0.0.1", 15, 60, 15)).isTrue();
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-off-disabled-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
