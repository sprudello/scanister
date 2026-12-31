package ch.sprudello.scanister.feed;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.achievement.AchievementDefinition;
import ch.sprudello.scanister.achievement.AchievementRepository;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentMatchers;
import org.mockito.Mockito;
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
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for the feed event log, emission and API (E7-S1). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(FeedIntegrationTest.FeedTestConfiguration.class)
class FeedIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class FeedTestConfiguration {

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
  @Autowired private AchievementRepository achievementRepository;
  @MockitoSpyBean private FeedRepository feedRepositorySpy;

  private final AtomicBoolean failTakeoverInsert = new AtomicBoolean(false);
  private final AtomicBoolean failAchievementInsert = new AtomicBoolean(false);

  @AfterEach
  void restoreFeedInsertSpy() {
    failTakeoverInsert.set(false);
    failAchievementInsert.set(false);
  }

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;

  @BeforeEach
  void setUp() throws IOException {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    // feed_events references users and editions, so it goes before both.
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM achievements WHERE code = 'FEED_SECRET_TEST'");
    jdbcTemplate.update("DELETE FROM achievements WHERE code = 'SECRET_FEED'");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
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
    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
    cleanPhotosDir();
  }

  @AfterAll
  static void cleanup() throws IOException {
    try (var stream = Files.list(PHOTOS_DIR)) {
      for (Path file : stream.toList()) {
        Files.deleteIfExists(file);
      }
    } catch (IOException e) {
      // Best effort cleanup.
    }
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
    Files.deleteIfExists(PHOTOS_DIR);
  }

  // --- Auth and basic discovery/find emission ---

