package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
import com.webauthn4j.test.client.ClientPlatform;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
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
@Import(RecoveryCliTest.ClockTestConfiguration.class)
class RecoveryCliTest {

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
  @Autowired private RecoveryCli recoveryCli;

  @BeforeEach
  void resetDatabase() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");
    clock.set(START);
    rateLimiter.reset("auth:127.0.0.1");
    rateLimiter.reset("invite:127.0.0.1");
    rateLimiter.reset("recovery:127.0.0.1");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void recoveryCliCreatesUsableLinkAndPrintsOnce() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    ByteArrayOutputStream outBytes = new ByteArrayOutputStream();
    ByteArrayOutputStream errBytes = new ByteArrayOutputStream();
    PrintStream out = new PrintStream(outBytes, true);
    PrintStream err = new PrintStream(errBytes, true);

    int code = recoveryCli.run("Alice", out, err);
    assertThat(code).isEqualTo(0);

    String output = outBytes.toString(StandardCharsets.UTF_8);
    assertThat(output).contains("http://localhost:24751/recover/");

    // Extract token from URL.
    String url = output.trim();
    String token = url.substring(url.lastIndexOf('/') + 1);

    // Verify DB has one recovery token created by Alice.
    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM recovery_tokens", Integer.class);
    assertThat(count).isEqualTo(1);

    String aliceId = alice.userId();
    String createdBy =
        jdbcTemplate.queryForObject("SELECT created_by FROM recovery_tokens", String.class);
    assertThat(createdBy).isEqualTo(aliceId);

    // No stdout/stderr message (only the URL on stdout).
    String errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).isEmpty();

    // Run with "Alice" again creates another token.
    outBytes.reset();
    code = recoveryCli.run("Alice", out, err);
    assertThat(code).isEqualTo(0);
    count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM recovery_tokens", Integer.class);
    assertThat(count).isEqualTo(2);

    // Run with "Bob" (no user) fails.
    outBytes.reset();
    errBytes.reset();
    code = recoveryCli.run("Bob", out, err);
    assertThat(code).isEqualTo(2);
    errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).contains("No active admin found");

    // Run with member display name fails.
    MvcResult createInvite =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String inviteToken = JsonPath.read(createInvite.getResponse().getContentAsString(), "$.token");

    MvcResult acceptResult =
        mockMvc
            .perform(
                post("/invite/" + inviteToken + "/accept")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Carl\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator carlAuth = new NoneAttestationAuthenticator();
    String carlCredJson =
        AuthTestSupport.registrationJson(carlAuth, acceptResult.getResponse().getContentAsString());

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + carlCredJson + ",\"displayName\":\"Carl\"}"))
        .andExpect(status().isOk());

    outBytes.reset();
    errBytes.reset();
    code = recoveryCli.run("Carl", out, err);
    assertThat(code).isEqualTo(2);
    errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).contains("No active admin found");

    // Run with null/blank fails.
    outBytes.reset();
    errBytes.reset();
    code = recoveryCli.run(null, out, err);
    assertThat(code).isEqualTo(2);
    errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).contains("Usage:");

    outBytes.reset();
    errBytes.reset();
    code = recoveryCli.run("", out, err);
    assertThat(code).isEqualTo(2);
    errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).contains("Usage:");

    // Run with blank (spaces) fails.
    outBytes.reset();
    errBytes.reset();
    code = recoveryCli.run("   ", out, err);
    assertThat(code).isEqualTo(2);
    errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).contains("Usage:");
  }

  // --- Helpers ---

  private AuthTestSupport.TestSession setupAdmin(String name) throws Exception {
    NoneAttestationAuthenticator authenticator = new NoneAttestationAuthenticator();
    String setupJson = setupOptionsJson("{\"displayName\":\"" + name + "\"}");
    String publicKey = AuthTestSupport.toPublicKeyJson(setupJson);
    PublicKeyCredentialCreationOptions options =
        CONVERTER.getJsonMapper().readValue(publicKey, PublicKeyCredentialCreationOptions.class);

    ClientPlatform client = AuthTestSupport.newClient(authenticator);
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
                            + ",\"displayName\":\""
                            + name
                            + "\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String token = AuthTestSupport.sessionToken(result.getResponse().getHeader("Set-Cookie"));
    String userId = JsonPath.read(result.getResponse().getContentAsString(), "$.user.id");
    return new AuthTestSupport.TestSession(token, userId, authenticator);
  }

  private String setupOptionsJson(String body) throws Exception {
    MvcResult result =
        mockMvc
            .perform(post("/api/auth/setup").contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isOk())
            .andReturn();
    return result.getResponse().getContentAsString();
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-recovery-cli-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
