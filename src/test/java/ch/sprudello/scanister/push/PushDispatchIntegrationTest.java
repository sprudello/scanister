package ch.sprudello.scanister.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import ch.sprudello.scanister.feed.FeedService;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import javax.imageio.ImageIO;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for bundled push dispatch after committed mutations (E7-S4). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost",
      "scanister.push.vapid-public-key=test-public-key",
      "scanister.push.vapid-private-key=test-private-key",
      "scanister.push.vapid-subject=mailto:test@example.com",
      "scanister.push.cooldown-minutes=15"
    })
@Import(PushDispatchIntegrationTest.DispatchTestConfiguration.class)
class PushDispatchIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  static class FakePushTransport implements PushTransport {

    final List<SendCall> sentCalls = Collections.synchronizedList(new ArrayList<>());
    final Map<String, Integer> statusMap = new ConcurrentHashMap<>();
    final java.util.Set<String> throwingEndpoints = ConcurrentHashMap.newKeySet();
    volatile Runnable onSend;
    volatile String throwingMessage;

    @Override
    public DeliveryResult send(String endpoint, String p256dh, String auth, String payload) {
      sentCalls.add(new SendCall(endpoint, p256dh, auth, payload));
      Runnable hook = onSend;
      if (hook != null) {
        hook.run();
      }
      if (throwingEndpoints.contains(endpoint)) {
        throw new RuntimeException(
            throwingMessage != null ? throwingMessage : "simulated push failure");
      }
      return new DeliveryResult(statusMap.getOrDefault(endpoint, 201));
    }

    void reset() {
      sentCalls.clear();
      statusMap.clear();
      throwingEndpoints.clear();
      onSend = null;
      throwingMessage = null;
    }

