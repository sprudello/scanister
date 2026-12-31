package ch.sprudello.scanister.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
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
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for the push notification endpoints. */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost",
      "scanister.push.vapid-public-key=test-public-key",
      "scanister.push.vapid-private-key=test-private-key",
      "scanister.push.vapid-subject=mailto:test@example.com"
    })
@Import(PushIntegrationTest.PushTestConfiguration.class)
class PushIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  /** Fake transport that records calls and returns configurable status codes per endpoint. */
  static class FakePushTransport implements PushTransport {

    final List<SendCall> sentCalls = Collections.synchronizedList(new ArrayList<>());
    final Map<String, Integer> statusMap = new ConcurrentHashMap<>();

    void setStatus(String endpoint, int statusCode) {
      statusMap.put(endpoint, statusCode);
    }

    @Override
    public DeliveryResult send(String endpoint, String p256dh, String auth, String payload) {
      sentCalls.add(new SendCall(endpoint, p256dh, auth, payload));
      int status = statusMap.getOrDefault(endpoint, 201);
      return new DeliveryResult(status);
    }

    void reset() {
      sentCalls.clear();
      statusMap.clear();
    }

    record SendCall(String endpoint, String p256dh, String auth, String payload) {}
  }

  @TestConfiguration
  static class PushTestConfiguration {

    @Bean
    @Primary
    FakePushTransport fakePushTransport() {
      return new FakePushTransport();
    }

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
  @Autowired private FakePushTransport fakeTransport;
  @Autowired private PushService pushService;
  @Autowired private PushSubscriptionRepository subscriptionRepository;

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;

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
    pushService.clearTestRateLimits();
    fakeTransport.reset();

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    String aliceToken = sessionService.createSession(aliceId);
    String bobToken = sessionService.createSession(bobId);
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, aliceToken);
    bobCookie = new Cookie(SessionService.COOKIE_NAME, bobToken);
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- Test 1: VAPID public key requires auth and returns configured key ---

  @Test
  void vapidPublicKeyRequiresAuthAndReturnsConfiguredKey() throws Exception {
    mockMvc
        .perform(get("/api/push/vapid-public-key"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(get("/api/push/vapid-public-key").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.publicKey").value("test-public-key"));
  }

  // --- Test 1b: Push config requires auth and reports enabled state ---

  @Test
  void pushConfigRequiresAuthAndReportsEnabled() throws Exception {
    mockMvc
        .perform(get("/api/push/config"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(get("/api/push/config").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.enabled").value(true))
        .andExpect(jsonPath("$.publicKey").value("test-public-key"));
  }

  // --- Test 2: Subscribe validates endpoint and keys, upserts ---

  @Test
  void subscribeValidatesEndpointAndKeysAndUpserts() throws Exception {
    String validBody =
        "{\"endpoint\":\"https://push.example.com/sub/1\","
            + "\"keys\":{\"p256dh\":\"p256dh-key\",\"auth\":\"auth-secret\"}}";

    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(validBody))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ok").value(true));

    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM push_subscriptions", Integer.class);
    assertThat(count).isEqualTo(1);

    String userId =
        jdbcTemplate.queryForObject(
            "SELECT user_id FROM push_subscriptions WHERE endpoint = ?",
            String.class,
            "https://push.example.com/sub/1");
    assertThat(userId).isEqualTo(aliceId);

    String p256dh =
        jdbcTemplate.queryForObject(
            "SELECT p256dh FROM push_subscriptions WHERE endpoint = ?",
            String.class,
            "https://push.example.com/sub/1");
    assertThat(p256dh).isEqualTo("p256dh-key");

    String auth =
        jdbcTemplate.queryForObject(
            "SELECT auth FROM push_subscriptions WHERE endpoint = ?",
            String.class,
            "https://push.example.com/sub/1");
    assertThat(auth).isEqualTo("auth-secret");

    // HTTP endpoint rejected.
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\"http://insecure.example.com/x\","
                        + "\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Non-URL endpoint rejected.
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"endpoint\":\"not-a-url\",\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Blank keys rejected.
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\"https://push.example.com/sub/2\","
                        + "\"keys\":{\"p256dh\":\"\",\"auth\":\"\"}}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Cross-user takeover with different keys conflicts and leaves Alice's row.
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\"https://push.example.com/sub/1\","
                        + "\"keys\":{\"p256dh\":\"bob-p256dh\",\"auth\":\"bob-auth\"}}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("PUSH_SUBSCRIPTION_CONFLICT"));
    userId =
        jdbcTemplate.queryForObject(
            "SELECT user_id FROM push_subscriptions WHERE endpoint = ?",
            String.class,
            "https://push.example.com/sub/1");
    assertThat(userId).isEqualTo(aliceId);

    // Same endpoint with identical keys reassigns the row to Bob.
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\"https://push.example.com/sub/1\","
                        + "\"keys\":{\"p256dh\":\"p256dh-key\",\"auth\":\"auth-secret\"}}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ok").value(true));

    count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM push_subscriptions", Integer.class);
    assertThat(count).isEqualTo(1);

    userId =
        jdbcTemplate.queryForObject(
            "SELECT user_id FROM push_subscriptions WHERE endpoint = ?",
            String.class,
            "https://push.example.com/sub/1");
    assertThat(userId).isEqualTo(bobId);

    // Unauthenticated subscribe rejected.
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .contentType(MediaType.APPLICATION_JSON)
                .content(validBody))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  // --- Test 3: Unsubscribe is ownership-scoped ---

  @Test
  void unsubscribeIsOwnershipScoped() throws Exception {
    String endpoint = "https://push.example.com/sub/e1";
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\""
                        + endpoint
                        + "\",\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}}"))
        .andExpect(status().isOk());

    // Bob tries to delete Alice's subscription: 204 but row remains.
    mockMvc
        .perform(
            delete("/api/push/subscriptions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"endpoint\":\"" + endpoint + "\"}"))
        .andExpect(status().isNoContent());

    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM push_subscriptions", Integer.class);
    assertThat(count).isEqualTo(1);

    String owner =
        jdbcTemplate.queryForObject(
            "SELECT user_id FROM push_subscriptions WHERE endpoint = ?", String.class, endpoint);
    assertThat(owner).isEqualTo(aliceId);

    // Alice deletes her own subscription.
    mockMvc
        .perform(
            delete("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"endpoint\":\"" + endpoint + "\"}"))
        .andExpect(status().isNoContent());

    count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM push_subscriptions", Integer.class);
    assertThat(count).isEqualTo(0);

    // Unauthenticated delete rejected.
    mockMvc
        .perform(
            delete("/api/push/subscriptions")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"endpoint\":\"" + endpoint + "\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  // --- Test 3b: Delete by id is ownership-scoped and hides other users' rows ---

  @Test
  void deleteByIdIsOwnershipScoped() throws Exception {
    String endpoint = "https://push.example.com/sub/by-id";
    subscribe(aliceCookie, endpoint);
    String id =
        jdbcTemplate.queryForObject(
            "SELECT id FROM push_subscriptions WHERE endpoint = ?", String.class, endpoint);
    assertThat(id).isNotNull();

    // Unauthenticated delete by id rejected.
    mockMvc
        .perform(delete("/api/push/subscriptions/" + id))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    // Bob deleting Alice's subscription by id: 404, row remains.
    mockMvc
        .perform(delete("/api/push/subscriptions/" + id).cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PUSH_SUBSCRIPTION_NOT_FOUND"));
    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM push_subscriptions", Integer.class);
    assertThat(count).isEqualTo(1);

    // Missing id: 404.
    mockMvc
        .perform(delete("/api/push/subscriptions/no-such-id").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PUSH_SUBSCRIPTION_NOT_FOUND"));

    // Alice deletes her own subscription by id.
    mockMvc
        .perform(delete("/api/push/subscriptions/" + id).cookie(aliceCookie))
        .andExpect(status().isNoContent());
    count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM push_subscriptions", Integer.class);
    assertThat(count).isEqualTo(0);
  }

  // --- Test 5: Test send delivered updates success and counts ---

  @Test
  void testSendDeliveredUpdatesSuccessAndCounts() throws Exception {
    String e1 = "https://push.example.com/sub/e1";
    String e2 = "https://push.example.com/sub/e2";
    subscribe(aliceCookie, e1);
    subscribe(aliceCookie, e2);

    mockMvc
        .perform(post("/api/push/test").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.delivered").value(2))
        .andExpect(jsonPath("$.failed").value(0));

    // Both rows have last_success_at non-null and failure_count 0.
    Integer successCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM push_subscriptions WHERE last_success_at IS NOT NULL AND failure_count = 0",
            Integer.class);
    assertThat(successCount).isEqualTo(2);

    // Payload is the generic test payload with tag and url, no private data.
    assertThat(fakeTransport.sentCalls).hasSize(2);
    for (FakePushTransport.SendCall call : fakeTransport.sentCalls) {
      assertThat(call.payload())
          .isEqualTo(
              "{\"type\":\"test\",\"title\":\"Scanister\",\"body\":\"Test notification\","
                  + "\"tag\":\"scanister-test\",\"url\":\"/\"}");
    }

    // Fake transport called for both endpoints.
    List<String> endpoints =
        fakeTransport.sentCalls.stream().map(FakePushTransport.SendCall::endpoint).toList();
    assertThat(endpoints).containsExactlyInAnyOrder(e1, e2);
  }

  // --- Test 6: Test send gone disables and other failures increment ---

  @Test
  void testSendGoneDisablesAndOtherFailuresIncrement() throws Exception {
    String e3 = "https://push.example.com/sub/e3";
    String e4 = "https://push.example.com/sub/e4";
    String e5 = "https://push.example.com/sub/e5";
    String e6 = "https://push.example.com/sub/e6";

    fakeTransport.setStatus(e3, 410);
    fakeTransport.setStatus(e4, 404);
    fakeTransport.setStatus(e5, 500);
    fakeTransport.setStatus(e6, 201);

    subscribe(aliceCookie, e3);
    subscribe(aliceCookie, e4);
    subscribe(aliceCookie, e5);
    subscribe(aliceCookie, e6);

    mockMvc
        .perform(post("/api/push/test").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.delivered").value(1))
        .andExpect(jsonPath("$.failed").value(3));

    // E3 (410) and E4 (404): disabled_at non-null.
    String e3Disabled =
        jdbcTemplate.queryForObject(
            "SELECT disabled_at FROM push_subscriptions WHERE endpoint = ?", String.class, e3);
    assertThat(e3Disabled).isNotNull();

    String e4Disabled =
        jdbcTemplate.queryForObject(
            "SELECT disabled_at FROM push_subscriptions WHERE endpoint = ?", String.class, e4);
    assertThat(e4Disabled).isNotNull();

    // E5 (500): failure_count 1, disabled_at null.
    Integer e5Failures =
        jdbcTemplate.queryForObject(
            "SELECT failure_count FROM push_subscriptions WHERE endpoint = ?", Integer.class, e5);
    assertThat(e5Failures).isEqualTo(1);

    String e5Disabled =
        jdbcTemplate.queryForObject(
            "SELECT disabled_at FROM push_subscriptions WHERE endpoint = ?", String.class, e5);
    assertThat(e5Disabled).isNull();

    // E6 (201): last_success_at non-null.
    String e6Success =
        jdbcTemplate.queryForObject(
            "SELECT last_success_at FROM push_subscriptions WHERE endpoint = ?", String.class, e6);
    assertThat(e6Success).isNotNull();

    // Second test send: only E5 and E6 are active (E3/E4 disabled).
    int callsBeforeSecondSend = fakeTransport.sentCalls.size();

    mockMvc
        .perform(post("/api/push/test").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.delivered").value(1))
        .andExpect(jsonPath("$.failed").value(1));

    // Fake calls increased by exactly 2 (E5 and E6 only).
    assertThat(fakeTransport.sentCalls.size()).isEqualTo(callsBeforeSecondSend + 2);

    // E5 failure_count is now 2.
    Integer e5FailuresAfter =
        jdbcTemplate.queryForObject(
            "SELECT failure_count FROM push_subscriptions WHERE endpoint = ?", Integer.class, e5);
    assertThat(e5FailuresAfter).isEqualTo(2);

    // No subscriptions -> 404 NO_PUSH_SUBSCRIPTION.
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    mockMvc
        .perform(post("/api/push/test").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("NO_PUSH_SUBSCRIPTION"));
  }

  // --- Test 7: Push test logs do not contain subscription secrets ---

  @Test
  @ExtendWith(OutputCaptureExtension.class)
  void pushTestLogsDoNotContainSubscriptionSecrets(CapturedOutput output) throws Exception {
    String secretEndpoint = "https://push.example.com/secret-token-abc";
    String p256dhSecret = "p256dh-secret-xyz";
    String authSecret = "auth-secret-999";

    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\""
                        + secretEndpoint
                        + "\",\"keys\":{\"p256dh\":\""
                        + p256dhSecret
                        + "\",\"auth\":\""
                        + authSecret
                        + "\"}}"))
        .andExpect(status().isOk());

    mockMvc.perform(post("/api/push/test").cookie(aliceCookie)).andExpect(status().isOk());

    String captured = output.getAll();
    assertThat(captured).doesNotContain("secret-token-abc");
    assertThat(captured).doesNotContain(p256dhSecret);
    assertThat(captured).doesNotContain(authSecret);
  }

  @Test
  void subscribeRejectsPrivateAndNonDefaultPortEndpoints() throws Exception {
    for (String endpoint :
        List.of(
            "https://127.0.0.1/sub",
            "https://10.0.0.1/sub",
            "https://192.168.1.1/sub",
            "https://169.254.1.1/sub",
            "https://[::1]/sub",
            "https://localhost/sub",
            "https://push.example.com:8443/sub",
            "https://user@push.example.com/sub")) {
      mockMvc
          .perform(
              post("/api/push/subscriptions")
                  .cookie(aliceCookie)
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(
                      "{\"endpoint\":\""
                          + endpoint
                          + "\",\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}}"))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }
  }

  @Test
  void subscribeCapReachedAtTwenty() throws Exception {
    for (int i = 0; i < 20; i++) {
      subscribe(aliceCookie, "https://push.example.com/cap/" + i);
    }
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\"https://push.example.com/cap/20\","
                        + "\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("PUSH_SUBSCRIPTION_LIMIT_REACHED"));
    // Re-subscribing an existing endpoint still works at the cap.
    subscribe(aliceCookie, "https://push.example.com/cap/0");
  }

  @Test
  void testSendRateLimitedPerUserAndResetsAfterWindow() throws Exception {
    subscribe(aliceCookie, "https://push.example.com/rate/1");
    for (int i = 0; i < 5; i++) {
      mockMvc.perform(post("/api/push/test").cookie(aliceCookie)).andExpect(status().isOk());
    }
    mockMvc
        .perform(post("/api/push/test").cookie(aliceCookie))
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.error.code").value("RATE_LIMITED"));
    clock.advance(java.time.Duration.ofSeconds(60));
    mockMvc.perform(post("/api/push/test").cookie(aliceCookie)).andExpect(status().isOk());
  }

  @Test
  void conditionalUpsertGuardRejectsMismatchedKeysAndAllowsMatchedAndSameUser() {
    String endpoint = "https://push.example.com/guard/1";
    PushSubscriptionRepository.PushSubscription aliceRow =
        new PushSubscriptionRepository.PushSubscription(
            "guard-alice", aliceId, endpoint, "alice-k", "alice-a", 0, null, null, START);
    assertThat(subscriptionRepository.upsertIfAllowed(aliceRow)).isEqualTo(1);

    // Cross-user with different keys: 0 rows, row untouched.
    PushSubscriptionRepository.PushSubscription bobDifferent =
        new PushSubscriptionRepository.PushSubscription(
            "guard-bob", bobId, endpoint, "bob-k", "bob-a", 0, null, null, START);
    assertThat(subscriptionRepository.upsertIfAllowed(bobDifferent)).isEqualTo(0);
    var afterConflict = subscriptionRepository.findByEndpoint(endpoint);
    assertThat(afterConflict).isPresent();
    assertThat(afterConflict.get().userId()).isEqualTo(aliceId);
    assertThat(afterConflict.get().p256dh()).isEqualTo("alice-k");

    // Cross-user with identical keys: reassigns.
    PushSubscriptionRepository.PushSubscription bobSameKeys =
        new PushSubscriptionRepository.PushSubscription(
            "guard-bob2", bobId, endpoint, "alice-k", "alice-a", 0, null, null, START);
    assertThat(subscriptionRepository.upsertIfAllowed(bobSameKeys)).isEqualTo(1);
    assertThat(subscriptionRepository.findByEndpoint(endpoint).get().userId()).isEqualTo(bobId);

    // Same user updates keys.
    PushSubscriptionRepository.PushSubscription bobUpdated =
        new PushSubscriptionRepository.PushSubscription(
            "guard-bob3", bobId, endpoint, "new-k", "new-a", 0, null, null, START);
    assertThat(subscriptionRepository.upsertIfAllowed(bobUpdated)).isEqualTo(1);
    var updated = subscriptionRepository.findByEndpoint(endpoint).get();
    assertThat(updated.userId()).isEqualTo(bobId);
    assertThat(updated.p256dh()).isEqualTo("new-k");
    assertThat(updated.auth()).isEqualTo("new-a");
  }

  // --- Helpers ---

  private void subscribe(Cookie cookie, String endpoint) throws Exception {
    mockMvc
        .perform(
            post("/api/push/subscriptions")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"endpoint\":\""
                        + endpoint
                        + "\",\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}}"))
        .andExpect(status().isOk());
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-push-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