  @Test
  void unauthenticatedFeedReturns401() throws Exception {
    mockMvc
        .perform(get("/api/feed"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  @Test
  void discoveryThenFindNewestFirst() throws Exception {
    String brandId = createBrand(aliceCookie, "Feed Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Edition One");

    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    clock.advance(Duration.ofHours(1));
    createFindViaApi(bobCookie, editionId, insertPhoto(editionId, bobId), "2026-01-01T09:30:00Z");

    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"));

    List<Map<String, Object>> findEvents = findEvents(getFeed(aliceCookie));
    assertThat(findEvents).hasSize(2);
    // Newest first: Bob's FIND, then Alice's DISCOVERY.
    Map<String, Object> bobEvent = findEvents.get(0);
    assertThat(bobEvent.get("type")).isEqualTo("FIND");
    assertThat(bobEvent.get("actorUserId")).isEqualTo(bobId);
    assertThat(bobEvent.get("actorName")).isEqualTo("Bob");
    assertThat(bobEvent.get("editionId")).isEqualTo(editionId);
    assertThat(bobEvent.get("editionName")).isEqualTo("Edition One");
    assertThat(bobEvent.get("editionAvailable")).isEqualTo(true);
    assertThat(bobEvent.get("meta")).isEqualTo(Map.of());
    assertThat(bobEvent.get("createdAt"))
        .isEqualTo(Timestamps.format(START.plus(Duration.ofHours(1))));

    Map<String, Object> aliceEvent = findEvents.get(1);
    assertThat(aliceEvent.get("type")).isEqualTo("DISCOVERY");
    assertThat(aliceEvent.get("actorUserId")).isEqualTo(aliceId);
    assertThat(aliceEvent.get("actorName")).isEqualTo("Alice");
    assertThat(aliceEvent.get("editionId")).isEqualTo(editionId);
    assertThat(aliceEvent.get("editionName")).isEqualTo("Edition One");
    assertThat(aliceEvent.get("editionAvailable")).isEqualTo(true);
    assertThat(aliceEvent.get("meta")).isEqualTo(Map.of());
    assertThat(aliceEvent.get("createdAt")).isEqualTo(Timestamps.format(START));
    assertThat(aliceEvent.get("id")).isNotNull();
  }

  @Test
  void allMembersSeeSameFeed() throws Exception {
    String brandId = createBrand(aliceCookie, "Shared Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Shared Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");

    List<String> aliceIds = eventIds(getFeed(aliceCookie));
    List<String> bobIds = eventIds(getFeed(bobCookie));
    assertThat(bobIds).isNotEmpty();
    assertThat(bobIds).isEqualTo(aliceIds);
  }

  @Test
  void standardEditionSnapshotUsesFlavourName() throws Exception {
    String brandId = createBrand(aliceCookie, "Standard Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Cola Zero");
    String editionId = createStandardEdition(aliceCookie, flavourId);
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");

    List<Map<String, Object>> discoveries = byType(getFeed(aliceCookie), "DISCOVERY");
    assertThat(discoveries).hasSize(1);
    assertThat(discoveries.get(0).get("editionId")).isEqualTo(editionId);
    assertThat(discoveries.get(0).get("editionName")).isEqualTo("Cola Zero");
  }

  // --- Sync emission ---

  @Test
  void syncCreateFindEmitsDiscoveryExactlyOnceOnReplay() throws Exception {
    String brandId = createBrand(aliceCookie, "Sync Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Sync Edition");
    String clientMutationId = UUID.randomUUID().toString();
    String body =
        mutationBody(
            clientMutationId,
            "CREATE_FIND",
            "{\"editionId\":\"" + editionId + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}",
            photoJson(800, 600, 200, 150));

    postMutation(aliceCookie, body, "applied");
    List<Map<String, Object>> discoveries = byType(getFeed(aliceCookie), "DISCOVERY");
    assertThat(discoveries).hasSize(1);
    assertThat(discoveries.get(0).get("actorUserId")).isEqualTo(aliceId);
    assertThat(discoveries.get(0).get("editionId")).isEqualTo(editionId);
    assertThat(discoveries.get(0).get("editionName")).isEqualTo("Sync Edition");
    int totalAfterApply = countFeedEvents();

    postMutation(aliceCookie, body, "replayed");
    assertThat(byType(getFeed(aliceCookie), "DISCOVERY")).hasSize(1);
    assertThat(countFeedEvents()).isEqualTo(totalAfterApply);
  }

  @Test
  void syncCreateEditionFindEmitsDiscoveryExactlyOnceOnReplay() throws Exception {
    String brandId = createBrand(aliceCookie, "Sync Edition Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String clientMutationId = UUID.randomUUID().toString();
    String body =
        mutationBody(
            clientMutationId,
            "CREATE_EDITION_FIND",
            "{\"flavourId\":\""
                + flavourId
                + "\",\"name\":\"Sync Created Edition\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}",
            photoJson(800, 600, 200, 150));

    String first = postMutation(aliceCookie, body, "applied");
    String editionId = (String) JsonPath.read(first, "$.result.id");
    List<Map<String, Object>> discoveries = byType(getFeed(aliceCookie), "DISCOVERY");
    assertThat(discoveries).hasSize(1);
    assertThat(discoveries.get(0).get("editionId")).isEqualTo(editionId);
    assertThat(discoveries.get(0).get("editionName")).isEqualTo("Sync Created Edition");
    int totalAfterApply = countFeedEvents();

    postMutation(aliceCookie, body, "replayed");
    assertThat(byType(getFeed(aliceCookie), "DISCOVERY")).hasSize(1);
    assertThat(countFeedEvents()).isEqualTo(totalAfterApply);
  }

  // --- Achievements ---

  @Test
  void achievementEventsMatchDefinitionAndTriggerEventId() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "FEED_SECRET_TEST",
            "Feed Secret",
            "Secret feed test",
            "star",
            "GOLD",
            true,
            "OWNED_COUNT",
            Map.of("target", 1),
            true,
            999));

    assertThat(byType(getFeed(aliceCookie), "ACHIEVEMENT")).isEmpty();

    String brandId = createBrand(aliceCookie, "Achievement Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Achievement Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");

    List<Map<String, Object>> achievements = byType(getFeed(aliceCookie), "ACHIEVEMENT");
    Map<String, Object> firstCan =
        achievements.stream()
            .filter(e -> "FIRST_CAN".equals(((Map<?, ?>) e.get("meta")).get("code")))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No FIRST_CAN achievement event"));
    assertThat(firstCan.get("actorUserId")).isEqualTo(aliceId);
    assertThat(firstCan.get("actorName")).isEqualTo("Alice");
    assertThat(firstCan.get("editionId")).isNull();
    assertThat(firstCan.get("editionName")).isNull();
    assertThat(firstCan.get("meta"))
        .isEqualTo(
            Map.of("code", "FIRST_CAN", "name", "First Can", "tier", "BRONZE", "icon", "can"));
    assertThat(firstCan.get("createdAt")).isEqualTo(Timestamps.format(START));
    String triggerId =
        jdbcTemplate.queryForObject(
            "SELECT trigger_event_id FROM user_achievements WHERE user_id = ? AND achievement_code = 'FIRST_CAN'",
            String.class,
            aliceId);
    assertThat(triggerId).isEqualTo(firstCan.get("id"));

    // The secret is revealed in meta only after it is earned.
    Map<String, Object> secret =
        achievements.stream()
            .filter(e -> "FEED_SECRET_TEST".equals(((Map<?, ?>) e.get("meta")).get("code")))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No FEED_SECRET_TEST achievement event"));
    assertThat(secret.get("meta"))
        .isEqualTo(
            Map.of(
                "code", "FEED_SECRET_TEST",
                "name", "Feed Secret",
                "tier", "GOLD",
                "icon", "star"));
    String secretTriggerId =
        jdbcTemplate.queryForObject(
            "SELECT trigger_event_id FROM user_achievements WHERE user_id = ? AND achievement_code = 'FEED_SECRET_TEST'",
            String.class,
            aliceId);
    assertThat(secretTriggerId).isEqualTo(secret.get("id"));
  }

