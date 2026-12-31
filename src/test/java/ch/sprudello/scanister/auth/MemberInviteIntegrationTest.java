package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import com.jayway.jsonpath.JsonPath;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.data.AuthenticatorAttestationResponse;
import com.webauthn4j.data.PublicKeyCredential;
import com.webauthn4j.data.PublicKeyCredentialCreationOptions;
import com.webauthn4j.data.extension.client.RegistrationExtensionClientOutput;
import com.webauthn4j.test.authenticator.webauthn.NoneAttestationAuthenticator;
import com.webauthn4j.test.client.ClientPlatform;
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
@Import(MemberInviteIntegrationTest.ClockTestConfiguration.class)
class MemberInviteIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final ObjectConverter CONVERTER = new ObjectConverter();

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
  @Autowired private AuthProperties authProperties;

  @BeforeEach
  void resetDatabase() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();
    // Clear tables in FK-safe child-first order (same as AdminUsersIntegrationTest).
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
    rateLimiter.reset("invite-accept:127.0.0.1");
    rateLimiter.reset("recovery:127.0.0.1");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void unauthenticatedCreateInviteIsRejected() throws Exception {
    mockMvc
        .perform(post("/api/invites"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  @Test
  void memberCanCreateInviteWithHashedTokenAndConfiguredExpiry() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");
    MemberSession bob = createMember(alice, "Bob");

    MvcResult result =
        mockMvc
            .perform(post("/api/invites").cookie(AuthTestSupport.sessionCookie(bob.token())))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", containsString("no-store")))
            .andExpect(jsonPath("$.id").isNotEmpty())
            .andExpect(jsonPath("$.token").isNotEmpty())
            .andExpect(jsonPath("$.url").isNotEmpty())
            .andExpect(jsonPath("$.expiresAt").isNotEmpty())
            .andReturn();

    String body = result.getResponse().getContentAsString();
    String inviteId = JsonPath.read(body, "$.id");
    String token = JsonPath.read(body, "$.token");
    String url = JsonPath.read(body, "$.url");
    String expiresAt = JsonPath.read(body, "$.expiresAt");

    assertThat(inviteId).isNotBlank();
    assertThat(token).isNotBlank();
    assertThat(url).endsWith("/invite/" + token);
    assertThat(url).startsWith("http://localhost:24751/invite/");

    Instant expectedExpiry = START.plusSeconds(authProperties.getInviteTtlHours() * 3600L);
    assertThat(expiresAt).isEqualTo(Timestamps.format(expectedExpiry));

    String createdBy =
        jdbcTemplate.queryForObject(
            "SELECT created_by FROM user_invites WHERE id = ?", String.class, inviteId);
    assertThat(createdBy).isEqualTo(bob.userId());

    String tokenHash =
        jdbcTemplate.queryForObject(
            "SELECT token_hash FROM user_invites WHERE id = ?", String.class, inviteId);
    assertThat(tokenHash).isEqualTo(Crypto.hashToken(token));
    assertThat(tokenHash).isNotEqualTo(token);

    String storedExpiresAt =
        jdbcTemplate.queryForObject(
            "SELECT expires_at FROM user_invites WHERE id = ?", String.class, inviteId);
    assertThat(storedExpiresAt).isEqualTo(Timestamps.format(expectedExpiry));
  }

  @Test
  void memberCreatedInviteIsUsableOnce() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");
    MemberSession bob = createMember(alice, "Bob");
    CreatedInvite invite = createMemberInvite(bob);

    mockMvc
        .perform(get("/invite/" + invite.token()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true));

    MvcResult acceptResult =
        mockMvc
            .perform(
                post("/invite/" + invite.token() + "/accept")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Carol\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator carolAuth = new NoneAttestationAuthenticator();
    String carolCredJson =
        AuthTestSupport.registrationJson(
            carolAuth, acceptResult.getResponse().getContentAsString());

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + carolCredJson + ",\"displayName\":\"Carol\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.user.role").value("MEMBER"))
        .andExpect(jsonPath("$.user.displayName").value("Carol"));

    mockMvc
        .perform(get("/invite/" + invite.token()))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_USED"));
  }

  @Test
  void adminCanAlsoCreateInviteViaMemberEndpoint() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");

    MvcResult result =
        mockMvc
            .perform(post("/api/invites").cookie(AuthTestSupport.sessionCookie(alice.token())))
            .andExpect(status().isOk())
            .andReturn();

    String inviteId = JsonPath.read(result.getResponse().getContentAsString(), "$.id");
    String createdBy =
        jdbcTemplate.queryForObject(
            "SELECT created_by FROM user_invites WHERE id = ?", String.class, inviteId);
    assertThat(createdBy).isEqualTo(alice.userId());
  }

  @Test
  void memberCannotUseAdminInviteEndpointsButInviteStaysValid() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");
    MemberSession bob = createMember(alice, "Bob");
    CreatedInvite invite = createMemberInvite(bob);

    mockMvc
        .perform(get("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(bob.token())))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(
            post("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(bob.token())))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(
            delete("/api/admin/users/" + invite.id() + "/invite")
                .cookie(AuthTestSupport.sessionCookie(bob.token())))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("ADMIN_REQUIRED"));

    mockMvc
        .perform(get("/invite/" + invite.token()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true));
  }

  @Test
  void adminCanListAndRevokeMemberCreatedInvite() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");
    MemberSession bob = createMember(alice, "Bob");
    CreatedInvite invite = createMemberInvite(bob);

    mockMvc
        .perform(
            get("/api/admin/users/invites").cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isOk())
        .andExpect(
            jsonPath("$[?(@.id == '" + invite.id() + "')].status")
                .value(org.hamcrest.Matchers.hasItem("PENDING")));

    mockMvc
        .perform(
            delete("/api/admin/users/" + invite.id() + "/invite")
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/invite/" + invite.token()))
        .andExpect(status().isGone())
        .andExpect(jsonPath("$.error.code").value("INVITE_REVOKED"));
  }

  @Test
  void memberCreatedInviteStaysUsableAfterCreatorIsDeleted() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");
    MemberSession bob = createMember(alice, "Bob");
    CreatedInvite invite = createMemberInvite(bob);

    mockMvc
        .perform(
            delete("/api/admin/users/" + bob.userId())
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(get("/invite/" + invite.token()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.valid").value(true));

    MvcResult acceptResult =
        mockMvc
            .perform(
                post("/invite/" + invite.token() + "/accept")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"Carol\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator carolAuth = new NoneAttestationAuthenticator();
    String carolCredJson =
        AuthTestSupport.registrationJson(
            carolAuth, acceptResult.getResponse().getContentAsString());

    mockMvc
        .perform(
            post("/api/auth/passkeys/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"credential\":" + carolCredJson + ",\"displayName\":\"Carol\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.user.role").value("MEMBER"));
  }

  @Test
  void disabledOrDeletedMemberSessionCannotCreateInvite() throws Exception {
    AuthTestSupport.TestSession alice = setupAdmin("Alice");
    MemberSession bob = createMember(alice, "Bob");

    mockMvc
        .perform(
            put("/api/admin/users/" + bob.userId())
                .cookie(AuthTestSupport.sessionCookie(alice.token()))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(post("/api/invites").cookie(AuthTestSupport.sessionCookie(bob.token())))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    // Delete accepts a disabled user, so no re-enable is needed before deleting.
    mockMvc
        .perform(
            delete("/api/admin/users/" + bob.userId())
                .cookie(AuthTestSupport.sessionCookie(alice.token())))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(post("/api/invites").cookie(AuthTestSupport.sessionCookie(bob.token())))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  // --- Helpers ---

  private record MemberSession(String token, String userId) {}

  private record CreatedInvite(String id, String token, String url, String expiresAt) {}

  private MemberSession createMember(AuthTestSupport.TestSession admin, String name)
      throws Exception {
    MvcResult createInvite =
        mockMvc
            .perform(
                post("/api/admin/users/invites")
                    .cookie(AuthTestSupport.sessionCookie(admin.token())))
            .andExpect(status().isOk())
            .andReturn();
    String inviteToken = JsonPath.read(createInvite.getResponse().getContentAsString(), "$.token");

    MvcResult acceptResult =
        mockMvc
            .perform(
                post("/invite/" + inviteToken + "/accept")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"displayName\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn();

    NoneAttestationAuthenticator authenticator = new NoneAttestationAuthenticator();
    String credJson =
        AuthTestSupport.registrationJson(
            authenticator, acceptResult.getResponse().getContentAsString());

    MvcResult completeResult =
        mockMvc
            .perform(
                post("/api/auth/passkeys/complete")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"credential\":" + credJson + ",\"displayName\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn();

    String token =
        AuthTestSupport.sessionToken(completeResult.getResponse().getHeader("Set-Cookie"));
    String userId = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.id");
    String role = JsonPath.read(completeResult.getResponse().getContentAsString(), "$.user.role");
    assertThat(role).isEqualTo("MEMBER");
    return new MemberSession(token, userId);
  }

  private CreatedInvite createMemberInvite(MemberSession member) throws Exception {
    MvcResult result =
        mockMvc
            .perform(post("/api/invites").cookie(AuthTestSupport.sessionCookie(member.token())))
            .andExpect(status().isOk())
            .andReturn();
    String body = result.getResponse().getContentAsString();
    return new CreatedInvite(
        JsonPath.read(body, "$.id"),
        JsonPath.read(body, "$.token"),
        JsonPath.read(body, "$.url"),
        JsonPath.read(body, "$.expiresAt"));
  }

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
      return Files.createTempFile("scanister-member-invite-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
