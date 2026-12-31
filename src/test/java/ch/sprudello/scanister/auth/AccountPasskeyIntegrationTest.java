package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import com.jayway.jsonpath.JsonPath;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.data.AuthenticatorAttestationResponse;
import com.webauthn4j.data.PublicKeyCredential;
import com.webauthn4j.data.PublicKeyCredentialCreationOptions;
import com.webauthn4j.data.client.Origin;
import com.webauthn4j.data.extension.client.RegistrationExtensionClientOutput;
import com.webauthn4j.test.authenticator.webauthn.NoneAttestationAuthenticator;
import com.webauthn4j.test.authenticator.webauthn.WebAuthnAuthenticatorAdaptor;
import com.webauthn4j.test.client.ClientPlatform;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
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

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(AccountPasskeyIntegrationTest.ClockTestConfiguration.class)
class AccountPasskeyIntegrationTest {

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
    clock.set(START);
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void setupPasskeyIsListedWithDefaultLabel() throws Exception {
    String token = setupAlice();

    mockMvc
        .perform(get("/api/account/passkeys").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].label").value("Passkey"))
        .andExpect(jsonPath("$[0].id").isNotEmpty())
        .andExpect(jsonPath("$[0].createdAt").isNotEmpty())
        .andExpect(jsonPath("$[0].lastUsedAt").doesNotExist());
  }

  @Test
  void secondPasskeyCanBeRegisteredWithLabel() throws Exception {
    String token = setupAlice();

    MvcResult optionsResult =
        mockMvc
            .perform(post("/api/account/passkeys/options").cookie(sessionCookie(token)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.publicKey.excludeCredentials.length()").value(1))
            .andReturn();

    String publicKey = toPublicKeyJson(optionsResult.getResponse().getContentAsString());
    PublicKeyCredentialCreationOptions options =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialCreationOptions.class);

    ClientPlatform client = newClient(new NoneAttestationAuthenticator());
    PublicKeyCredential<AuthenticatorAttestationResponse, RegistrationExtensionClientOutput> cred =
        client.create(options);

    mockMvc
        .perform(
            post("/api/account/passkeys/complete")
                .cookie(sessionCookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"credential\":"
                        + CredentialJson.registration(cred)
                        + ",\"label\":\"Work laptop\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").isNotEmpty())
        .andExpect(jsonPath("$.label").value("Work laptop"))
        .andExpect(jsonPath("$.createdAt").isNotEmpty());

    mockMvc
        .perform(get("/api/account/passkeys").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2));
  }

  @Test
  void labelCanBeRenamed() throws Exception {
    String token = setupAlice();
    String passkeyId = firstPasskeyId(token);

    mockMvc
        .perform(
            patch("/api/account/passkeys/" + passkeyId)
                .cookie(sessionCookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"label\":\"Renamed\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.label").value("Renamed"));

    mockMvc
        .perform(get("/api/account/passkeys").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].label").value("Renamed"));
  }

  @Test
  void passkeyCanBeDeleted() throws Exception {
    String token = setupAlice();
    String passkeyId = firstPasskeyId(token);

    // Deleting the sole passkey is refused.
    mockMvc
        .perform(delete("/api/account/passkeys/" + passkeyId).cookie(sessionCookie(token)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("LAST_PASSKEY"));

    mockMvc
        .perform(get("/api/account/passkeys").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1));

    // Register a second passkey, then the first one can be deleted.
    registerPasskey(token, "Work laptop");

    mockMvc
        .perform(delete("/api/account/passkeys/" + passkeyId).cookie(sessionCookie(token)))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/api/account/passkeys").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1));
  }

  @Test
  void ownershipIsolationAndUnauthenticatedAccess() throws Exception {
    String aliceToken = setupAlice();
    String alicePasskeyId = firstPasskeyId(aliceToken);

    // Create a second user and session directly.
    String bobId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO users (id, display_name, role, created_at) VALUES (?, ?, ?, ?)",
        bobId,
        "Bob",
        "MEMBER",
        Timestamps.format(clock.instant()));
    String bobToken = "bob-raw-token";
    jdbcTemplate.update(
        "INSERT INTO user_sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        bobId,
        Crypto.hashToken(bobToken),
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant().plus(Duration.ofHours(720))));

    // Bob cannot see or modify Alice's passkey.
    mockMvc
        .perform(
            patch("/api/account/passkeys/" + alicePasskeyId)
                .cookie(sessionCookie(bobToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"label\":\"Hijacked\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PASSKEY_NOT_FOUND"));

    mockMvc
        .perform(delete("/api/account/passkeys/" + alicePasskeyId).cookie(sessionCookie(bobToken)))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PASSKEY_NOT_FOUND"));

    mockMvc
        .perform(get("/api/account/passkeys").cookie(sessionCookie(bobToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));

    // Bob deleting a nonexistent passkey id returns 404.
    mockMvc
        .perform(delete("/api/account/passkeys/nonexistent-id").cookie(sessionCookie(bobToken)))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PASSKEY_NOT_FOUND"));

    // Unauthenticated access is rejected.
    mockMvc
        .perform(get("/api/account/passkeys"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(post("/api/account/passkeys/options"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  @Test
  void solePasskeyCannotBeDeleted() throws Exception {
    String token = setupAlice();
    String passkeyId = firstPasskeyId(token);

    mockMvc
        .perform(delete("/api/account/passkeys/" + passkeyId).cookie(sessionCookie(token)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("LAST_PASSKEY"));

    mockMvc
        .perform(get("/api/account/passkeys").cookie(sessionCookie(token)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1));
  }

  @Test
  void invalidLabelIsRejected() throws Exception {
    String token = setupAlice();
    String passkeyId = firstPasskeyId(token);

    mockMvc
        .perform(
            patch("/api/account/passkeys/" + passkeyId)
                .cookie(sessionCookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"label\":\"\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    String longLabel = "x".repeat(101);
    mockMvc
        .perform(
            patch("/api/account/passkeys/" + passkeyId)
                .cookie(sessionCookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"label\":\"" + longLabel + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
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

    ClientPlatform client = newClient(new NoneAttestationAuthenticator());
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

  /** Registers a second passkey for the user with the given label. */
  private void registerPasskey(String token, String label) throws Exception {
    MvcResult optionsResult =
        mockMvc
            .perform(post("/api/account/passkeys/options").cookie(sessionCookie(token)))
            .andExpect(status().isOk())
            .andReturn();

    String publicKey = toPublicKeyJson(optionsResult.getResponse().getContentAsString());
    PublicKeyCredentialCreationOptions options =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialCreationOptions.class);

    ClientPlatform client = newClient(new NoneAttestationAuthenticator());
    PublicKeyCredential<AuthenticatorAttestationResponse, RegistrationExtensionClientOutput> cred =
        client.create(options);

    mockMvc
        .perform(
            post("/api/account/passkeys/complete")
                .cookie(sessionCookie(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"credential\":"
                        + CredentialJson.registration(cred)
                        + ",\"label\":\""
                        + label
                        + "\"}"))
        .andExpect(status().isOk());
  }

  @SuppressWarnings("unchecked")
  private String firstPasskeyId(String token) throws Exception {
    MvcResult result =
        mockMvc
            .perform(get("/api/account/passkeys").cookie(sessionCookie(token)))
            .andExpect(status().isOk())
            .andReturn();
    List<Map<String, Object>> passkeys =
        CONVERTER.getJsonMapper().readValue(result.getResponse().getContentAsString(), List.class);
    assertThat(passkeys).hasSize(1);
    return String.valueOf(passkeys.get(0).get("id"));
  }
}