  @Test
  void secretAchievementMetaMaskedUntilViewerEarnsIt() throws Exception {
    achievementRepository.upsert(
        new AchievementDefinition(
            "SECRET_FEED",
            "Secret Feed",
            "Secret feed test",
            "star",
            "GOLD",
            true,
            "OWNED_COUNT",
            Map.of("target", 1),
            true,
            999));

    String brandId = createBrand(aliceCookie, "Secret Mask Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String edition1 = createEdition(aliceCookie, flavourId, "Secret Mask Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Secret Mask Edition 2");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");

    // Alice earned it: full meta.
    Map<String, Object> aliceSecret =
        byType(getFeed(aliceCookie), "ACHIEVEMENT").stream()
            .filter(e -> "SECRET_FEED".equals(((Map<?, ?>) e.get("meta")).get("code")))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No SECRET_FEED event for Alice"));
    assertThat(aliceSecret.get("meta"))
        .isEqualTo(
            Map.of("code", "SECRET_FEED", "name", "Secret Feed", "tier", "GOLD", "icon", "star"));
    String secretEventId = (String) aliceSecret.get("id");

    // Bob has not earned it: masked, and no secret details leak in that event.
    String bobRaw = getFeedRaw(bobCookie);
    assertThat(bobRaw).contains("\"meta\":{\"secret\":true}");
    List<Map<String, Object>> bobEvents = JsonPath.read(bobRaw, "$.events");
    Map<String, Object> bobSecret =
        bobEvents.stream()
            .filter(e -> secretEventId.equals(e.get("id")))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No SECRET_FEED event for Bob"));
    assertThat(bobSecret.get("meta")).isEqualTo(Map.of("secret", true));
    assertThat(bobSecret.toString()).doesNotContain("SECRET_FEED", "Secret Feed", "GOLD", "star");
    // Bob's view of a non-secret achievement is unaffected.
    Map<String, Object> bobFirstCan =
        bobEvents.stream()
            .filter(e -> "FIRST_CAN".equals(((Map<?, ?>) e.get("meta")).get("code")))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No FIRST_CAN event for Bob"));
    assertThat(bobFirstCan.get("meta"))
        .isEqualTo(
            Map.of("code", "FIRST_CAN", "name", "First Can", "tier", "BRONZE", "icon", "can"));

    // Once Bob earns the same secret, Alice's event shows full meta to him too.
    createFindViaApi(bobCookie, edition2, insertPhoto(edition2, bobId), "2026-01-01T09:10:00Z");
    Map<String, Object> bobAfter =
        events(getFeed(bobCookie)).stream()
            .filter(e -> secretEventId.equals(e.get("id")))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No SECRET_FEED event after Bob earns it"));
    assertThat(bobAfter.get("meta"))
        .isEqualTo(
            Map.of("code", "SECRET_FEED", "name", "Secret Feed", "tier", "GOLD", "icon", "star"));
  }

  @Test
  void standardEditionSnapshotFallsBackToEditionNameWhenFlavourNameBlank() throws Exception {
    String brandId = createBrand(aliceCookie, "Blank Flavour Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Cola Zero");
    String editionId = createStandardEdition(aliceCookie, flavourId);
    jdbcTemplate.update("UPDATE flavours SET name = '   ' WHERE id = ?", flavourId);
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");

    List<Map<String, Object>> discoveries = byType(getFeed(aliceCookie), "DISCOVERY");
    assertThat(discoveries).hasSize(1);
    assertThat(discoveries.get(0).get("editionName")).isEqualTo("Standard");
  }

  // --- First-place takeover ---

