package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
import com.webauthn4j.data.PublicKeyCredentialRequestOptions;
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
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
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
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(AuthFlowIntegrationTest.ClockTestConfiguration.class)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class AuthFlowIntegrationTest {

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
  @Order(1)
  void statusShowsSetupRequiredBeforeSetup() throws Exception {
    mockMvc
        .perform(get("/api/auth/status"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(false))
        .andExpect(jsonPath("$.setupRequired").value(true))
        .andExpect(jsonPath("$.user").doesNotExist());
  }

  @Test
  @Order(2)
  void setupCreatesAdminPasskeyAndSession() throws Exception {
    mockMvc
        .perform(get("/api/auth/status"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.setupRequired").value(true));

    MvcResult setupResult =
        mockMvc
            .perform(
                post("/api/auth/setup")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Alice\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.publicKey.challenge").isNotEmpty())
            .andExpect(jsonPath("$.publicKey.rp.id").value("localhost"))
            .andExpect(jsonPath("$.publicKey.user.displayName").value("Alice"))
            .andReturn();

    String setupJson = setupResult.getResponse().getContentAsString();
    String publicKey = toPublicKeyJson(setupJson);
    PublicKeyCredentialCreationOptions options =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialCreationOptions.class);

    ClientPlatform client = newClient(new NoneAttestationAuthenticator());
    PublicKeyCredential<AuthenticatorAttestationResponse, RegistrationExtensionClientOutput> cred =
        client.create(options);
    String credentialJson = CredentialJson.registration(cred);

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + credentialJson + ",\"displayName\":\"Alice\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated").value(true))
            .andExpect(jsonPath("$.user.displayName").value("Alice"))
            .andExpect(jsonPath("$.user.role").value("ADMIN"))
            .andReturn();

    String setCookie = completeResult.getResponse().getHeader("Set-Cookie");
    assertThat(setCookie).contains("scanister_session=");
    assertThat(setCookie).contains("HttpOnly");
    assertThat(setCookie).contains("SameSite=Lax");
    assertThat(setCookie).doesNotContain("Secure");

    String token = sessionToken(setCookie);
    mockMvc
        .perform(get("/api/auth/status").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(true))
        .andExpect(jsonPath("$.setupRequired").value(false));

    mockMvc
        .perform(get("/api/auth/me").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Alice"))
        .andExpect(jsonPath("$.role").value("ADMIN"));

    Integer userCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM users", Integer.class);
    assertThat(userCount).isEqualTo(1);
    String role = jdbcTemplate.queryForObject("SELECT role FROM users", String.class);
    assertThat(role).isEqualTo("ADMIN");

    Integer passkeyCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM passkeys", Integer.class);
    assertThat(passkeyCount).isEqualTo(1);
    String storedPublicKey =
        jdbcTemplate.queryForObject("SELECT public_key FROM passkeys", String.class);
    assertThat(storedPublicKey).isNotEmpty();

    String consumedAt =
        jdbcTemplate.queryForObject(
            "SELECT consumed_at FROM webauthn_challenges WHERE kind = 'REGISTRATION'",
            String.class);
    assertThat(consumedAt).isNotNull();
  }

  @Test
  @Order(3)
  void secondSetupIsRejected() throws Exception {
    setupAlice();

    mockMvc
        .perform(
            post("/api/auth/setup")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"Bob\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("SETUP_COMPLETE"));
  }

  @Test
  @Order(4)
  void loginWithPasskeyCreatesSessionAndLogoutRevokes() throws Exception {
    setupAlice();

    String optionsJson = authenticationOptionsJson();
    String publicKey = toPublicKeyJson(optionsJson);
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialRequestOptions.class);

    ClientPlatform client = aliceClient();
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = client.get(requestOptions);
    String credentialJson = CredentialJson.assertion(assertion);

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + credentialJson + "}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated").value(true))
            .andReturn();

    String token = sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));

    mockMvc
        .perform(get("/api/auth/me").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Alice"));

    MvcResult logoutResult =
        mockMvc
            .perform(post("/api/auth/logout").cookie(sessionCookie(token)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.ok").value(true))
            .andReturn();

    String clearCookie = logoutResult.getResponse().getHeader("Set-Cookie");
    assertThat(clearCookie).contains("scanister_session=");
    assertThat(clearCookie).contains("Max-Age=0");

    mockMvc
        .perform(get("/api/auth/me").cookie(sessionCookie(token)))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    // Bearer token is accepted for the same session.
    MvcResult loginAgain = authenticationOptionsRequest();
    String secondPublicKey = toPublicKeyJson(loginAgain.getResponse().getContentAsString());
    PublicKeyCredentialRequestOptions secondOptions =
        CONVERTER
            .getJsonMapper()
            .readValue(secondPublicKey, PublicKeyCredentialRequestOptions.class);
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        secondAssertion = client.get(secondOptions);
    MvcResult bearerLogin =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + CredentialJson.assertion(secondAssertion) + "}"))
            .andExpect(status().isOk())
            .andReturn();
    String bearerToken = sessionToken(bearerLogin.getResponse().getHeader("Set-Cookie"));

    mockMvc
        .perform(get("/api/auth/me").header("Authorization", "Bearer " + bearerToken))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Alice"));
  }

  @Test
  @Order(5)
  void expiredSessionIsRejected() throws Exception {
    String token = setupAlice();

    clock.advance(Duration.ofHours(721));

    mockMvc
        .perform(get("/api/auth/me").cookie(sessionCookie(token)))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  @Test
  @Order(6)
  void disabledUserCannotLogin() throws Exception {
    setupAlice();

    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE display_name = 'Alice'",
        Timestamps.format(clock.instant()));

    String optionsJson = authenticationOptionsJson();
    String publicKey = toPublicKeyJson(optionsJson);
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialRequestOptions.class);
    ClientPlatform client = aliceClient();
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = client.get(requestOptions);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(assertion) + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
  }

  @Test
  @Order(7)
  void replayedAssertionIsRejected() throws Exception {
    setupAlice();

    String optionsJson = authenticationOptionsJson();
    String publicKey = toPublicKeyJson(optionsJson);
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialRequestOptions.class);
    ClientPlatform client = aliceClient();
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = client.get(requestOptions);
    String credentialJson = CredentialJson.assertion(assertion);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + credentialJson + "}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(true));

    // Same assertion body replayed: the challenge was consumed, so it must fail.
    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + credentialJson + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
  }

  @Test
  @Order(8)
  void expiredChallengeIsRejected() throws Exception {
    setupAlice();

    String optionsJson = authenticationOptionsJson();
    String publicKey = toPublicKeyJson(optionsJson);
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialRequestOptions.class);

    clock.advance(Duration.ofMinutes(6));

    ClientPlatform client = aliceClient();
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = client.get(requestOptions);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(assertion) + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
  }

  @Test
  @Order(9)
  void counterResetOrReplayIsRejected() throws Exception {
    setupAlice();

    String optionsJson = authenticationOptionsJson();
    String publicKey = toPublicKeyJson(optionsJson);
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialRequestOptions.class);
    ClientPlatform client = aliceClient();
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        firstAssertion = client.get(requestOptions);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(firstAssertion) + "}"))
        .andExpect(status().isOk());

    // Simulate a counter reset on the server side; the next assertion counter is lower.
    jdbcTemplate.update("UPDATE passkeys SET sign_count = 100");

    String secondOptionsJson = authenticationOptionsJson();
    String secondPublicKey = toPublicKeyJson(secondOptionsJson);
    PublicKeyCredentialRequestOptions secondOptions =
        CONVERTER
            .getJsonMapper()
            .readValue(secondPublicKey, PublicKeyCredentialRequestOptions.class);
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        secondAssertion = client.get(secondOptions);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(secondAssertion) + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
  }

  @Test
  @Order(10)
  void unknownCredentialReturnsGenericFailure() throws Exception {
    setupAlice();

    String optionsJson = authenticationOptionsJson();
    String challenge = JsonPath.read(optionsJson, "$.publicKey.challenge");

    // Build a structurally valid assertion with an unregistered credential id.
    String unknownCredential = unknownCredentialJson(challenge);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + unknownCredential + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
  }

  @Test
  @Order(11)
  @ExtendWith(OutputCaptureExtension.class)
  void logsDoNotContainTokensOrChallenges(CapturedOutput output) throws Exception {
    aliceAuthenticator = new NoneAttestationAuthenticator();
    String setupJson = setupOptionsJson("{\"displayName\":\"Alice\"}");
    String registrationChallenge = JsonPath.read(setupJson, "$.publicKey.challenge");

    String publicKey = toPublicKeyJson(setupJson);
    PublicKeyCredentialCreationOptions options =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialCreationOptions.class);
    ClientPlatform client = newClient(aliceAuthenticator);
    PublicKeyCredential<AuthenticatorAttestationResponse, RegistrationExtensionClientOutput> cred =
        client.create(options);

    MvcResult completeResult =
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
    String token = sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));

    String authOptionsJson = authenticationOptionsJson();
    String authChallenge = JsonPath.read(authOptionsJson, "$.publicKey.challenge");
    String authPublicKey = toPublicKeyJson(authOptionsJson);
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER.getJsonMapper().readValue(authPublicKey, PublicKeyCredentialRequestOptions.class);
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = aliceClient().get(requestOptions);
    String credentialId = assertion.getId();

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(assertion) + "}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(post("/api/auth/logout").cookie(sessionCookie(token)))
        .andExpect(status().isOk());

    String captured = output.getAll();
    assertThat(captured).doesNotContain(token);
    assertThat(captured).doesNotContain(registrationChallenge);
    assertThat(captured).doesNotContain(authChallenge);
    assertThat(captured).doesNotContain(credentialId);
    assertThat(captured).contains("correlation_id=");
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

  private String setupOptionsJson(String body) throws Exception {
    MvcResult result =
        mockMvc
            .perform(post("/api/auth/setup").contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getContentAsString();
  }

  /** Runs full setup and returns the session token. */
  private String setupAlice() throws Exception {
    aliceAuthenticator = new NoneAttestationAuthenticator();
    String setupJson = setupOptionsJson("{\"displayName\":\"Alice\"}");
    String publicKey = toPublicKeyJson(setupJson);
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

  private MvcResult authenticationOptionsRequest() throws Exception {
    return mockMvc
        .perform(
            post("/api/auth/passkeys/options")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"purpose\":\"authentication\"}"))
        .andExpect(status().isOk())
        .andReturn();
  }

  private String authenticationOptionsJson() throws Exception {
    return authenticationOptionsRequest().getResponse().getContentAsString();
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
