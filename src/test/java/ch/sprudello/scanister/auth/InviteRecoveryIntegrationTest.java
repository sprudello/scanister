package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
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
import com.webauthn4j.test.client.ClientPlatform;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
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
@Import(InviteRecoveryIntegrationTest.ClockTestConfiguration.class)
class InviteRecoveryIntegrationTest {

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
    rateLimiter.reset("recovery-options:127.0.0.1");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- Test 1: Full invite flow ---

  @Test
  void inviteCreateListAcceptAndLogin() throws Exception {
    // Setup Alice as admin.
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create invite with Alice's cookie.
    MvcResult createResult =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.token").isNotEmpty())
            .andExpect(
                jsonPath("$.url")
                    .value(org.hamcrest.Matchers.startsWith("http://localhost:24751/invite/")))
            .andExpect(jsonPath("$.expiresAt").isNotEmpty())
            .andReturn();

    String inviteJson = createResult.getResponse().getContentAsString();
    String rawToken = JsonPath.read(inviteJson, "$.token");
    String inviteId = JsonPath.read(inviteJson, "$.id");

    // Verify DB has hashed token and correct created_by.
    String aliceId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM users WHERE display_name = 'Alice'", String.class);
    Integer inviteCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM user_invites", Integer.class);
    assertThat(inviteCount).isEqualTo(1);

    String storedHash =
        jdbcTemplate.queryForObject("SELECT token_hash FROM user_invites", String.class);
    assertThat(storedHash).isEqualTo(Crypto.hashToken(rawToken));
    assertThat(storedHash).isNotEqualTo(rawToken);

    String createdBy =
        jdbcTemplate.queryForObject("SELECT created_by FROM user_invites", String.class);
    assertThat(createdBy).isEqualTo(aliceId);

    // List invites with Alice's cookie.
    mockMvc
        .perform(
            get("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].status").value("PENDING"))
        .andExpect(jsonPath("$[0].token").doesNotExist());

    // Public invite status check.
    mockMvc
        .perform(get("/invite/" + rawToken))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true))
        .andExpect(jsonPath("$.expiresAt").isNotEmpty());

    // Accept invite as Bob.
    MvcResult acceptResult =
        mockMvc
            .perform(
                post("/invite/" + rawToken + "/accept")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.publicKey.rp.id").value("localhost"))
            .andReturn();

    String acceptJson = acceptResult.getResponse().getContentAsString();
    String displayName = JsonPath.read(acceptJson, "$.publicKey.user.displayName");
    assertThat(displayName).isEqualTo("Bob");

    // Register Bob's passkey.
    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson = AuthTestSupport.registrationJson(bobAuth, acceptJson);

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated").value(true))
            .andExpect(jsonPath("$.user.displayName").value("Bob"))
            .andExpect(jsonPath("$.user.role").value("MEMBER"))
            .andReturn();

    String bobToken =
        AuthTestSupport.sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));
    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");

    // Verify Bob can access /api/auth/me with the session cookie.
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Bob"))
        .andExpect(jsonPath("$.role").value("MEMBER"));

    // Verify DB roles and invite used_at.
    String aliceRole =
        jdbcTemplate.queryForObject("SELECT role FROM users WHERE id = ?", String.class, aliceId);
    assertThat(aliceRole).isEqualTo("ADMIN");

    String bobRole =
        jdbcTemplate.queryForObject("SELECT role FROM users WHERE id = ?", String.class, bobId);
    assertThat(bobRole).isEqualTo("MEMBER");

    String usedAt =
        jdbcTemplate.queryForObject(
            "SELECT used_at FROM user_invites WHERE id = ?", String.class, inviteId);
    assertThat(usedAt).isNotNull();

    // Second accept attempt should fail.
    mockMvc
        .perform(
            post("/invite/" + rawToken + "/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"Carl\"}"))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_USED"));

    mockMvc
        .perform(get("/invite/" + rawToken))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_USED"));

    // Bob logs in with his authenticator.
    String bobLoginToken = AuthTestSupport.login(mockMvc, bobAuth);
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobLoginToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Bob"));
  }

  // --- Test 2: Revoked and expired invites ---

  @Test
  void inviteRevokedAndExpired() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create invite1 and revoke it.
    MvcResult create1 =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String invite1Id = JsonPath.read(create1.getResponse().getContentAsString(), "$.id");
    String invite1Token = JsonPath.read(create1.getResponse().getContentAsString(), "$.token");

    mockMvc
        .perform(
            delete("/api/admin/users/" + invite1Id + "/invite")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/invite/" + invite1Token))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_REVOKED"));

    mockMvc
        .perform(
            post("/invite/" + invite1Token + "/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"Bob\"}"))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_REVOKED"));

    // Create invite2 and expire it.
    MvcResult create2 =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String invite2Token = JsonPath.read(create2.getResponse().getContentAsString(), "$.token");

    clock.advance(Duration.ofHours(169));

    mockMvc
        .perform(get("/invite/" + invite2Token))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_EXPIRED"));

    mockMvc
        .perform(
            post("/invite/" + invite2Token + "/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"Bob\"}"))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_EXPIRED"));

    // Unknown token.
    mockMvc
        .perform(get("/invite/nope"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("INVITE_INVALID"));
  }

  // --- Test 3: Duplicate display name and invalid body ---

  @Test
  void inviteAcceptanceRejectsDuplicateDisplayNameAndInvalidBody() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    MvcResult createResult =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String rawToken = JsonPath.read(createResult.getResponse().getContentAsString(), "$.token");

    // Duplicate display name (case-insensitive).
    mockMvc
        .perform(
            post("/invite/" + rawToken + "/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"alice\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DISPLAY_NAME_TAKEN"));

    // Empty display name.
    mockMvc
        .perform(
            post("/invite/" + rawToken + "/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"displayName\":\"\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Missing display name.
    mockMvc
        .perform(
            post("/invite/" + rawToken + "/accept")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Invite still usable.
    mockMvc
        .perform(get("/invite/" + rawToken))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true));
  }

  // --- Test 4: Member cannot use admin endpoints ---

  @Test
  void memberCannotUseAdminEndpoints() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create and accept invite for Bob.
    MvcResult createResult =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String rawToken = JsonPath.read(createResult.getResponse().getContentAsString(), "$.token");

    MvcResult acceptResult =
        mockMvc
            .perform(
                post("/invite/" + rawToken + "/accept")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson =
        AuthTestSupport.registrationJson(bobAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobToken =
        AuthTestSupport.sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));
    String aliceId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM users WHERE display_name = 'Alice'", String.class);

    // Bob tries admin endpoints.
    mockMvc
        .perform(get("/api/admin/users").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(post("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(get("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(
            put("/api/admin/users/" + aliceId)
                .cookie(AuthTestSupport.sessionCookie(bobToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"MEMBER\"}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(
            delete("/api/admin/users/" + aliceId).cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    // Unauthenticated access.
    mockMvc
        .perform(get("/api/admin/users"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  // --- Test 5: Recovery links revoke old passkeys and sessions ---

  @Test
  void recoveryLinksRevokeOldPasskeysAndSessions() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob via invite.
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
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobOldAuth = new NoneAttestationAuthenticator();
    String bobOldCredJson =
        AuthTestSupport.registrationJson(
            bobOldAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobOldCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobToken =
        AuthTestSupport.sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));
    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");
    String aliceId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM users WHERE display_name = 'Alice'", String.class);

    // Create recovery link for Bob.
    MvcResult recoveryResult =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.token").isNotEmpty())
            .andExpect(
                jsonPath("$.url")
                    .value(org.hamcrest.Matchers.startsWith("http://localhost:24751/recover/")))
            .andExpect(jsonPath("$.expiresAt").isNotEmpty())
            .andReturn();

    String recoveryToken =
        JsonPath.read(recoveryResult.getResponse().getContentAsString(), "$.token");

    // Verify DB has hashed token and created_by Alice.
    Integer recoveryCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM recovery_tokens", Integer.class);
    assertThat(recoveryCount).isEqualTo(1);

    String storedHash =
        jdbcTemplate.queryForObject("SELECT token_hash FROM recovery_tokens", String.class);
    assertThat(storedHash).isEqualTo(Crypto.hashToken(recoveryToken));

    String createdBy =
        jdbcTemplate.queryForObject("SELECT created_by FROM recovery_tokens", String.class);
    assertThat(createdBy).isEqualTo(aliceId);

    // Public recovery status check.
    MvcResult recoverResult =
        mockMvc
            .perform(get("/recover/" + recoveryToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.valid").value(true))
            .andExpect(jsonPath("$.displayName").value("Bob"))
            .andExpect(jsonPath("$.publicKey.rp.id").value("localhost"))
            .andReturn();

    // Register new passkey for Bob.
    NoneAttestationAuthenticator bobNewAuth = new NoneAttestationAuthenticator();
    String bobNewCredJson =
        AuthTestSupport.registrationJson(
            bobNewAuth, recoverResult.getResponse().getContentAsString());

    MvcResult completeRecovery =
        mockMvc
            .perform(
                post("/recover/" + recoveryToken + "/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobNewCredJson + "}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated").value(true))
            .andExpect(jsonPath("$.user.displayName").value("Bob"))
            .andExpect(jsonPath("$.user.role").value("MEMBER"))
            .andReturn();

    String newBobToken =
        AuthTestSupport.sessionToken(completeRecovery.getResponse().getHeader("Set-Cookie"));

    // Old Bob session is revoked.
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    // DB passkeys for Bob count == 1 (old credential gone).
    Integer passkeyCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM passkeys WHERE user_id = ?", Integer.class, bobId);
    assertThat(passkeyCount).isEqualTo(1);

    // Second recovery attempt fails.
    mockMvc
        .perform(get("/recover/" + recoveryToken))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("RECOVERY_USED"));

    mockMvc
        .perform(
            post("/recover/" + recoveryToken + "/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":{}}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));

    // Bob can login with new authenticator.
    String bobLoginToken = AuthTestSupport.login(mockMvc, bobNewAuth);
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobLoginToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Bob"));

    // Expired recovery.
    MvcResult recovery2 =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken2 = JsonPath.read(recovery2.getResponse().getContentAsString(), "$.token");

    clock.advance(Duration.ofMinutes(61));

    mockMvc
        .perform(get("/recover/" + recoveryToken2))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("RECOVERY_EXPIRED"));

    // Unknown token.
    mockMvc
        .perform(get("/recover/nope"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("RECOVERY_INVALID"));
  }

  @Test
  void recoveryCompleteForDisabledUser() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob.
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
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson =
        AuthTestSupport.registrationJson(bobAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");

    // Disable Bob.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());

    // Create recovery for Bob (allowed even when disabled).
    MvcResult recoveryResult =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.error.code").value("USER_DISABLED"))
            .andReturn();

    // Create recovery for Bob BEFORE disabling him so the link exists.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":false}"))
        .andExpect(status().isOk());

    MvcResult recoveryCreateResult =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken =
        JsonPath.read(recoveryCreateResult.getResponse().getContentAsString(), "$.token");

    // While Bob is still enabled, GET /recover/{token} returns valid challenge with publicKey.
    MvcResult recoverGetResult =
        mockMvc
            .perform(get("/recover/" + recoveryToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.valid").value(true))
            .andExpect(jsonPath("$.publicKey.rp.id").value("localhost"))
            .andReturn();

    // Build a real credential from the challenge returned above (before disabling Bob).
    NoneAttestationAuthenticator bobNewAuth = new NoneAttestationAuthenticator();
    String bobNewCredJson =
        AuthTestSupport.registrationJson(
            bobNewAuth, recoverGetResult.getResponse().getContentAsString());

    // Disable Bob again.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());

    // GET recover must now reject the disabled user with the same error as complete.
    mockMvc
        .perform(get("/recover/" + recoveryToken))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));

    // Complete for a disabled user fails even with a real credential built from the earlier
    // challenge.
    mockMvc
        .perform(
            post("/recover/" + recoveryToken + "/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + bobNewCredJson + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));

    // No new passkey was registered for Bob (still only the original one).
    Integer passkeyCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM passkeys WHERE user_id = ?", Integer.class, bobId);
    assertThat(passkeyCount).isEqualTo(1);
  }

  // --- Test 5b: Completing one recovery link invalidates other outstanding links ---

  @Test
  void completingOneRecoveryLinkInvalidatesOtherOutstandingLinks() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob via invite and register his initial passkey.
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
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobOldAuth = new NoneAttestationAuthenticator();
    String bobOldCredJson =
        AuthTestSupport.registrationJson(
            bobOldAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobOldCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobToken =
        AuthTestSupport.sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));
    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");

    // Create two recovery links for Bob (link1 then link2; creating link2 invalidates link1).
    MvcResult recovery1Result =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken1 =
        JsonPath.read(recovery1Result.getResponse().getContentAsString(), "$.token");

    MvcResult recovery2Result =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken2 =
        JsonPath.read(recovery2Result.getResponse().getContentAsString(), "$.token");

    // link1 was invalidated when link2 was created; GET link1 must fail.
    mockMvc
        .perform(get("/recover/" + recoveryToken1))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("RECOVERY_USED"));

    // Complete via link2 (the newest valid one).
    MvcResult recoverResult =
        mockMvc
            .perform(get("/recover/" + recoveryToken2))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.valid").value(true))
            .andReturn();

    NoneAttestationAuthenticator bobNewAuth = new NoneAttestationAuthenticator();
    String bobNewCredJson =
        AuthTestSupport.registrationJson(
            bobNewAuth, recoverResult.getResponse().getContentAsString());

    mockMvc
        .perform(
            post("/recover/" + recoveryToken2 + "/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + bobNewCredJson + "}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(true));

    // Old Bob session is revoked.
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isUnauthorized());

    // link1 remains invalid (was already used when link2 was created).
    mockMvc
        .perform(get("/recover/" + recoveryToken1))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("RECOVERY_USED"));

    // Bob can login with his new authenticator.
    String bobLoginToken = AuthTestSupport.login(mockMvc, bobNewAuth);
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobLoginToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Bob"));
  }

  // --- Test 5c: Creating a new recovery link invalidates the previous one ---

  @Test
  void creatingNewRecoveryLinkInvalidatesPrevious() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob via invite.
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
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson =
        AuthTestSupport.registrationJson(bobAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");

    // Create link1, then link2 (which invalidates link1).
    MvcResult recovery1Result =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken1 =
        JsonPath.read(recovery1Result.getResponse().getContentAsString(), "$.token");

    MvcResult recovery2Result =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken2 =
        JsonPath.read(recovery2Result.getResponse().getContentAsString(), "$.token");

    // GET link1 must fail (invalidated by link2 creation).
    mockMvc
        .perform(get("/recover/" + recoveryToken1))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("RECOVERY_USED"));

    // GET link2 must work.
    mockMvc
        .perform(get("/recover/" + recoveryToken2))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true));
  }

  // --- Test 5d: Disabled user recovery link rejection on GET ---

  @Test
  void recoveryGetRejectsDisabledUser() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob via invite.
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
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson =
        AuthTestSupport.registrationJson(bobAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");

    // Create recovery link for Bob BEFORE disabling him.
    MvcResult recoveryResult =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken =
        JsonPath.read(recoveryResult.getResponse().getContentAsString(), "$.token");

    // Disable Bob.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());

    // GET recovery link must now reject with the same error as complete (AUTHENTICATION_FAILED).
    mockMvc
        .perform(get("/recover/" + recoveryToken))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
  }

  // --- Test 5e: Recovery options rate limit ---

  @Test
  void recoveryOptionsRateLimitEnforced() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob via invite.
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
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson =
        AuthTestSupport.registrationJson(bobAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");

    // Create a recovery link for Bob.
    MvcResult recoveryResult =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken =
        JsonPath.read(recoveryResult.getResponse().getContentAsString(), "$.token");

    // Default max failures is 10, so options limit = max(20, 10*4) = 40 requests per window.
    int maxOptionsRequests = Math.max(20, 10 * 4);

    // Make maxOptionsRequests successful GETs (all should be 200).
    for (int i = 0; i < maxOptionsRequests; i++) {
      mockMvc.perform(get("/recover/" + recoveryToken)).andExpect(status().isOk());
    }

    // The next request must be rate limited.
    MvcResult limited = mockMvc.perform(get("/recover/" + recoveryToken)).andReturn();
    assertThat(limited.getResponse().getStatus()).isEqualTo(429);
    String errorCode = JsonPath.read(limited.getResponse().getContentAsString(), "$.error.code");
    assertThat(errorCode).isEqualTo("RATE_LIMITED");

    // After the window passes, requests are allowed again.
    clock.advance(Duration.ofSeconds(301));

    mockMvc.perform(get("/recover/" + recoveryToken)).andExpect(status().isOk());
  }

  // --- Test 6: RecoveryCli creates usable link and prints once ---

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
    assertThat(url).startsWith("http://localhost:24751/recover/");

    // Verify DB has one recovery token created by Alice.
    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM recovery_tokens", Integer.class);
    assertThat(count).isEqualTo(1);

    String aliceId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM users WHERE display_name = 'Alice'", String.class);
    String createdBy =
        jdbcTemplate.queryForObject("SELECT created_by FROM recovery_tokens", String.class);
    assertThat(createdBy).isEqualTo(aliceId);

    // No stdout/stderr message (only the URL on stdout).
    String errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).isEmpty();

    // The CLI prints the URL to stdout and nothing else.
    assertThat(output.trim().split("\\R")).hasSize(1);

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

  @Test
  @ExtendWith(OutputCaptureExtension.class)
  void recoveryCliTokenNotLogged(CapturedOutput output) throws Exception {
    setupAdmin("Alice");

    ByteArrayOutputStream outBytes = new ByteArrayOutputStream();
    ByteArrayOutputStream errBytes = new ByteArrayOutputStream();
    PrintStream out = new PrintStream(outBytes, true);
    PrintStream err = new PrintStream(errBytes, true);

    int code = recoveryCli.run("Alice", out, err);
    assertThat(code).isEqualTo(0);

    String printedUrl = outBytes.toString(StandardCharsets.UTF_8).trim();
    String token = printedUrl.substring(printedUrl.lastIndexOf('/') + 1);

    // Token should not appear in captured log output.
    String captured = output.getAll();
    assertThat(captured).doesNotContain(token);
  }

  // --- Test 7: Invite/recovery token log redaction ---

  @Test
  @ExtendWith(OutputCaptureExtension.class)
  void inviteAndRecoveryTokensRedactedInLogs(CapturedOutput output) throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create invite.
    MvcResult createInvite =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String inviteToken = JsonPath.read(createInvite.getResponse().getContentAsString(), "$.token");

    // Create recovery for Alice (self-recovery).
    String aliceId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM users WHERE display_name = 'Alice'", String.class);
    MvcResult createRecovery =
        mockMvc
            .perform(
                post("/api/admin/users/" + aliceId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken =
        JsonPath.read(createRecovery.getResponse().getContentAsString(), "$.token");

    // Hit both endpoints.
    mockMvc.perform(get("/invite/" + inviteToken)).andExpect(status().isOk());
    mockMvc.perform(get("/recover/" + recoveryToken)).andExpect(status().isOk());

    // Verify logs contain redacted paths and not raw tokens.
    String captured = output.getAll();
    assertThat(captured).contains("/invite/{token}");
    assertThat(captured).contains("/recover/{token}");
    assertThat(captured).doesNotContain(inviteToken);
    assertThat(captured).doesNotContain(recoveryToken);
  }

  // --- Test 8: SPA page serving for invite/recovery links ---

  @Test
  void inviteLinkServesSpaForBrowserNavigationAndJsonForFetch() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    MvcResult createResult =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String rawToken = JsonPath.read(createResult.getResponse().getContentAsString(), "$.token");

    // Browser navigation (Accept: text/html) serves the SPA shell.
    mockMvc
        .perform(get("/invite/" + rawToken).accept(MediaType.TEXT_HTML))
        .andExpect(status().isOk())
        .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_HTML))
        .andExpect(content().string(containsString("<div id=\"root\">")))
        .andExpect(content().string(not(containsString("valid"))));

    // Fetch without Accept header still returns the JSON status.
    mockMvc
        .perform(get("/invite/" + rawToken))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true))
        .andExpect(jsonPath("$.expiresAt").isNotEmpty());
  }

  @Test
  void recoveryLinkServesSpaForBrowserNavigationAndJsonForFetch() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob via invite and register his passkey.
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
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson =
        AuthTestSupport.registrationJson(bobAuth, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");

    // Create recovery link for Bob.
    MvcResult recoveryResult =
        mockMvc
            .perform(
                post("/api/admin/users/" + bobId + "/recovery")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String recoveryToken =
        JsonPath.read(recoveryResult.getResponse().getContentAsString(), "$.token");

    // Browser navigation (Accept: text/html) serves the SPA shell. The HTML request must not
    // consume the recovery-options rate limiter budget, so a subsequent JSON GET still works.
    mockMvc
        .perform(get("/recover/" + recoveryToken).accept(MediaType.TEXT_HTML))
        .andExpect(status().isOk())
        .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_HTML))
        .andExpect(content().string(containsString("<div id=\"root\">")))
        .andExpect(content().string(not(containsString("publicKey"))));

    // Fetch without Accept header still returns the JSON challenge with publicKey.
    mockMvc
        .perform(get("/recover/" + recoveryToken))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true))
        .andExpect(jsonPath("$.publicKey").exists());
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
      return Files.createTempFile("scanister-invite-recovery-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
