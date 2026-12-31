package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import com.jayway.jsonpath.JsonPath;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.data.AuthenticatorAssertionResponse;
import com.webauthn4j.data.AuthenticatorAttestationResponse;
import com.webauthn4j.data.PublicKeyCredential;
import com.webauthn4j.data.PublicKeyCredentialCreationOptions;
import com.webauthn4j.data.client.Origin;
import com.webauthn4j.data.extension.client.AuthenticationExtensionClientOutput;
import com.webauthn4j.data.extension.client.RegistrationExtensionClientOutput;
import com.webauthn4j.test.authenticator.webauthn.NoneAttestationAuthenticator;
import com.webauthn4j.test.authenticator.webauthn.WebAuthnAuthenticatorAdaptor;
import com.webauthn4j.test.client.ClientPlatform;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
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

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost",
      "scanister.auth.rate-limit-max-failures=2",
      "scanister.auth.rate-limit-window-seconds=300"
    })
@Import(RateLimitIntegrationTest.ClockTestConfiguration.class)
class RateLimitIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final ObjectConverter CONVERTER = new ObjectConverter();
  private static final Origin ORIGIN = new Origin("http://localhost:24751");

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
  private NoneAttestationAuthenticator aliceAuthenticator;

  @BeforeEach
  void resetDatabase() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");
    rateLimiter.reset("auth:127.0.0.1");
    clock.set(START);
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void repeatedFailuresTriggerRateLimitAndWindowExpires() throws Exception {
    setupAlice();

    // Get one challenge before the loop; unknown credentials don't consume it.
    String optionsJson = authenticationOptionsJson();
    String challenge = JsonPath.read(optionsJson, "$.publicKey.challenge");

    // Two failed authentications with an unregistered credential id.
    for (int i = 0; i < 2; i++) {
      mockMvc
          .perform(unknownCredentialComplete(challenge))
          .andExpect(status().isUnauthorized())
          .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
    }

    // Third attempt is rate limited.
    MvcResult limited = mockMvc.perform(unknownCredentialComplete(challenge)).andReturn();
    assertThat(limited.getResponse().getStatus()).isEqualTo(429);
    assertThat(limited.getResponse().getHeader("Retry-After")).isNotNull();
    String errorCode = JsonPath.read(limited.getResponse().getContentAsString(), "$.error.code");
    assertThat(errorCode).isEqualTo("RATE_LIMITED");

    // After the window passes, requests are allowed again.
    clock.advance(Duration.ofSeconds(301));

    // Get a fresh challenge after the window expires.
    String newOptionsJson = authenticationOptionsJson();
    String newChallenge = JsonPath.read(newOptionsJson, "$.publicKey.challenge");

    mockMvc
        .perform(unknownCredentialComplete(newChallenge))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
  }

  @Test
  void successfulLoginResetsRateLimit() throws Exception {
    setupAlice();

    // One failure with unknown credential (expect 401).
    String optionsJson = authenticationOptionsJson();
    String challenge = JsonPath.read(optionsJson, "$.publicKey.challenge");

    mockMvc
        .perform(unknownCredentialComplete(challenge))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));

    // Successful login with aliceClient (expect 200). This should reset the limiter.
    String loginOptionsJson = authenticationOptionsJson();
    String loginPublicKey = toPublicKeyJson(loginOptionsJson);
    com.webauthn4j.data.PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER
            .getJsonMapper()
            .readValue(loginPublicKey, com.webauthn4j.data.PublicKeyCredentialRequestOptions.class);
    ClientPlatform client = aliceClient();
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = client.get(requestOptions);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(assertion) + "}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(true));

    // After successful login, the limiter is reset. Two failures should not trigger rate limit.
    String freshOptionsJson = authenticationOptionsJson();
    String freshChallenge = JsonPath.read(freshOptionsJson, "$.publicKey.challenge");

    mockMvc
        .perform(unknownCredentialComplete(freshChallenge))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));

    mockMvc
        .perform(unknownCredentialComplete(freshChallenge))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));

    // Third failure (same challenge) should now be rate limited (429).
    MvcResult limited = mockMvc.perform(unknownCredentialComplete(freshChallenge)).andReturn();
    assertThat(limited.getResponse().getStatus()).isEqualTo(429);
    String errorCode = JsonPath.read(limited.getResponse().getContentAsString(), "$.error.code");
    assertThat(errorCode).isEqualTo("RATE_LIMITED");
  }

  // --- helpers ---

  private static String toPublicKeyJson(String optionsJson) {
    Object publicKey = JsonPath.read(optionsJson, "$.publicKey");
    return CONVERTER.getJsonMapper().writeValueAsString(publicKey);
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-auth-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private ClientPlatform newClient(NoneAttestationAuthenticator authenticator) {
    WebAuthnAuthenticatorAdaptor adaptor = new WebAuthnAuthenticatorAdaptor(authenticator);
    return new ClientPlatform(ORIGIN, adaptor);
  }

  private ClientPlatform aliceClient() {
    return newClient(aliceAuthenticator);
  }

  private Cookie sessionCookie(String token) {
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  private static String sessionToken(String setCookieHeader) {
    assertThat(setCookieHeader).isNotNull();
    String prefix = SessionService.COOKIE_NAME + "=";
    int start = setCookieHeader.indexOf(prefix);
    assertThat(start).isNotNegative();
    int end = setCookieHeader.indexOf(';', start);
    return end == -1
        ? setCookieHeader.substring(start + prefix.length())
        : setCookieHeader.substring(start + prefix.length(), end);
  }

  /** Runs full setup and returns the session token. */
  private String setupAlice() throws Exception {
    aliceAuthenticator = new NoneAttestationAuthenticator();
    MvcResult setupResult =
        mockMvc
            .perform(
                post("/api/auth/setup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Alice\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String publicKey = toPublicKeyJson(setupResult.getResponse().getContentAsString());
    PublicKeyCredentialCreationOptions options =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialCreationOptions.class);

    ClientPlatform client = newClient(aliceAuthenticator);
    PublicKeyCredential<AuthenticatorAttestationResponse, RegistrationExtensionClientOutput> cred =
        client.create(options);

    MvcResult result =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"credential\":"
                            + CredentialJson.registration(cred)
                            + ",\"displayName\":\"Alice\"}"))
            .andExpect(status().isOk())
            .andReturn();
    return sessionToken(result.getResponse().getHeader("Set-Cookie"));
  }

  private String authenticationOptionsJson() throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                post("/api/auth/passkeys/options")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"purpose\":\"authentication\"}"))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getContentAsString();
  }

  private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder
      unknownCredentialComplete(String challenge) {
    String unknownCredential = unknownCredentialJson(challenge);
    return post("/api/auth/passkeys/complete")
        .contentType(MediaType.APPLICATION_JSON)
        .content("{\"credential\":" + unknownCredential + "}");
  }

  private String unknownCredentialJson(String challenge) {
    String clientData =
        "{\"type\":\"webauthn.get\",\"challenge\":\""
            + challenge
            + "\",\"origin\":\"http://localhost:24751\",\"crossOrigin\":false}";
    String clientDataB64 =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(clientData.getBytes(StandardCharsets.UTF_8));
    String authDataB64 = Base64.getUrlEncoder().withoutPadding().encodeToString(new byte[37]);
    String signatureB64 = Base64.getUrlEncoder().withoutPadding().encodeToString(new byte[64]);
    String unknownId = Base64.getUrlEncoder().withoutPadding().encodeToString(new byte[32]);
    return "{\"id\":\""
        + unknownId
        + "\",\"rawId\":\""
        + unknownId
        + "\",\"type\":\"public-key\",\"response\":{\"clientDataJSON\":\""
        + clientDataB64
        + "\",\"authenticatorData\":\""
        + authDataB64
        + "\",\"signature\":\""
        + signatureB64
        + "\"},\"clientExtensionResults\":{}}";
  }
}
