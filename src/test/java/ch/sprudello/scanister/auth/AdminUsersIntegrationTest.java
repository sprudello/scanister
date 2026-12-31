package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
import com.webauthn4j.test.client.ClientPlatform;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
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
@Import(AdminUsersIntegrationTest.ClockTestConfiguration.class)
class AdminUsersIntegrationTest {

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

  @BeforeEach
  void resetDatabase() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();
    // Clear tables in FK-safe child-first order (same as WishlistIntegrationTest): the wishlist
    // and catalog tests leave rows referencing users, so all children go before users.
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM push_subscriptions");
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

  // --- Test 1: Admin can update roles, disable/enable, and delete users ---

  @Test
  void adminCanUpdateRolesDisableEnableAndDeleteUsers() throws Exception {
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

    String bobToken =
        AuthTestSupport.sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));
    String bobId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");
    String aliceId = alice.userId();

    // List users with Alice's cookie.
    mockMvc
        .perform(get("/api/admin/users").cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(
            jsonPath("$[?(@.displayName == 'Alice')].role")
                .value(org.hamcrest.Matchers.hasItem("ADMIN")))
        .andExpect(
            jsonPath("$[?(@.displayName == 'Bob')].role")
                .value(org.hamcrest.Matchers.hasItem("MEMBER")));

    // Promote Bob to ADMIN.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"ADMIN\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.role").value("ADMIN"));

    // Bob can now access admin endpoints.
    mockMvc
        .perform(get("/api/admin/users").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isOk());

    // Disable Bob by Alice.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.disabledAt").isNotEmpty());

    // Bob's old session is revoked.
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobToken)))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    // Bob cannot login.
    MvcResult loginOptions =
        mockMvc
            .perform(
                post("/api/auth/passkeys/options")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"purpose\":\"authentication\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String loginPublicKey =
        AuthTestSupport.toPublicKeyJson(loginOptions.getResponse().getContentAsString());
    PublicKeyCredentialRequestOptions requestOptions =
        CONVERTER
            .getJsonMapper()
            .readValue(loginPublicKey, PublicKeyCredentialRequestOptions.class);

    ClientPlatform client = AuthTestSupport.newClient(bobAuth);
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion = client.get(requestOptions);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(assertion) + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));

    // Re-enable Bob.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":false}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.disabledAt").value(org.hamcrest.Matchers.nullValue()));

    // Bob can login again.
    String bobLoginToken = AuthTestSupport.login(mockMvc, bobAuth);
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobLoginToken)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.displayName").value("Bob"));

    // Alice cannot modify herself.
    mockMvc
        .perform(
            put("/api/admin/users/" + aliceId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("CANNOT_MODIFY_SELF"));

    mockMvc
        .perform(
            put("/api/admin/users/" + aliceId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"MEMBER\"}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("CANNOT_MODIFY_SELF"));

    mockMvc
        .perform(
            delete("/api/admin/users/" + aliceId)
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("CANNOT_MODIFY_SELF"));

    // Demote Bob back to MEMBER.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"MEMBER\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.role").value("MEMBER"));

    // Bob cannot access admin endpoints.
    mockMvc
        .perform(get("/api/admin/users").cookie(AuthTestSupport.sessionCookie(bobLoginToken)))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    // Delete Bob by Alice.
    mockMvc
        .perform(
            delete("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNoContent());

    // Bob cannot access /api/auth/me.
    mockMvc
        .perform(get("/api/auth/me").cookie(AuthTestSupport.sessionCookie(bobLoginToken)))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    // Bob cannot login.
    MvcResult loginOptions2 =
        mockMvc
            .perform(
                post("/api/auth/passkeys/options")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"purpose\":\"authentication\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String loginPublicKey2 =
        AuthTestSupport.toPublicKeyJson(loginOptions2.getResponse().getContentAsString());
    PublicKeyCredentialRequestOptions requestOptions2 =
        CONVERTER
            .getJsonMapper()
            .readValue(loginPublicKey2, PublicKeyCredentialRequestOptions.class);

    ClientPlatform client2 = AuthTestSupport.newClient(bobAuth);
    PublicKeyCredential<AuthenticatorAssertionResponse, AuthenticationExtensionClientOutput>
        assertion2 = client2.get(requestOptions2);

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + CredentialJson.assertion(assertion2) + "}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));

    // Verify DB state.
    String deletedAt =
        jdbcTemplate.queryForObject(
            "SELECT deleted_at FROM users WHERE id = ?", String.class, bobId);
    assertThat(deletedAt).isNotNull();

    Integer passkeyCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM passkeys WHERE user_id = ?", Integer.class, bobId);
    assertThat(passkeyCount).isEqualTo(0);

    Integer sessionCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM user_sessions WHERE user_id = ?", Integer.class, bobId);
    assertThat(sessionCount).isEqualTo(0);

    // Admin list still includes Bob (anonymised to "Former member") with deletedAt non-null.
    mockMvc
        .perform(get("/api/admin/users").cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isOk())
        .andExpect(
            jsonPath("$[?(@.id == '" + bobId + "')].displayName")
                .value(org.hamcrest.Matchers.hasItem("Former member")))
        .andExpect(
            jsonPath("$[?(@.id == '" + bobId + "')].deletedAt")
                .value(org.hamcrest.Matchers.hasItem(org.hamcrest.Matchers.notNullValue())));

    // Invalid role.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"SUPER\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Update unknown user.
    mockMvc
        .perform(
            put("/api/admin/users/unknown-id")
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"MEMBER\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("USER_NOT_FOUND"));

    // Delete unknown user.
    mockMvc
        .perform(
            delete("/api/admin/users/unknown-id")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("USER_NOT_FOUND"));

    // Invalid disabled value (not a boolean).
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":\"yes\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  // --- Test 2: Last admin guard ---

  @Test
  void lastAdminGuard() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create Bob and promote to ADMIN.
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

    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"ADMIN\"}"))
        .andExpect(status().isOk());

    // Verify countActiveAdmins == 2.
    Integer adminCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL AND deleted_at IS NULL",
            Integer.class);
    assertThat(adminCount).isEqualTo(2);

    // Alice demotes Bob to MEMBER (allowed: 2 -> 1).
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"MEMBER\"}"))
        .andExpect(status().isOk());

    // Verify countActiveAdmins == 1.
    adminCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL AND deleted_at IS NULL",
            Integer.class);
    assertThat(adminCount).isEqualTo(1);

    // Alice cannot disable/demote/delete herself.
    mockMvc
        .perform(
            put("/api/admin/users/" + alice.userId())
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("CANNOT_MODIFY_SELF"));

    mockMvc
        .perform(
            put("/api/admin/users/" + alice.userId())
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"role\":\"MEMBER\"}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("CANNOT_MODIFY_SELF"));

    mockMvc
        .perform(
            delete("/api/admin/users/" + alice.userId())
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("CANNOT_MODIFY_SELF"));
  }

  // --- Test 3: Admin invite endpoints list statuses and recovery link for unknown user ---

  @Test
  void adminInviteEndpointsListStatusesAndRecoveryLinkForUnknownUser() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    // Create PENDING invite.
    MvcResult create1 =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String invite1Id = JsonPath.read(create1.getResponse().getContentAsString(), "$.id");

    // Create USED invite (accept it).
    MvcResult create2 =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String invite2Id = JsonPath.read(create2.getResponse().getContentAsString(), "$.id");
    String invite2Token = JsonPath.read(create2.getResponse().getContentAsString(), "$.token");

    MvcResult acceptResult =
        mockMvc
            .perform(
                post("/invite/" + invite2Token + "/accept")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Bob\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator bobAuth = new NoneAttestationAuthenticator();
    String bobCredJson =
        AuthTestSupport.registrationJson(bobAuth, acceptResult.getResponse().getContentAsString());

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + bobCredJson + ",\"displayName\":\"Bob\"}"))
        .andExpect(status().isOk());

    // Create REVOKED invite.
    MvcResult create3 =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String invite3Id = JsonPath.read(create3.getResponse().getContentAsString(), "$.id");

    mockMvc
        .perform(
            delete("/api/admin/users/" + invite3Id + "/invite")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNoContent());

    // Create EXPIRED invite.
    MvcResult create4 =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();
    String invite4Id = JsonPath.read(create4.getResponse().getContentAsString(), "$.id");

    // Before advancing the clock, verify statuses with all invites still valid.
    mockMvc
        .perform(
            get("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(4))
        .andExpect(
            jsonPath("$[?(@.id == '" + invite1Id + "')].status")
                .value(org.hamcrest.Matchers.hasItem("PENDING")))
        .andExpect(
            jsonPath("$[?(@.id == '" + invite2Id + "')].status")
                .value(org.hamcrest.Matchers.hasItem("USED")))
        .andExpect(
            jsonPath("$[?(@.id == '" + invite3Id + "')].status")
                .value(org.hamcrest.Matchers.hasItem("REVOKED")));

    clock.advance(Duration.ofHours(169));

    // After advancing the clock, invite1 and invite4 are expired; used/revoked remain unchanged.
    mockMvc
        .perform(
            get("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(4))
        .andExpect(
            jsonPath("$[?(@.id == '" + invite1Id + "')].status")
                .value(org.hamcrest.Matchers.hasItem("EXPIRED")))
        .andExpect(
            jsonPath("$[?(@.id == '" + invite2Id + "')].status")
                .value(org.hamcrest.Matchers.hasItem("USED")))
        .andExpect(
            jsonPath("$[?(@.id == '" + invite3Id + "')].status")
                .value(org.hamcrest.Matchers.hasItem("REVOKED")))
        .andExpect(
            jsonPath("$[?(@.id == '" + invite4Id + "')].status")
                .value(org.hamcrest.Matchers.hasItem("EXPIRED")));

    // Recovery link for unknown user.
    mockMvc
        .perform(
            post("/api/admin/users/unknown-id/recovery")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("USER_NOT_FOUND"));

    // Delete unknown invite.
    mockMvc
        .perform(
            delete("/api/admin/users/unknown-invite-id/invite")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("INVITE_NOT_FOUND"));
  }

  // --- Test 4: Recovery link rejected for disabled user until re-enabled ---

  @Test
  void recoveryLinkRejectedForDisabledUserUntilReEnabled() throws Exception {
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

    // Disable Bob by Alice.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.disabledAt").isNotEmpty());

    // Recovery link for a disabled user is rejected with 409 and no token.
    mockMvc
        .perform(
            post("/api/admin/users/" + bobId + "/recovery")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("USER_DISABLED"))
        .andExpect(jsonPath("$.token").doesNotExist());

    // Re-enable Bob by Alice.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":false}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.disabledAt").value(org.hamcrest.Matchers.nullValue()));

    // Recovery link now succeeds and returns a token.
    mockMvc
        .perform(
            post("/api/admin/users/" + bobId + "/recovery")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.token").isNotEmpty())
        .andExpect(jsonPath("$.url").isNotEmpty());
  }

  // --- Test 5: Admin delete removes the user's wishlist rows but leaves others' untouched ---

  @Test
  void adminDeleteRemovesDeletedUsersWishlistRows() throws Exception {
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
    String aliceId = alice.userId();

    // Insert catalog data (brand, flavour, edition) for the wishlist test.
    String brandId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?, ?)",
        brandId,
        "Test Brand",
        "test brand",
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));

    String flavourId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
        flavourId,
        brandId,
        "Test Flavour",
        "test flavour",
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));

    String editionId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, edition_type, name, normalized_name, source,"
            + " created_by, created_at, updated_at)"
            + " VALUES (?, ?, 'SPECIAL', ?, ?, 'OURS', ?, ?, ?)",
        editionId,
        flavourId,
        "Test Edition",
        "test edition",
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));

    // Both users wish the same edition.
    jdbcTemplate.update(
        "INSERT INTO wishlist_items (user_id, edition_id, created_at) VALUES (?, ?, ?)",
        bobId,
        editionId,
        Timestamps.format(clock.instant()));
    jdbcTemplate.update(
        "INSERT INTO wishlist_items (user_id, edition_id, created_at) VALUES (?, ?, ?)",
        aliceId,
        editionId,
        Timestamps.format(clock.instant()));

    // Verify both rows exist before deletion.
    Integer bobRowsBefore =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, bobId);
    assertThat(bobRowsBefore).isEqualTo(1);
    Integer aliceRowsBefore =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(aliceRowsBefore).isEqualTo(1);

    // Delete Bob by Alice.
    mockMvc
        .perform(
            delete("/api/admin/users/" + bobId)
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNoContent());

    // Bob's wishlist rows are removed; Alice's remain untouched.
    Integer bobRowsAfter =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, bobId);
    assertThat(bobRowsAfter).isEqualTo(0);
    Integer aliceRowsAfter =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(aliceRowsAfter).isEqualTo(1);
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
      return Files.createTempFile("scanister-admin-users-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