    record SendCall(String endpoint, String p256dh, String auth, String payload) {}
  }

  @TestConfiguration
  static class DispatchTestConfiguration {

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

    /** Helper that wires before/afterMutation and then rolls back, for the rollback test. */
    static class RollbackHelper {
      private final FeedService feedService;

      RollbackHelper(FeedService feedService) {
        this.feedService = feedService;
      }

      @Transactional
      public void runAndRollback() {
        feedService.beforeMutation();
        feedService.afterMutation();
        throw new IllegalStateException("simulated rollback");
      }
    }

    @Bean
    RollbackHelper rollbackHelper(FeedService feedService) {
      return new RollbackHelper(feedService);
    }
  }

  private MockMvc mockMvc;
  @Autowired private WebApplicationContext webApplicationContext;
  @Autowired private RequestLoggingFilter requestLoggingFilter;
  @Autowired private AuthFilter authFilter;
  @Autowired private PushDispatchFilter pushDispatchFilter;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private MutableClock clock;
  @Autowired private UserRepository userRepository;
  @Autowired private SessionService sessionService;
  @Autowired private FakePushTransport fakeTransport;
  @Autowired private PushProperties pushProperties;
  @Autowired private PushDispatchService dispatchService;
  @Autowired private PushDispatchSignal dispatchSignal;
  @Autowired private NotificationPreferencesRepository preferencesRepository;

  @Autowired
  private PushDispatchIntegrationTest.DispatchTestConfiguration.RollbackHelper rollbackHelper;

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;
  private final AtomicInteger brandCounter = new AtomicInteger();

  @BeforeEach
  void setUp() throws IOException {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter, pushDispatchFilter)
            .build();
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM users");
    clock.set(START);
    pushProperties.setCooldownMinutes(15);
    fakeTransport.reset();

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(aliceId));
    bobCookie = new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(bobId));
    cleanPhotosDir();
  }

  @AfterAll
  static void cleanup() throws IOException {
    try (var stream = Files.list(PHOTOS_DIR)) {
      for (Path file : stream.toList()) {
        Files.deleteIfExists(file);
      }
    } catch (IOException ignored) {
      // Best effort.
    }
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
    Files.deleteIfExists(PHOTOS_DIR);
  }

  @Test
  void sendsDigestWithExactPayloadAndMarksLastNotified() throws Exception {
    insertPreferences(bobId, true, true, true, true, null);
    String endpoint = insertSubscription(bobId, "https://push.example.com/bob-1");
    // One event exactly at user creation (inclusive lower bound).
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    insertEvent("e2", "DISCOVERY", aliceId, "Alice", START.plus(Duration.ofMinutes(1)));
    insertEvent("e3", "FIND", aliceId, "Alice", START.plus(Duration.ofMinutes(1)));
    insertEvent("e4", "ACHIEVEMENT", aliceId, "Alice", START.plus(Duration.ofMinutes(1)));
    insertEvent("e5", "FIRST_PLACE_TAKEOVER", aliceId, "Alice", START.plus(Duration.ofMinutes(1)));
    insertEvent("e6", "FIRST_PLACE_TAKEOVER", aliceId, "Alice", START.plus(Duration.ofMinutes(1)));

    clock.advance(Duration.ofMinutes(2));
    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    FakePushTransport.SendCall call = fakeTransport.sentCalls.get(0);
    assertThat(call.endpoint()).isEqualTo(endpoint);
    assertThat(call.payload())
        .isEqualTo(
            "{\"type\":\"digest\",\"title\":\"Scanister\",\"body\":\"2 discoveries, 1 new find,"
                + " 1 achievement and 2 ranking changes\",\"tag\":\"scanister-digest\","
                + "\"url\":\"/feed\"}");
    assertThat(lastNotifiedAt(bobId))
        .isEqualTo(Timestamps.format(START.plus(Duration.ofMinutes(2))));
    assertThat(subscriptionFailureCount(endpoint)).isZero();
    assertThat(subscriptionLastSuccessAt(endpoint))
        .isEqualTo(Timestamps.format(START.plus(Duration.ofMinutes(2))));
    // Visible on a fresh connection (dispatch autocommits, no held transaction).
    assertThat(freshConnectionLastNotifiedAt(bobId))
        .isEqualTo(Timestamps.format(START.plus(Duration.ofMinutes(2))));
  }

  @Test
  void twoPartJoinAndSingularLabels() throws Exception {
    insertPreferences(bobId, true, true, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    insertEvent("e2", "FIND", aliceId, "Alice", START);

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload())
        .contains("\"body\":\"1 discovery and 1 new find\"");
  }

  @Test
  void categoryFilteringOnlyCountsEnabledCategories() throws Exception {
    insertPreferences(bobId, false, true, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    insertEvent("e2", "FIND", aliceId, "Alice", START);
    insertEvent("e3", "ACHIEVEMENT", aliceId, "Alice", START);

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 new find\"");
  }

  @Test
  void actorExclusionExcludesOwnEventsButIncludesFormerMemberEvents() throws Exception {
    insertPreferences(bobId, true, true, true, true, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "FIND", bobId, "Bob", START);
    insertEvent("e2", "FIND", null, "Former member", START);

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 new find\"");
  }

  @Test
  void cooldownSkipsBeforeBoundaryAndSendsExactlyAtBoundary() throws Exception {
    insertPreferences(bobId, true, false, false, false, Timestamps.format(START));
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START.plus(Duration.ofMinutes(1)));

    clock.set(START.plus(Duration.ofMinutes(14)).plusSeconds(59));
    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));

    clock.set(START.plus(Duration.ofMinutes(15)));
    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(lastNotifiedAt(bobId))
        .isEqualTo(Timestamps.format(START.plus(Duration.ofMinutes(15))));
  }

  @Test
  void cooldownZeroAlwaysEligible() throws Exception {
    pushProperties.setCooldownMinutes(0);
    try {
      insertPreferences(
          bobId, true, false, false, false, Timestamps.format(START.minus(Duration.ofMinutes(1))));
      insertSubscription(bobId, "https://push.example.com/bob-1");
      insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

      triggerBrandMutation(aliceCookie);

      assertThat(fakeTransport.sentCalls).hasSize(1);
    } finally {
      pushProperties.setCooldownMinutes(15);
    }
  }

  @Test
  void noEligibleEventsSkipsWithoutMarking() throws Exception {
    insertPreferences(bobId, true, true, true, true, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(lastNotifiedAt(bobId)).isNull();
  }

  @Test
  void futureCreatedAtEventInsertedBeforeCutoffIsIncluded() throws Exception {
    // The rowid cutoff, not created_at <= now, bounds pending events: an event already
    // inserted before dispatch is included even with a future created_at (clock rollback).
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START.plus(Duration.ofHours(1)));

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 discovery\"");
  }

  @Test
  void strictRowidLowerBoundExcludesAlreadyNotifiedEvent() throws Exception {
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    insertPreferencesWithRowid(
        bobId, true, false, false, false, Timestamps.format(START), eventRowid("e1"));
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e2", "DISCOVERY", aliceId, "Alice", START.plus(Duration.ofSeconds(1)));

    clock.advance(Duration.ofMinutes(15));
    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 discovery\"");
  }

  @Test
  void legacyRowWithoutRowidFallsBackToStrictCreatedAtLowerBound() throws Exception {
    insertPreferences(bobId, true, false, false, false, Timestamps.format(START));
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    insertEvent("e2", "DISCOVERY", aliceId, "Alice", START.plus(Duration.ofSeconds(1)));

    clock.advance(Duration.ofMinutes(15));
    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 discovery\"");
  }

  @Test
  void failedAttemptMarksLastNotifiedAndEventsAreNotResent() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    String endpoint = insertSubscription(bobId, "https://push.example.com/bob-1");
    fakeTransport.statusMap.put(endpoint, 500);
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(subscriptionFailureCount(endpoint)).isEqualTo(1);
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));

    clock.advance(Duration.ofMinutes(15));
    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).hasSize(1);
  }

  @Test
  void mixedStatusesHandleSuccessGoneAndThrowingSubscriptions() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    String ok = insertSubscription(bobId, "https://push.example.com/ok");
    String gone404 = insertSubscription(bobId, "https://push.example.com/gone404");
    String gone410 = insertSubscription(bobId, "https://push.example.com/gone410");
    String boom = insertSubscription(bobId, "https://push.example.com/boom");
    fakeTransport.statusMap.put(ok, 201);
    fakeTransport.statusMap.put(gone404, 404);
    fakeTransport.statusMap.put(gone410, 410);
    fakeTransport.throwingEndpoints.add(boom);
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(4);
    assertThat(subscriptionLastSuccessAt(ok)).isEqualTo(Timestamps.format(START));
    assertThat(subscriptionFailureCount(ok)).isZero();
    assertThat(subscriptionDisabledAt(gone404)).isEqualTo(Timestamps.format(START));
    assertThat(subscriptionFailureCount(gone404)).isEqualTo(1);
    assertThat(subscriptionDisabledAt(gone410)).isEqualTo(Timestamps.format(START));
    assertThat(subscriptionFailureCount(gone410)).isEqualTo(1);
    assertThat(subscriptionDisabledAt(boom)).isNull();
    assertThat(subscriptionFailureCount(boom)).isEqualTo(1);
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));
  }

  @Test
  void throwingTransportStillReturnsSuccessAndMarksAttempt() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    String endpoint = insertSubscription(bobId, "https://push.example.com/boom");
    fakeTransport.throwingEndpoints.add(endpoint);
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(subscriptionFailureCount(endpoint)).isEqualTo(1);
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));
  }

  @Test
  void eventCreatedDuringSendAtSameInstantStaysPendingForNextDispatch() throws Exception {
    // The late event is inserted during the send with created_at exactly equal to the
    // dispatch instant (same millisecond): its rowid is above the cutoff, so it is not
    // dropped by the claim and is included in the next dispatch.
    insertPreferences(bobId, true, true, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    AtomicBoolean inserted = new AtomicBoolean(false);
    fakeTransport.onSend =
        () -> {
          if (inserted.compareAndSet(false, true)) {
            insertEvent("e-late", "FIND", aliceId, "Alice", clock.instant());
          }
        };

    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 discovery\"");
    assertThat(lastNotifiedRowid(bobId)).isEqualTo(eventRowid("e1"));

    clock.advance(Duration.ofMinutes(15));
    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).hasSize(2);
    assertThat(fakeTransport.sentCalls.get(1).payload()).contains("\"body\":\"1 new find\"");
  }

  @Test
  void failedMutationDoesNotDispatchAndNextMutationStillDispatches() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");

    String name = "Rollback Brand " + brandCounter.incrementAndGet();
    createBrand(aliceCookie, name);
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    fakeTransport.sentCalls.clear();
    // Duplicate brand -> 409, no commit, no dispatch.
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"" + name + "\"}"))
        .andExpect(status().isConflict());
    assertThat(fakeTransport.sentCalls).isEmpty();

    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).hasSize(1);
  }

  @Test
  void wishlistAddDoesNotDispatch() throws Exception {
    String brandId = createBrand(aliceCookie, "Wishlist Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Wishlist Edition");
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    fakeTransport.sentCalls.clear();

    mockMvc.perform(put("/api/wishlist/" + editionId).cookie(bobCookie)).andExpect(status().isOk());

    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(lastNotifiedAt(bobId)).isNull();
  }

  @Test
  void disabledAndDeletedUsersAreSkipped() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(START), bobId);

    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).isEmpty();

    jdbcTemplate.update(
        "UPDATE users SET disabled_at = NULL, deleted_at = ? WHERE id = ?",
        Timestamps.format(START),
        bobId);
    triggerBrandMutation(aliceCookie);
    assertThat(fakeTransport.sentCalls).isEmpty();
  }

  @Test
  void unconfiguredPushIsNoOp() throws Exception {
    String oldPublic = pushProperties.getVapidPublicKey();
    String oldPrivate = pushProperties.getVapidPrivateKey();
    try {
      pushProperties.setVapidPublicKey("");
      pushProperties.setVapidPrivateKey("");
      insertPreferences(bobId, true, false, false, false, null);
      insertSubscription(bobId, "https://push.example.com/bob-1");
      insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

      triggerBrandMutation(aliceCookie);

      assertThat(fakeTransport.sentCalls).isEmpty();
      assertThat(lastNotifiedAt(bobId)).isNull();
    } finally {
      pushProperties.setVapidPublicKey(oldPublic);
      pushProperties.setVapidPrivateKey(oldPrivate);
    }
  }

  @Test
  void syncCreateFindDispatchesOneDigest() throws Exception {
    String brandId = createBrand(aliceCookie, "Sync Dispatch Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Sync Dispatch Edition");
    insertPreferences(bobId, true, true, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    fakeTransport.sentCalls.clear();

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_FIND",
            "{\"editionId\":\"" + editionId + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}",
            photoJson(800, 600, 200, 150));
    postMutation(aliceCookie, body, "applied");

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 discovery\"");
  }

  @Test
  void syncCreateEditionFindDispatchesOneDigest() throws Exception {
    String brandId = createBrand(aliceCookie, "Nested Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    insertPreferences(bobId, true, true, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    fakeTransport.sentCalls.clear();

    String body =
        mutationBody(
            UUID.randomUUID().toString(),
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\""
                + flavourId
                + "\",\"name\":\"Nested Edition\",\"source\":\"OPEN_FOOD_FACTS\","
                + "\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}",
            photoJson(800, 600, 200, 150));
    postMutation(aliceCookie, body, "applied");

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(fakeTransport.sentCalls.get(0).payload()).contains("\"body\":\"1 discovery\"");
  }

  @Test
  void dispatchDeadlineSkipsRemainingSubscriptions() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    String first = insertSubscription(bobId, "https://push.example.com/first");
    String second = insertSubscription(bobId, "https://push.example.com/second");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    AtomicBoolean advanced = new AtomicBoolean(false);
    fakeTransport.onSend =
        () -> {
          if (advanced.compareAndSet(false, true)) {
            clock.advance(Duration.ofSeconds(21));
          }
        };

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    String sentEndpoint = fakeTransport.sentCalls.get(0).endpoint();
    String unsentEndpoint = sentEndpoint.equals(first) ? second : first;
    assertThat(subscriptionLastSuccessAt(unsentEndpoint)).isNull();
    assertThat(subscriptionFailureCount(unsentEndpoint)).isZero();
    // The claim was already made before sending, so the attempt is still marked.
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));
  }

  @Test
  void dispatchDeadlineSkipsRemainingRecipients() throws Exception {
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    insertPreferences(bobId, true, false, false, false, null);
    insertPreferences(carolId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertSubscription(carolId, "https://push.example.com/carol-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    AtomicBoolean advanced = new AtomicBoolean(false);
    fakeTransport.onSend =
        () -> {
          if (advanced.compareAndSet(false, true)) {
            clock.advance(Duration.ofSeconds(21));
          }
        };

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    // Exactly one recipient was claimed; the other was skipped by the deadline.
    assertThat((lastNotifiedAt(bobId) != null ? 1 : 0) + (lastNotifiedAt(carolId) != null ? 1 : 0))
        .isEqualTo(1);
  }

  @Test
  void concurrentDispatchesClaimRecipientOnlyOnce() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    CountDownLatch sendEntered = new CountDownLatch(1);
    CountDownLatch releaseSend = new CountDownLatch(1);
    AtomicBoolean firstSend = new AtomicBoolean(false);
    fakeTransport.onSend =
        () -> {
          if (firstSend.compareAndSet(false, true)) {
            sendEntered.countDown();
            try {
              releaseSend.await(10, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
              Thread.currentThread().interrupt();
              throw new RuntimeException(e);
            }
          }
        };

    Thread first = new Thread(dispatchService::dispatchPendingNotificationsSafely);
    first.start();
    assertThat(sendEntered.await(10, TimeUnit.SECONDS)).isTrue();
    // The first dispatch has claimed the recipient and is blocked in the transport send.
    Thread second = new Thread(dispatchService::dispatchPendingNotificationsSafely);
    second.start();
    second.join(10_000);
    assertThat(second.isAlive()).isFalse();
    releaseSend.countDown();
    first.join(10_000);
    assertThat(first.isAlive()).isFalse();

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));
    assertThat(lastNotifiedRowid(bobId)).isEqualTo(eventRowid("e1"));
  }

  @Test
  void claimDispatchWithZeroCooldownOnlyOneClaimFromSameSnapshotWins() {
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    insertEvent("e2", "DISCOVERY", aliceId, "Alice", START.plus(Duration.ofSeconds(1)));
    long firstRowid = eventRowid("e1");
    long secondRowid = eventRowid("e2");
    insertPreferencesWithRowid(
        bobId,
        true,
        false,
        false,
        false,
        Timestamps.format(START.minus(Duration.ofMinutes(1))),
        firstRowid);

    // With a zero cooldown the instant checks alone would let a second dispatch from the
    // same snapshot claim again; the snapshot watermark guard must reject it.
    assertThat(
            preferencesRepository.claimDispatch(
                bobId, START, secondRowid, Duration.ZERO, firstRowid))
        .isEqualTo(1);
    assertThat(
            preferencesRepository.claimDispatch(
                bobId, START, secondRowid, Duration.ZERO, firstRowid))
        .isZero();

    assertThat(lastNotifiedRowid(bobId)).isEqualTo(secondRowid);
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));
  }

  @Test
  void claimDispatchSecondCallWithSameSnapshotReturnsZero() {
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    long rowid = eventRowid("e1");
    // Legacy row: last_notified_at set but no rowid watermark yet (NULL snapshot).
    insertPreferencesWithRowid(bobId, true, false, false, false, Timestamps.format(START), null);

    assertThat(
            preferencesRepository.claimDispatch(
                bobId, START.plus(Duration.ofMinutes(15)), rowid, Duration.ofMinutes(15), null))
        .isEqualTo(1);
    // Same (stale) snapshot inside the cooldown window: the 0-row path must not move
    // the stored instant or watermark.
    assertThat(
            preferencesRepository.claimDispatch(
                bobId, START.plus(Duration.ofMinutes(16)), rowid, Duration.ofMinutes(15), null))
        .isZero();

    assertThat(lastNotifiedRowid(bobId)).isEqualTo(rowid);
    assertThat(lastNotifiedAt(bobId))
        .isEqualTo(Timestamps.format(START.plus(Duration.ofMinutes(15))));
  }

  @Test
  void secondDispatchWithoutCooldownAdvanceIsSkipped() {
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

    dispatchService.dispatchPendingNotificationsSafely();
    dispatchService.dispatchPendingNotificationsSafely();

    assertThat(fakeTransport.sentCalls).hasSize(1);
    assertThat(lastNotifiedAt(bobId)).isEqualTo(Timestamps.format(START));
  }

  @Test
  @ExtendWith(OutputCaptureExtension.class)
  void dispatchFailureLogsContainNoSecrets(CapturedOutput output) throws Exception {
    String endpoint = "https://push.example.com/SENTINEL-ENDPOINT-SECRET";
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, endpoint);
    fakeTransport.throwingEndpoints.add(endpoint);
    fakeTransport.throwingMessage =
        "SENTINEL-EXCEPTION endpoint="
            + endpoint
            + " payload=SENTINEL-PAYLOAD user="
            + bobId
            + " name=Alice";
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

    triggerBrandMutation(aliceCookie);

    assertThat(fakeTransport.sentCalls).hasSize(1);
    String captured = output.getAll();
    assertThat(captured).doesNotContain("SENTINEL-ENDPOINT-SECRET");
    assertThat(captured).doesNotContain("SENTINEL-PAYLOAD");
    assertThat(captured).doesNotContain("SENTINEL-EXCEPTION");
    assertThat(captured).doesNotContain(bobId);
    assertThat(captured).doesNotContain("Alice");
  }

  @Test
  void nonApiRequestClearsStaleSignalWithoutDispatching() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    dispatchSignal.markPending();

    mockMvc.perform(get("/health")).andExpect(status().isOk());

    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(dispatchSignal.consumeAndClear()).isFalse();
    assertThat(lastNotifiedAt(bobId)).isNull();
  }

  @Test
  void apiRequestClearsStaleSignalAtStartWithoutDispatching() throws Exception {
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    dispatchSignal.markPending();

    mockMvc.perform(get("/api/push/preferences").cookie(bobCookie)).andExpect(status().isOk());

    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(dispatchSignal.consumeAndClear()).isFalse();
    assertThat(lastNotifiedAt(bobId)).isNull();
  }

  @Test
  void rollbackAfterAfterMutationDoesNotMarkSignalOrDispatch() {
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);

    assertThatThrownBy(() -> rollbackHelper.runAndRollback())
        .isInstanceOf(IllegalStateException.class);

    assertThat(dispatchSignal.consumeAndClear()).isFalse();
    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(lastNotifiedAt(bobId)).isNull();
  }

  @Test
  void correctionDoesNotDispatch() throws Exception {
    String brandId = createBrand(aliceCookie, "Correction Brand");
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    fakeTransport.sentCalls.clear();

    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Corrected Brand\"}"))
        .andExpect(status().isOk());

    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(lastNotifiedAt(bobId)).isNull();
  }

  @Test
  void photoUploadDoesNotDispatch() throws Exception {
    String brandId = createBrand(aliceCookie, "Photo Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Photo Edition");
    insertPreferences(bobId, true, false, false, false, null);
    insertSubscription(bobId, "https://push.example.com/bob-1");
    insertEvent("e1", "DISCOVERY", aliceId, "Alice", START);
    fakeTransport.sentCalls.clear();

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isOk());

    assertThat(fakeTransport.sentCalls).isEmpty();
    assertThat(lastNotifiedAt(bobId)).isNull();
  }

  // --- Helpers ---

  private void triggerBrandMutation(Cookie cookie) throws Exception {
    createBrand(cookie, "Dispatch Brand " + brandCounter.incrementAndGet());
  }

  private String createBrand(Cookie cookie, String name) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/brands")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String createFlavour(Cookie cookie, String brandId, String name) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/flavours")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"brandId\":\"" + brandId + "\",\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String createEdition(Cookie cookie, String flavourId, String name) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private void insertPreferences(
      String userId,
      boolean discoveries,
      boolean finds,
      boolean achievements,
      boolean ranking,
      String lastNotifiedAt) {
    insertPreferencesWithRowid(
        userId, discoveries, finds, achievements, ranking, lastNotifiedAt, null);
  }

  private void insertPreferencesWithRowid(
      String userId,
      boolean discoveries,
      boolean finds,
      boolean achievements,
      boolean ranking,
      String lastNotifiedAt,
      Long lastNotifiedRowid) {
    jdbcTemplate.update(
        "INSERT INTO notification_preferences (user_id, discoveries, finds, achievements,"
            + " ranking, last_notified_at, last_notified_rowid) VALUES (?, ?, ?, ?, ?, ?, ?)",
        userId,
        discoveries ? 1 : 0,
        finds ? 1 : 0,
        achievements ? 1 : 0,
        ranking ? 1 : 0,
        lastNotifiedAt,
        lastNotifiedRowid);
  }

  private long eventRowid(String eventId) {
    Long rowid =
        jdbcTemplate.queryForObject(
            "SELECT rowid FROM feed_events WHERE id = ?", Long.class, eventId);
    return rowid == null ? 0L : rowid;
  }

  private Long lastNotifiedRowid(String userId) {
    return jdbcTemplate.query(
        "SELECT last_notified_rowid FROM notification_preferences WHERE user_id = ?",
        rs -> rs.next() ? rs.getObject(1, Long.class) : null,
        userId);
  }

  private String insertSubscription(String userId, String endpoint) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, failure_count,"
            + " disabled_at, last_success_at, created_at) VALUES (?, ?, ?, 'p256dh', 'auth', 0,"
            + " NULL, NULL, ?)",
        id,
        userId,
        endpoint,
        Timestamps.format(clock.instant()));
    return endpoint;
  }

  private void insertEvent(
      String id, String type, String actorUserId, String actorName, Instant createdAt) {
    jdbcTemplate.update(
        "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
            + " edition_name_snapshot, meta_json, created_at) VALUES (?, ?, ?, ?, NULL, NULL,"
            + " '{}', ?)",
        id,
        type,
        actorUserId,
        actorName,
        Timestamps.format(createdAt));
  }

  private String lastNotifiedAt(String userId) {
    return jdbcTemplate.query(
        "SELECT last_notified_at FROM notification_preferences WHERE user_id = ?",
        rs -> rs.next() ? rs.getString(1) : null,
        userId);
  }

  private String freshConnectionLastNotifiedAt(String userId) throws Exception {
    try (var connection = DriverManager.getConnection("jdbc:sqlite:" + DB_FILE);
        var statement =
            connection.prepareStatement(
                "SELECT last_notified_at FROM notification_preferences WHERE user_id = ?")) {
      statement.setString(1, userId);
      try (var rs = statement.executeQuery()) {
        return rs.next() ? rs.getString(1) : null;
      }
    }
  }

  private int subscriptionFailureCount(String endpoint) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT failure_count FROM push_subscriptions WHERE endpoint = ?",
            Integer.class,
            endpoint);
    return count == null ? 0 : count;
  }

  private String subscriptionLastSuccessAt(String endpoint) {
    return jdbcTemplate.query(
        "SELECT last_success_at FROM push_subscriptions WHERE endpoint = ?",
        rs -> rs.next() ? rs.getString(1) : null,
        endpoint);
  }

  private String subscriptionDisabledAt(String endpoint) {
    return jdbcTemplate.query(
        "SELECT disabled_at FROM push_subscriptions WHERE endpoint = ?",
        rs -> rs.next() ? rs.getString(1) : null,
        endpoint);
  }

  private String postMutation(Cookie cookie, String body, String expectedStatus) throws Exception {
    return mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value(expectedStatus))
        .andReturn()
        .getResponse()
        .getContentAsString();
  }

  private String mutationBody(
      String clientMutationId, String type, String payloadJson, String photoJson) {
    StringBuilder body = new StringBuilder("{");
    body.append("\"clientMutationId\":\"").append(clientMutationId).append("\",");
    body.append("\"type\":\"").append(type).append("\",");
    if (payloadJson != null) {
      body.append("\"payload\":").append(payloadJson).append(",");
    }
    if (photoJson != null) {
      body.append("\"photo\":").append(photoJson);
    } else if (body.charAt(body.length() - 1) == ',') {
      body.deleteCharAt(body.length() - 1);
    }
    body.append("}");
    return body.toString();
  }

  private String photoJson(int fullWidth, int fullHeight, int previewWidth, int previewHeight)
      throws IOException {
    return "{\"fullBase64\":\""
        + java.util.Base64.getEncoder().encodeToString(jpegBytes(fullWidth, fullHeight))
        + "\",\"previewBase64\":\""
        + java.util.Base64.getEncoder().encodeToString(jpegBytes(previewWidth, previewHeight))
        + "\"}";
  }

  private static byte[] jpegBytes(int width, int height) throws IOException {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    Random random = new Random(width * 31L + height);
    for (int x = 0; x < width; x++) {
      for (int y = 0; y < height; y++) {
        image.setRGB(x, y, random.nextInt());
      }
    }
    ByteArrayOutputStream baos = new ByteArrayOutputStream();
    ImageIO.write(image, "jpg", baos);
    return baos.toByteArray();
  }

  private void cleanPhotosDir() throws IOException {
    try (var stream = Files.list(PHOTOS_DIR)) {
      for (Path file : stream.toList()) {
        Files.deleteIfExists(file);
      }
    } catch (IOException ignored) {
      // Best effort.
    }
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-push-dispatch-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-push-dispatch-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