  @Test
  void takeoverLeaderChangeEmitsOnceAndSubsequentFindDoesNot() throws Exception {
    // Only Alice active for the first find, so no takeover can fire.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);
    String brandId = createBrand(aliceCookie, "Takeover Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String edition1 = createEdition(aliceCookie, flavourId, "Takeover Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Takeover Edition 2");
    String edition3 = createEdition(aliceCookie, flavourId, "Takeover Edition 3");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    assertThat(byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER")).isEmpty();

    jdbcTemplate.update("UPDATE users SET disabled_at = NULL WHERE id = ?", bobId);
    // Bob finds Alice's edition: Alice stays #1.
    createFindViaApi(bobCookie, edition1, insertPhoto(edition1, bobId), "2026-01-01T09:10:00Z");
    assertThat(byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER")).isEmpty();

    // Bob discovers a second edition and overtakes Alice (16 vs 15 points).
    createFindViaApi(bobCookie, edition2, insertPhoto(edition2, bobId), "2026-01-01T09:20:00Z");
    List<Map<String, Object>> takeovers = byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER");
    assertThat(takeovers).hasSize(1);
    assertThat(takeovers.get(0).get("actorUserId")).isEqualTo(bobId);
    assertThat(takeovers.get(0).get("actorName")).isEqualTo("Bob");
    assertThat(takeovers.get(0).get("editionId")).isNull();
    assertThat(takeovers.get(0).get("meta")).isEqualTo(Map.of("points", 16));

    // Bob is already #1: another find emits no new takeover.
    createFindViaApi(bobCookie, edition3, insertPhoto(edition3, bobId), "2026-01-01T09:30:00Z");
    assertThat(byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER")).hasSize(1);
  }

  @Test
  void takeoverTieKeepsEarlierCreatedLeader() throws Exception {
    // Disable Bob so only Alice and Carol are ranked; Carol is created later than Alice, so
    // Alice wins every createdAt tie-break deterministically.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);
    clock.advance(Duration.ofHours(1));
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    clock.set(START);
    Cookie carolCookie = sessionCookie(carolId);

    String brandId = createBrand(aliceCookie, "Tie Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String edition1 = createEdition(aliceCookie, flavourId, "Tie Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Tie Edition 2");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    // Carol ties Alice on points and discoveries; Alice was created earlier, so she stays #1.
    createFindViaApi(carolCookie, edition2, insertPhoto(edition2, carolId), "2026-01-01T09:10:00Z");

    assertThat(byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER")).isEmpty();
  }

  @Test
  void takeoverPreviousLeaderDisabledEmitsNone() throws Exception {
    String brandId = createBrand(aliceCookie, "Disabled Leader Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String edition1 = createEdition(aliceCookie, flavourId, "Disabled Leader Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Disabled Leader Edition 2");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, edition2, insertPhoto(edition2, bobId), "2026-01-01T09:10:00Z");
    int takeoversBefore = byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER").size();

    // A second admin disables Alice (an admin cannot disable themself via the API).
    String carolId = userRepository.insert("Carol", "ADMIN", clock.instant());
    mockMvc
        .perform(
            put("/api/admin/users/" + aliceId)
                .cookie(sessionCookie(carolId))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());

    // Bob is now the only ranked member, but the previous #1 was deactivated: no takeover.
    assertThat(byType(getFeed(bobCookie), "FIRST_PLACE_TAKEOVER")).hasSize(takeoversBefore);
    String topUserId = (String) JsonPath.read(getRanking(bobCookie), "$[0].userId");
    assertThat(topUserId).isEqualTo(bobId);
  }

  @Test
  void failedFindEmitsNothingAndKeepsExistingEvents() throws Exception {
    String brandId = createBrand(aliceCookie, "Failure Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Failure Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    int before = countFeedEvents();
    assertThat(before).isPositive();

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + insertPhoto(editionId, aliceId)
                        + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("FIND_ALREADY_EXISTS"));

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + insertPhoto(editionId, aliceId)
                        + "\",\"clientFoundAt\":\"not-a-timestamp\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    assertThat(countFeedEvents()).isEqualTo(before);
    assertThat(byType(getFeed(aliceCookie), "DISCOVERY")).hasSize(1);
  }

  // --- Transaction resource leak regression ---

  @Test
  void failedMutationUnbindsPreviousTopAndTakeoverResources() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"   \"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    assertThat(TransactionSynchronizationManager.hasResource("scanister.feed.previousTopUserId"))
        .isFalse();
    assertThat(TransactionSynchronizationManager.hasResource("scanister.feed.takeoverScheduled"))
        .isFalse();
  }

  @Test
  void failedMutationDoesNotLeaveStalePreviousLeaderForNextFind() throws Exception {
    jdbcTemplate.update(
        "UPDATE users SET created_at = ? WHERE id = ?", Timestamps.format(START), aliceId);
    jdbcTemplate.update(
        "UPDATE users SET created_at = ? WHERE id = ?",
        Timestamps.format(START.plus(Duration.ofHours(1))),
        bobId);
    String brandId = createBrand(aliceCookie, "Stale Leader Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String edition1 = createEdition(aliceCookie, flavourId, "Stale Leader Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Stale Leader Edition 2");
    String edition3 = createEdition(aliceCookie, flavourId, "Stale Leader Edition 3");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, edition2, insertPhoto(edition2, bobId), "2026-01-01T09:10:00Z");
    // Alice is #1 on the created_at tie-break.
    assertThat(byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER")).isEmpty();

    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"   \"}"))
        .andExpect(status().isBadRequest());

    // Change the tie-break so Bob is now #1 before the next mutation starts.
    jdbcTemplate.update(
        "UPDATE users SET created_at = ? WHERE id = ?",
        Timestamps.format(START.minus(Duration.ofHours(1))),
        bobId);

    // Alice overtakes Bob on points; a fresh previous-top capture (Bob) must emit one takeover.
    createFindViaApi(aliceCookie, edition3, insertPhoto(edition3, aliceId), "2026-01-01T09:20:00Z");
    List<Map<String, Object>> takeovers = byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER");
    assertThat(takeovers).hasSize(1);
    assertThat(takeovers.get(0).get("actorUserId")).isEqualTo(aliceId);
    assertThat(takeovers.get(0).get("meta")).isEqualTo(Map.of("points", 30));
  }

  // --- Fail-closed secret masking ---

  @Test
  void achievementMetaWithoutCodeOrUnknownCodeIsMasked() throws Exception {
    String missingCodeId = UUID.randomUUID().toString();
    String unknownCodeId = UUID.randomUUID().toString();
    try {
      jdbcTemplate.update(
          "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
              + " edition_name_snapshot, meta_json, created_at) VALUES (?, 'ACHIEVEMENT', ?,"
              + " 'Alice', NULL, NULL, ?, ?)",
          missingCodeId,
          aliceId,
          "{\"name\":\"Leak\"}",
          Timestamps.format(START));
      jdbcTemplate.update(
          "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
              + " edition_name_snapshot, meta_json, created_at) VALUES (?, 'ACHIEVEMENT', ?,"
              + " 'Alice', NULL, NULL, ?, ?)",
          unknownCodeId,
          aliceId,
          "{\"code\":\"NO_SUCH\",\"name\":\"Leak2\",\"tier\":\"GOLD\",\"icon\":\"star\"}",
          Timestamps.format(START.plus(Duration.ofMinutes(1))));

      String raw = getFeedRaw(aliceCookie);
      assertThat(raw).doesNotContain("Leak", "Leak2", "NO_SUCH");
      List<Map<String, Object>> pageEvents = JsonPath.read(raw, "$.events");
      Map<String, Object> missing =
          pageEvents.stream()
              .filter(e -> missingCodeId.equals(e.get("id")))
              .findFirst()
              .orElseThrow(() -> new AssertionError("Missing-code event not returned"));
      assertThat(missing.get("meta")).isEqualTo(Map.of("secret", true));
      Map<String, Object> unknown =
          pageEvents.stream()
              .filter(e -> unknownCodeId.equals(e.get("id")))
              .findFirst()
              .orElseThrow(() -> new AssertionError("Unknown-code event not returned"));
      assertThat(unknown.get("meta")).isEqualTo(Map.of("secret", true));
    } finally {
      jdbcTemplate.update(
          "DELETE FROM feed_events WHERE id IN (?, ?)", missingCodeId, unknownCodeId);
    }
  }

  // --- Failure isolation ---

  @Test
  @ExtendWith(OutputCaptureExtension.class)
  void takeoverInsertFailureDoesNotBreakLeaderChangingFind(CapturedOutput output) throws Exception {
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);
    String brandId = createBrand(aliceCookie, "Takeover Failure Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String edition1 = createEdition(aliceCookie, flavourId, "Takeover Failure Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Takeover Failure Edition 2");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    jdbcTemplate.update("UPDATE users SET disabled_at = NULL WHERE id = ?", bobId);
    createFindViaApi(bobCookie, edition1, insertPhoto(edition1, bobId), "2026-01-01T09:10:00Z");

    installFeedInsertSpy();
    failTakeoverInsert.set(true);
    try {
      createFindViaApi(bobCookie, edition2, insertPhoto(edition2, bobId), "2026-01-01T09:20:00Z");
    } finally {
      failTakeoverInsert.set(false);
    }

    Map<String, Object> page = getFeed(aliceCookie);
    assertThat(byType(page, "DISCOVERY").stream().anyMatch(e -> bobId.equals(e.get("actorUserId"))))
        .isTrue();
    assertThat(byType(page, "FIRST_PLACE_TAKEOVER")).isEmpty();
    assertThat(output.getAll()).contains("RuntimeException");
    assertThat(output.getAll()).doesNotContain("boom-secret-message");
  }

  @Test
  void achievementHookInsertFailureRollsBackEarnedRowAndLazyReadRetries() throws Exception {
    String brandId = createBrand(aliceCookie, "Hook Failure Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Hook Failure Edition");

    installFeedInsertSpy();
    failAchievementInsert.set(true);
    try {
      createFindViaApi(
          aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    } finally {
      failAchievementInsert.set(false);
    }

    assertThat(byType(getFeed(aliceCookie), "DISCOVERY")).hasSize(1);
    assertThat(byType(getFeed(aliceCookie), "ACHIEVEMENT")).isEmpty();
    Integer firstCanRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM user_achievements WHERE user_id = ? AND achievement_code = 'FIRST_CAN'",
            Integer.class,
            aliceId);
    assertThat(firstCanRows).isEqualTo(0);

    mockMvc.perform(get("/api/achievements/me").cookie(aliceCookie)).andExpect(status().isOk());

    Integer firstCanRowsAfter =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM user_achievements WHERE user_id = ? AND achievement_code = 'FIRST_CAN'",
            Integer.class,
            aliceId);
    assertThat(firstCanRowsAfter).isEqualTo(1);
    assertThat(
            byType(getFeed(aliceCookie), "ACHIEVEMENT").stream()
                .anyMatch(e -> "FIRST_CAN".equals(((Map<?, ?>) e.get("meta")).get("code"))))
        .isTrue();
  }

  // --- Takeover via non-find wired mutation ---

  @Test
  void adminSoftDeleteOfOwnedEditionChangesLeaderAndEmitsOneTakeover() throws Exception {
    jdbcTemplate.update(
        "UPDATE users SET created_at = ? WHERE id = ?", Timestamps.format(START), aliceId);
    jdbcTemplate.update(
        "UPDATE users SET created_at = ? WHERE id = ?",
        Timestamps.format(START.plus(Duration.ofHours(1))),
        bobId);
    String brandId = createBrand(aliceCookie, "Delete Takeover Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String edition1 = createEdition(aliceCookie, flavourId, "Delete Takeover Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Delete Takeover Edition 2");
    String edition3 = createEdition(aliceCookie, flavourId, "Delete Takeover Edition 3");
    createFindViaApi(aliceCookie, edition1, insertPhoto(edition1, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, edition2, insertPhoto(edition2, bobId), "2026-01-01T09:10:00Z");
    createFindViaApi(aliceCookie, edition3, insertPhoto(edition3, aliceId), "2026-01-01T09:20:00Z");
    // Alice 30, Bob 15: Alice is #1.
    assertThat(byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER")).isEmpty();

    // Deleting Alice's edition3 leaves Alice 15, Bob 15: Alice still wins the tie-break.
    mockMvc
        .perform(post("/api/admin/editions/" + edition3 + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER")).isEmpty();

    // Deleting Alice's edition1 leaves Alice 0, Bob 15: Bob becomes #1.
    mockMvc
        .perform(post("/api/admin/editions/" + edition1 + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());
    List<Map<String, Object>> takeovers = byType(getFeed(aliceCookie), "FIRST_PLACE_TAKEOVER");
    assertThat(takeovers).hasSize(1);
    assertThat(takeovers.get(0).get("actorUserId")).isEqualTo(bobId);
    assertThat(takeovers.get(0).get("actorName")).isEqualTo("Bob");
    assertThat(takeovers.get(0).get("meta")).isEqualTo(Map.of("points", 15));
  }

  // --- Snapshots ---

  @Test
  void snapshotsSurviveRenameMergeUndoAndActorRename() throws Exception {
    String brandId = createBrand(aliceCookie, "Snapshot Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Snapshot Flavour");
    String editionA = createEdition(aliceCookie, flavourId, "Snapshot Edition A");
    String editionB = createEdition(aliceCookie, flavourId, "Snapshot Edition B");
    createFindViaApi(aliceCookie, editionA, insertPhoto(editionA, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, editionB, insertPhoto(editionB, bobId), "2026-01-01T09:10:00Z");

    mockMvc
        .perform(
            patch("/api/catalog/editions/" + editionA)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed Edition A\"}"))
        .andExpect(status().isOk());
    mockMvc
        .perform(
            patch("/api/catalog/flavours/" + flavourId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed Flavour\"}"))
        .andExpect(status().isOk());
    mockMvc
        .perform(
            patch("/api/catalog/brands/" + brandId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Renamed Brand\"}"))
        .andExpect(status().isOk());
    userRepository.updateDisplayName(aliceId, "Alicia");

    Map<String, Object> aliceEvent = findEvent(getFeed(aliceCookie), "DISCOVERY", aliceId);
    assertThat(aliceEvent.get("editionName")).isEqualTo("Snapshot Edition A");
    assertThat(aliceEvent.get("actorName")).isEqualTo("Alice");

    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionA + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionB + "\"}"))
        .andExpect(status().isOk());
    // The merged alias event still resolves to the active canonical edition.
    aliceEvent = findEvent(getFeed(aliceCookie), "DISCOVERY", aliceId);
    assertThat(aliceEvent.get("editionId")).isEqualTo(editionA);
    assertThat(aliceEvent.get("editionName")).isEqualTo("Snapshot Edition A");
    assertThat(aliceEvent.get("editionAvailable")).isEqualTo(true);

    String mergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, editionA);
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());
    aliceEvent = findEvent(getFeed(aliceCookie), "DISCOVERY", aliceId);
    assertThat(aliceEvent.get("editionName")).isEqualTo("Snapshot Edition A");
    assertThat(aliceEvent.get("actorName")).isEqualTo("Alice");
    assertThat(aliceEvent.get("editionAvailable")).isEqualTo(true);
  }

  @Test
  void softDeleteHidesAvailabilityAndRestoreRestores() throws Exception {
    String brandId = createBrand(aliceCookie, "Delete Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Delete Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    assertThat(findEvent(getFeed(aliceCookie), "DISCOVERY", aliceId).get("editionAvailable"))
        .isEqualTo(true);

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());
    Map<String, Object> deleted = findEvent(getFeed(aliceCookie), "DISCOVERY", aliceId);
    assertThat(deleted.get("editionAvailable")).isEqualTo(false);
    assertThat(deleted.get("editionName")).isEqualTo("Delete Edition");

    mockMvc
        .perform(post("/api/admin/editions/" + editionId + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());
    assertThat(findEvent(getFeed(aliceCookie), "DISCOVERY", aliceId).get("editionAvailable"))
        .isEqualTo(true);
  }

  @Test
  void accountDeletionAnonymizesPastEvents() throws Exception {
    String brandId = createBrand(aliceCookie, "Deletion Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Deletion Edition");
    createFindViaApi(
        aliceCookie, editionId, insertPhoto(editionId, aliceId), "2026-01-01T09:00:00Z");
    createFindViaApi(bobCookie, editionId, insertPhoto(editionId, bobId), "2026-01-01T09:10:00Z");
    int before = countFeedEvents();

    mockMvc
        .perform(delete("/api/admin/users/" + bobId).cookie(aliceCookie))
        .andExpect(status().isNoContent());

    assertThat(countFeedEvents()).isEqualTo(before);
    Map<String, Object> bobEvent = findEvent(getFeed(aliceCookie), "FIND", null);
    assertThat(bobEvent.get("actorName")).isEqualTo("Former member");
    assertThat(bobEvent.get("actorUserId")).isNull();
    assertThat(bobEvent.get("editionId")).isEqualTo(editionId);
    Map<String, Object> aliceEvent = findEvent(getFeed(aliceCookie), "DISCOVERY", aliceId);
    assertThat(aliceEvent.get("actorName")).isEqualTo("Alice");
    assertThat(aliceEvent.get("actorUserId")).isEqualTo(aliceId);
  }

  // --- Pagination ---

  @Test
  void paginationDefaultLimitCursorTieBreakAndValidation() throws Exception {
    for (int i = 1; i <= 25; i++) {
      jdbcTemplate.update(
          "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
              + " edition_name_snapshot, meta_json, created_at) VALUES (?, 'FIND', ?, 'Alice', NULL,"
              + " NULL, '{}', ?)",
          String.format("e%02d", i),
          aliceId,
          Timestamps.format(START));
    }

    Map<String, Object> first = getFeed(aliceCookie);
    List<Map<String, Object>> firstEvents = events(first);
    assertThat(firstEvents).hasSize(20);
    assertThat(eventIds(first)).containsExactlyElementsOf(expectedIds(25, 6));
    assertThat(first.get("nextCursor")).isNotNull();

    Map<String, Object> second = getFeed(aliceCookie, (String) first.get("nextCursor"), null);
    assertThat(events(second)).hasSize(5);
    assertThat(eventIds(second)).containsExactlyElementsOf(expectedIds(5, 1));
    assertThat(second.get("nextCursor")).isNull();

    Map<String, Object> limited = getFeed(aliceCookie, null, "5");
    assertThat(eventIds(limited)).containsExactlyElementsOf(expectedIds(25, 21));
    assertThat(limited.get("nextCursor")).isNotNull();

    // Bob sees the same first page.
    assertThat(eventIds(getFeed(bobCookie))).isEqualTo(eventIds(first));

    for (String badLimit : List.of("0", "51", "abc")) {
      mockMvc
          .perform(get("/api/feed").cookie(aliceCookie).param("limit", badLimit))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }
    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie).param("before", "!!!"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    String tampered =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString("garbage".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie).param("before", tampered))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void cursorAndLimitValidationHardening() throws Exception {
    for (int i = 1; i <= 3; i++) {
      jdbcTemplate.update(
          "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
              + " edition_name_snapshot, meta_json, created_at) VALUES (?, 'FIND', ?, 'Alice', NULL,"
              + " NULL, '{}', ?)",
          "c" + i,
          aliceId,
          Timestamps.format(START.plus(Duration.ofHours(i))));
    }

    // Blank limit is present but invalid (absent limit defaults to 20).
    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie).param("limit", ""))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Padded base64url cursor is rejected.
    String padded =
        Base64.getUrlEncoder()
            .encodeToString(
                "2026-01-01T11:00:00Z|c2".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    assertThat(padded).endsWith("=");
    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie).param("before", padded))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Oversized and whitespace-containing cursors are rejected.
    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie).param("before", "A".repeat(513)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(get("/api/feed").cookie(aliceCookie).param("before", "ab cd"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // A valid cursor without millis normalizes and returns the correct next page.
    String noMillisCursor =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(
                "2026-01-01T11:00:00Z|c2".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    Map<String, Object> page = getFeed(aliceCookie, noMillisCursor, "10");
    assertThat(eventIds(page)).containsExactly("c1");
    assertThat(page.get("nextCursor")).isNull();
  }

  // --- Helpers ---

  private void installFeedInsertSpy() {
    Mockito.doAnswer(
            invocation -> {
              FeedEvent event = invocation.getArgument(0);
              if (failTakeoverInsert.get() && "FIRST_PLACE_TAKEOVER".equals(event.type())) {
                throw new RuntimeException("boom-secret-message");
              }
              if (failAchievementInsert.get() && "ACHIEVEMENT".equals(event.type())) {
                throw new RuntimeException("boom-secret-message");
              }
              return invocation.callRealMethod();
            })
        .when(feedRepositorySpy)
        .insert(ArgumentMatchers.any(FeedEvent.class));
  }

  private Cookie sessionCookie(String userId) {
    return new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(userId));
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

  private String createStandardEdition(Cookie cookie, String flavourId) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flavourId\":\"" + flavourId + "\",\"editionType\":\"STANDARD\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.id");
  }

  private String insertPhoto(String editionId, String userId) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, 'a.jpg',"
            + " 'a-prev.jpg', 1000, 500, 800, 600, 0, ?)",
        id,
        editionId,
        userId,
        Timestamps.format(clock.instant()));
    return id;
  }

  private void createFindViaApi(
      Cookie cookie, String editionId, String photoId, String clientFoundAt) throws Exception {
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photoId
                        + "\",\"clientFoundAt\":\""
                        + clientFoundAt
                        + "\"}"))
        .andExpect(status().isOk());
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
        + Base64.getEncoder().encodeToString(jpegBytes(fullWidth, fullHeight))
        + "\",\"previewBase64\":\""
        + Base64.getEncoder().encodeToString(jpegBytes(previewWidth, previewHeight))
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

  private Map<String, Object> getFeed(Cookie cookie) throws Exception {
    return getFeed(cookie, null, null);
  }

  private Map<String, Object> getFeed(Cookie cookie, String before, String limit) throws Exception {
    var request = get("/api/feed").cookie(cookie);
    if (before != null) {
      request.param("before", before);
    }
    if (limit != null) {
      request.param("limit", limit);
    }
    String body =
        mockMvc
            .perform(request)
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$");
  }

  private String getFeedRaw(Cookie cookie) throws Exception {
    return mockMvc
        .perform(get("/api/feed").cookie(cookie))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getContentAsString();
  }

  private String getRanking(Cookie cookie) throws Exception {
    return mockMvc
        .perform(get("/api/ranking").cookie(cookie))
        .andExpect(status().isOk())
        .andReturn()
        .getResponse()
        .getContentAsString();
  }

  @SuppressWarnings("unchecked")
  private List<Map<String, Object>> events(Map<String, Object> page) {
    return (List<Map<String, Object>>) page.get("events");
  }

  private List<String> eventIds(Map<String, Object> page) {
    return events(page).stream().map(e -> (String) e.get("id")).toList();
  }

  private List<Map<String, Object>> byType(Map<String, Object> page, String type) {
    return events(page).stream().filter(e -> type.equals(e.get("type"))).toList();
  }

  private List<Map<String, Object>> findEvents(Map<String, Object> page) {
    return events(page).stream()
        .filter(e -> "DISCOVERY".equals(e.get("type")) || "FIND".equals(e.get("type")))
        .toList();
  }

  private Map<String, Object> findEvent(Map<String, Object> page, String type, String actorUserId) {
    return byType(page, type).stream()
        .filter(e ->
            actorUserId == null
                ? e.get("actorUserId") == null
                : actorUserId.equals(e.get("actorUserId")))
        .findFirst()
        .orElseThrow(() -> new AssertionError("No " + type + " event for actor " + actorUserId));
  }

  private List<String> expectedIds(int high, int low) {
    List<String> ids = new java.util.ArrayList<>();
    for (int i = high; i >= low; i--) {
      ids.add(String.format("e%02d", i));
    }
    return ids;
  }

  private int countFeedEvents() {
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM feed_events", Integer.class);
    return count == null ? 0 : count;
  }

  private void cleanPhotosDir() throws IOException {
    try (var stream = Files.list(PHOTOS_DIR)) {
      for (Path file : stream.toList()) {
        Files.deleteIfExists(file);
      }
    }
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-feed-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-feed-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
