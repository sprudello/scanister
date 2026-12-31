package ch.sprudello.scanister.points;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import com.jayway.jsonpath.JsonPath;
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
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for group ranking API (E4-S2). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(RankingIntegrationTest.RankingTestConfiguration.class)
class RankingIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class RankingTestConfiguration {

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
  @Autowired private RankingService rankingService;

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

    // Clear tables in FK-safe order.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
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

    // Clear auth tables.
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");

    clock.set(START);

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);

    // Clear sync_changes from user inserts.
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- Test 1: Authentication, ordering, and tie-breaks ---

  @Test
  void authOrderingAndTieBreaks() throws Exception {
    // Unauthenticated request returns 401 with UNAUTHENTICATED error code.
    mockMvc
        .perform(get("/api/ranking"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    // Disable setUp's bob so M is controlled.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);

    // Create controlled users with specific created_at timestamps for tie-breaking.
    clock.set(START.plus(Duration.ofHours(1)));
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());

    clock.set(START.plus(Duration.ofHours(2)));
    String daveId = userRepository.insert("Dave", "MEMBER", clock.instant());

    clock.set(START.plus(Duration.ofMinutes(150)));
    String eveId = userRepository.insert("Eve", "MEMBER", clock.instant());

    clock.set(START.plus(Duration.ofHours(3)));
    String frankId = userRepository.insert("Frank", "MEMBER", clock.instant());
    String ginaId = userRepository.insert("Gina", "MEMBER", clock.instant());

    // M=6 active (alice, carol, dave, eve, frank, gina).

    // Create brand/flavour/editions via alice.
    String brandId = createBrand(aliceCookie, "Ranking Tie Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionA = createEdition(aliceCookie, flavourId, "Edition A");
    String editionB = createEdition(aliceCookie, flavourId, "Edition B");
    String editionE = createEdition(aliceCookie, flavourId, "Edition E");
    String editionD1 = createEdition(aliceCookie, flavourId, "Edition D1");
    String editionD2 = createEdition(aliceCookie, flavourId, "Edition D2");
    String editionD3 = createEdition(aliceCookie, flavourId, "Edition D3");

    // Alice discovers A (earliest). Score R(1,6)=5 + bonus10=15, discoveries1.
    String alicePhotoA = insertPhoto(editionA, aliceId);
    createFindViaApi(aliceCookie, editionA, alicePhotoA, "2026-01-01T09:00:00Z");

    // Carol discovers B. Score R(1,6)=5 + bonus10=15, discoveries1.
    String carolPhotoB = insertPhoto(editionB, carolId);
    createFindViaApi(sessionCookie(carolId), editionB, carolPhotoB, "2026-01-01T09:15:00Z");

    // Dave gets 3 photo-less finds (no bonus). Score 3*5=15, discoveries0.
    insertFindNoPhotoSql(editionD1, daveId, Instant.parse("2026-01-01T09:20:00Z"));
    insertFindNoPhotoSql(editionD2, daveId, Instant.parse("2026-01-01T09:25:00Z"));
    insertFindNoPhotoSql(editionD3, daveId, Instant.parse("2026-01-01T09:30:00Z"));

    // Eve discovers E. Score R(1,6)=5 + bonus10=15, discoveries1.
    String evePhotoE = insertPhoto(editionE, eveId);
    createFindViaApi(sessionCookie(eveId), editionE, evePhotoE, "2026-01-01T09:45:00Z");

    // Frank and Gina have no finds. Score 0, discoveries0.

    // GET /api/ranking with alice cookie.
    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.length()").value(6))
        // Rank 1: Alice (15 points, 1 discovery, created START).
        .andExpect(jsonPath("$[0].rank").value(1))
        .andExpect(jsonPath("$[0].userId").value(aliceId))
        .andExpect(jsonPath("$[0].displayName").value("Alice"))
        .andExpect(jsonPath("$[0].role").value("ADMIN"))
        .andExpect(jsonPath("$[0].user.id").value(aliceId))
        .andExpect(jsonPath("$[0].user.displayName").value("Alice"))
        .andExpect(jsonPath("$[0].user.role").value("ADMIN"))
        .andExpect(jsonPath("$[0].points").value(15))
        .andExpect(jsonPath("$[0].ownedCount").value(1))
        .andExpect(jsonPath("$[0].discoveries").value(1))
        .andExpect(jsonPath("$[0].isCurrentUser").value(true))
        // Rank 2: Carol (15 points, 1 discovery, created START+1h).
        .andExpect(jsonPath("$[1].rank").value(2))
        .andExpect(jsonPath("$[1].userId").value(carolId))
        .andExpect(jsonPath("$[1].displayName").value("Carol"))
        .andExpect(jsonPath("$[1].role").value("MEMBER"))
        .andExpect(jsonPath("$[1].points").value(15))
        .andExpect(jsonPath("$[1].ownedCount").value(1))
        .andExpect(jsonPath("$[1].discoveries").value(1))
        .andExpect(jsonPath("$[1].isCurrentUser").value(false))
        // Rank 3: Eve (15 points, 1 discovery, created START+150min).
        // Discoveries tie-break beats Dave despite Dave created earlier.
        .andExpect(jsonPath("$[2].rank").value(3))
        .andExpect(jsonPath("$[2].userId").value(eveId))
        .andExpect(jsonPath("$[2].displayName").value("Eve"))
        .andExpect(jsonPath("$[2].role").value("MEMBER"))
        .andExpect(jsonPath("$[2].points").value(15))
        .andExpect(jsonPath("$[2].ownedCount").value(1))
        .andExpect(jsonPath("$[2].discoveries").value(1))
        .andExpect(jsonPath("$[2].isCurrentUser").value(false))
        // Rank 4: Dave (15 points, 0 discoveries).
        .andExpect(jsonPath("$[3].rank").value(4))
        .andExpect(jsonPath("$[3].userId").value(daveId))
        .andExpect(jsonPath("$[3].displayName").value("Dave"))
        .andExpect(jsonPath("$[3].role").value("MEMBER"))
        .andExpect(jsonPath("$[3].points").value(15))
        .andExpect(jsonPath("$[3].ownedCount").value(3))
        .andExpect(jsonPath("$[3].discoveries").value(0))
        .andExpect(jsonPath("$[3].isCurrentUser").value(false));

    // Rank 5/6: Frank and Gina (both 0 points, same created_at) ordered by user id asc.
    List<String> frankGinaIds =
        jdbcTemplate.queryForList(
            "SELECT id FROM users WHERE id IN (?, ?) ORDER BY id", String.class, frankId, ginaId);
    String lowerFrankGinaId = frankGinaIds.get(0);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        // Rank 5: lower user id.
        .andExpect(jsonPath("$[4].rank").value(5))
        .andExpect(jsonPath("$[4].userId").value(lowerFrankGinaId))
        .andExpect(jsonPath("$[4].points").value(0))
        .andExpect(jsonPath("$[4].ownedCount").value(0))
        .andExpect(jsonPath("$[4].discoveries").value(0))
        // Rank 6: higher user id.
        .andExpect(jsonPath("$[5].rank").value(6))
        .andExpect(
            jsonPath("$[5].userId").value(lowerFrankGinaId.equals(frankId) ? ginaId : frankId))
        .andExpect(jsonPath("$[5].points").value(0))
        .andExpect(jsonPath("$[5].ownedCount").value(0))
        .andExpect(jsonPath("$[5].discoveries").value(0));

    // Verify calling as carol flags carol only.
    mockMvc
        .perform(get("/api/ranking").cookie(sessionCookie(carolId)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].isCurrentUser").value(false))
        .andExpect(jsonPath("$[1].isCurrentUser").value(true))
        .andExpect(jsonPath("$[2].isCurrentUser").value(false));
  }

  // --- Test 2: Mutations and exclusions ---

  @Test
  void rankingReflectsMutationsAndExclusions() throws Exception {
    // Active setUp alice+bob M=2. Create brand/flavour/editions via alice.
    String brandId = createBrand(aliceCookie, "Mutation Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionA = createEdition(aliceCookie, flavourId, "Edition A");
    String editionB = createEdition(aliceCookie, flavourId, "Edition B");

    // Initial ranking: 2 entries both 0 points. Order created_at same START then id asc.
    List<String> aliceBobIds =
        jdbcTemplate.queryForList(
            "SELECT id FROM users WHERE id IN (?, ?) ORDER BY id", String.class, aliceId, bobId);
    String lowerAliceBobId = aliceBobIds.get(0);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].userId").value(lowerAliceBobId))
        .andExpect(jsonPath("$[0].points").value(0))
        .andExpect(jsonPath("$[1].userId").value(lowerAliceBobId.equals(aliceId) ? bobId : aliceId))
        .andExpect(jsonPath("$[1].points").value(0));

    // Insert carol active (clock advance 1h first so she's created later).
    clock.advance(Duration.ofHours(1));
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(3))
        .andExpect(jsonPath("$[2].userId").value(carolId))
        .andExpect(jsonPath("$[2].points").value(0))
        .andExpect(jsonPath("$[2].ownedCount").value(0))
        .andExpect(jsonPath("$[2].discoveries").value(0));

    // Bob finds A. M=3 k=1 -> rarity 5 + bonus10 = 15, discoveries1, owned1.
    String bobPhotoA = insertPhoto(editionA, bobId);
    createFindViaApi(bobCookie, editionA, bobPhotoA, "2026-01-01T09:00:00Z");

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(
            jsonPath("$[?(@.userId=='" + bobId + "')].rank")
                .value(org.hamcrest.Matchers.hasItem(1)))
        .andExpect(
            jsonPath("$[?(@.userId=='" + bobId + "')].points")
                .value(org.hamcrest.Matchers.hasItem(15)))
        .andExpect(
            jsonPath("$[?(@.userId=='" + bobId + "')].discoveries")
                .value(org.hamcrest.Matchers.hasItem(1)))
        .andExpect(
            jsonPath("$[?(@.userId=='" + bobId + "')].ownedCount")
                .value(org.hamcrest.Matchers.hasItem(1)));

    // Alice finds B. M=3 k=1 -> rarity 5 + bonus10 = 15, discoveries1.
    String alicePhotoB = insertPhoto(editionB, aliceId);
    createFindViaApi(aliceCookie, editionB, alicePhotoB, "2026-01-01T09:30:00Z");

    // Bob & Alice both 15/1/created START same -> id tie. Carol rank3 0.
    String higherAliceBobId = lowerAliceBobId.equals(aliceId) ? bobId : aliceId;
    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(3))
        .andExpect(jsonPath("$[0].rank").value(1))
        .andExpect(jsonPath("$[0].userId").value(lowerAliceBobId))
        .andExpect(jsonPath("$[0].points").value(15))
        .andExpect(jsonPath("$[0].discoveries").value(1))
        .andExpect(jsonPath("$[0].ownedCount").value(1))
        .andExpect(jsonPath("$[1].rank").value(2))
        .andExpect(jsonPath("$[1].userId").value(higherAliceBobId))
        .andExpect(jsonPath("$[1].points").value(15))
        .andExpect(jsonPath("$[1].discoveries").value(1))
        .andExpect(jsonPath("$[1].ownedCount").value(1))
        .andExpect(jsonPath("$[2].rank").value(3))
        .andExpect(jsonPath("$[2].userId").value(carolId))
        .andExpect(jsonPath("$[2].points").value(0))
        .andExpect(jsonPath("$[2].discoveries").value(0))
        .andExpect(jsonPath("$[2].ownedCount").value(0));

    // Merge A (source bob) into B (target alice). Cluster k=2 M=3 rarity R(2,3)=3.
    // Bob earliest bonus10 => Bob 13 discoveries1; Alice 3 discoveries0; Carol 0.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionA + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionB + "\"}"))
        .andExpect(status().isOk());

    String mergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, editionA);
    assertThat(mergeId).isNotNull();

    // Ranking order: Bob1 Alice2 Carol3. Assert points/ownedCount1/discoveries.
    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].userId").value(bobId))
        .andExpect(jsonPath("$[0].points").value(13))
        .andExpect(jsonPath("$[0].ownedCount").value(1))
        .andExpect(jsonPath("$[0].discoveries").value(1))
        .andExpect(jsonPath("$[1].userId").value(aliceId))
        .andExpect(jsonPath("$[1].points").value(3))
        .andExpect(jsonPath("$[1].ownedCount").value(1))
        .andExpect(jsonPath("$[1].discoveries").value(0))
        .andExpect(jsonPath("$[2].userId").value(carolId))
        .andExpect(jsonPath("$[2].points").value(0));

    // Undo merge. Bob A 15/1, Alice B 15/1, tie by id; Carol3.
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(3))
        .andExpect(jsonPath("$[0].rank").value(1))
        .andExpect(jsonPath("$[0].userId").value(lowerAliceBobId))
        .andExpect(jsonPath("$[0].points").value(15))
        .andExpect(jsonPath("$[0].discoveries").value(1))
        .andExpect(jsonPath("$[0].ownedCount").value(1))
        .andExpect(jsonPath("$[1].rank").value(2))
        .andExpect(jsonPath("$[1].userId").value(higherAliceBobId))
        .andExpect(jsonPath("$[1].points").value(15))
        .andExpect(jsonPath("$[1].discoveries").value(1))
        .andExpect(jsonPath("$[1].ownedCount").value(1))
        .andExpect(jsonPath("$[2].rank").value(3))
        .andExpect(jsonPath("$[2].userId").value(carolId))
        .andExpect(jsonPath("$[2].points").value(0))
        .andExpect(jsonPath("$[2].discoveries").value(0))
        .andExpect(jsonPath("$[2].ownedCount").value(0));

    // Disable Bob via SQL disabled_at now -> GET ranking aliceCookie length2 (alice,carol).
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2));

    // M=2 -> Alice B solo rarity R(1,2)=5 score15.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15));

    // Enable Bob SQL disabled_at=NULL -> length3 bob returns with expected points.
    jdbcTemplate.update("UPDATE users SET disabled_at = NULL WHERE id = ?", bobId);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(3));

    // Verify bob present with expected points (A bonus10; merge recomputed earliest Bob stays10;
    // undo split A Bob10; so Bob score15 disc1). Exact order restored: lowerAliceBobId rank1,
    // higherAliceBobId rank2, carolId rank3.
    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(3))
        .andExpect(jsonPath("$[0].rank").value(1))
        .andExpect(jsonPath("$[0].userId").value(lowerAliceBobId))
        .andExpect(jsonPath("$[0].points").value(15))
        .andExpect(jsonPath("$[0].discoveries").value(1))
        .andExpect(jsonPath("$[0].ownedCount").value(1))
        .andExpect(jsonPath("$[1].rank").value(2))
        .andExpect(jsonPath("$[1].userId").value(higherAliceBobId))
        .andExpect(jsonPath("$[1].points").value(15))
        .andExpect(jsonPath("$[1].discoveries").value(1))
        .andExpect(jsonPath("$[1].ownedCount").value(1))
        .andExpect(jsonPath("$[2].rank").value(3))
        .andExpect(jsonPath("$[2].userId").value(carolId))
        .andExpect(jsonPath("$[2].points").value(0))
        .andExpect(jsonPath("$[2].discoveries").value(0))
        .andExpect(jsonPath("$[2].ownedCount").value(0));

    // Bob entry nested user summary.
    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(
            jsonPath("$[?(@.userId=='" + bobId + "')].user.id")
                .value(org.hamcrest.Matchers.hasItem(bobId)))
        .andExpect(
            jsonPath("$[?(@.userId=='" + bobId + "')].user.displayName")
                .value(org.hamcrest.Matchers.hasItem("Bob")))
        .andExpect(
            jsonPath("$[?(@.userId=='" + bobId + "')].user.role")
                .value(org.hamcrest.Matchers.hasItem("MEMBER")));

    // Delete Bob via SQL -> GET ranking length2; bob absent (former member excluded).
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ?, display_name = 'Former member', deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        bobId);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2));

    // Disable/delete Carol -> excluded.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ?, deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        carolId);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1));

    // Add new member dave via userRepository.insert -> appears last 0 points.
    String daveId = userRepository.insert("Dave", "MEMBER", clock.instant());

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[1].userId").value(daveId))
        .andExpect(jsonPath("$[1].points").value(0));

    // Then disable+delete dave excluded.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ?, deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        daveId);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1));
  }

  // --- Test 3: All members see same ranking and ranks match points/me ---

  @Test
  void allMembersSeeSameRankingAndRanksMatchPointsMe() throws Exception {
    // Active alice,bob + create carol active M=3.
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);

    // Create brand/flavour/editions via alice.
    String brandId = createBrand(aliceCookie, "Consistency Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionA = createEdition(aliceCookie, flavourId, "Edition A");
    String editionB = createEdition(aliceCookie, flavourId, "Edition B");

    // Alice finds A 09:00. Bob finds B 09:15 and also A 09:30 (Bob owns both).
    String alicePhotoA = insertPhoto(editionA, aliceId);
    createFindViaApi(aliceCookie, editionA, alicePhotoA, "2026-01-01T09:00:00Z");

    String bobPhotoB = insertPhoto(editionB, bobId);
    createFindViaApi(bobCookie, editionB, bobPhotoB, "2026-01-01T09:15:00Z");

    String bobPhotoA = insertPhoto(editionA, bobId);
    createFindViaApi(bobCookie, editionA, bobPhotoA, "2026-01-01T09:30:00Z");

    // For A k=2 M=3 rarity3, Alice bonus10 => Alice score 3+10=13.
    // Bob A rarity3 no bonus + B solo rarity5 bonus10 = 18 discoveries1.
    // Carol0. Verify expected via ranking/points/me rather than hardcode.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(13))
        .andExpect(jsonPath("$.rank").value(2));

    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(18))
        .andExpect(jsonPath("$.rank").value(1));

    mockMvc
        .perform(get("/api/points/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(0))
        .andExpect(jsonPath("$.rank").value(3));

    // GET /api/ranking with aliceCookie, bobCookie, carolCookie: compare ordered userId/points/
    // ownedCount/discoveries/rank arrays equal ignoring isCurrentUser; each caller has
    // isCurrentUser true only on own entry.
    String aliceRankingBody =
        mockMvc
            .perform(get("/api/ranking").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andReturn()
            .getResponse()
            .getContentAsString();

    String bobRankingBody =
        mockMvc
            .perform(get("/api/ranking").cookie(bobCookie))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andReturn()
            .getResponse()
            .getContentAsString();

    String carolRankingBody =
        mockMvc
            .perform(get("/api/ranking").cookie(carolCookie))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "private, no-store"))
            .andReturn()
            .getResponse()
            .getContentAsString();

    List<Map<String, Object>> aliceRanking = JsonPath.read(aliceRankingBody, "$");
    List<Map<String, Object>> bobRanking = JsonPath.read(bobRankingBody, "$");
    List<Map<String, Object>> carolRanking = JsonPath.read(carolRankingBody, "$");

    // Compare ordered arrays ignoring isCurrentUser.
    assertThat(aliceRanking).hasSize(3);
    assertThat(bobRanking).hasSize(3);
    assertThat(carolRanking).hasSize(3);

    for (int i = 0; i < 3; i++) {
      Map<String, Object> aliceEntry = aliceRanking.get(i);
      Map<String, Object> bobEntry = bobRanking.get(i);
      Map<String, Object> carolEntry = carolRanking.get(i);

      assertThat(aliceEntry).containsEntry("rank", i + 1);
      assertThat(bobEntry).containsEntry("rank", i + 1);
      assertThat(carolEntry).containsEntry("rank", i + 1);

      assertThat(aliceEntry).containsEntry("userId", bobEntry.get("userId"));
      assertThat(aliceEntry).containsEntry("userId", carolEntry.get("userId"));

      assertThat(aliceEntry).containsEntry("points", bobEntry.get("points"));
      assertThat(aliceEntry).containsEntry("points", carolEntry.get("points"));

      assertThat(aliceEntry).containsEntry("ownedCount", bobEntry.get("ownedCount"));
      assertThat(aliceEntry).containsEntry("ownedCount", carolEntry.get("ownedCount"));

      assertThat(aliceEntry).containsEntry("discoveries", bobEntry.get("discoveries"));
      assertThat(aliceEntry).containsEntry("discoveries", carolEntry.get("discoveries"));

      assertThat(aliceEntry).containsEntry("displayName", bobEntry.get("displayName"));
      assertThat(aliceEntry).containsEntry("displayName", carolEntry.get("displayName"));

      assertThat(aliceEntry).containsEntry("role", bobEntry.get("role"));
      assertThat(aliceEntry).containsEntry("role", carolEntry.get("role"));

      assertThat(aliceEntry).containsEntry("user", bobEntry.get("user"));
      assertThat(aliceEntry).containsEntry("user", carolEntry.get("user"));
    }

    // First entry (Bob) and second entry (Alice) nested user values.
    Map<String, Object> firstUser = (Map<String, Object>) aliceRanking.get(0).get("user");
    assertThat(firstUser).containsEntry("id", bobId);
    assertThat(firstUser).containsEntry("displayName", "Bob");
    assertThat(firstUser).containsEntry("role", "MEMBER");

    Map<String, Object> secondUser = (Map<String, Object>) aliceRanking.get(1).get("user");
    assertThat(secondUser).containsEntry("id", aliceId);
    assertThat(secondUser).containsEntry("displayName", "Alice");
    assertThat(secondUser).containsEntry("role", "ADMIN");

    // Each caller has isCurrentUser true only on own entry.
    assertThat(aliceRanking.stream().filter(e -> Boolean.TRUE.equals(e.get("isCurrentUser"))))
        .hasSize(1);
    assertThat(bobRanking.stream().filter(e -> Boolean.TRUE.equals(e.get("isCurrentUser"))))
        .hasSize(1);
    assertThat(carolRanking.stream().filter(e -> Boolean.TRUE.equals(e.get("isCurrentUser"))))
        .hasSize(1);

    // For each of alice,bob,carol GET /api/points/me own cookie: score equals ranking entry points;
    // rank equals entry rank; discoveries equals entry discoveries; breakdown length equals entry
    // ownedCount (alice1, bob2, carol0); activeMembers3.
    String aliceMeBody =
        mockMvc
            .perform(get("/api/points/me").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    Map<String, Object> aliceMe = JsonPath.read(aliceMeBody, "$");

    String bobMeBody =
        mockMvc
            .perform(get("/api/points/me").cookie(bobCookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    Map<String, Object> bobMe = JsonPath.read(bobMeBody, "$");

    String carolMeBody =
        mockMvc
            .perform(get("/api/points/me").cookie(carolCookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    Map<String, Object> carolMe = JsonPath.read(carolMeBody, "$");

    assertThat(aliceMe).containsEntry("activeMembers", 3);
    assertThat(bobMe).containsEntry("activeMembers", 3);
    assertThat(carolMe).containsEntry("activeMembers", 3);

    // Find alice's entry in ranking and compare.
    Map<String, Object> aliceRankingEntry =
        aliceRanking.stream()
            .filter(e -> aliceId.equals(e.get("userId")))
            .findFirst()
            .orElseThrow();
    assertThat(aliceMe).containsEntry("score", aliceRankingEntry.get("points"));
    assertThat(aliceMe).containsEntry("rank", aliceRankingEntry.get("rank"));
    assertThat(aliceMe).containsEntry("discoveries", aliceRankingEntry.get("discoveries"));
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> aliceBreakdown = (List<Map<String, Object>>) aliceMe.get("breakdown");
    assertThat(aliceBreakdown).hasSize((Integer) aliceRankingEntry.get("ownedCount"));

    // Find bob's entry in ranking and compare.
    Map<String, Object> bobRankingEntry =
        bobRanking.stream().filter(e -> bobId.equals(e.get("userId"))).findFirst().orElseThrow();
    assertThat(bobMe).containsEntry("score", bobRankingEntry.get("points"));
    assertThat(bobMe).containsEntry("rank", bobRankingEntry.get("rank"));
    assertThat(bobMe).containsEntry("discoveries", bobRankingEntry.get("discoveries"));
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> bobBreakdown = (List<Map<String, Object>>) bobMe.get("breakdown");
    assertThat(bobBreakdown).hasSize((Integer) bobRankingEntry.get("ownedCount"));

    // Find carol's entry in ranking and compare.
    Map<String, Object> carolRankingEntry =
        carolRanking.stream()
            .filter(e -> carolId.equals(e.get("userId")))
            .findFirst()
            .orElseThrow();
    assertThat(carolMe).containsEntry("score", carolRankingEntry.get("points"));
    assertThat(carolMe).containsEntry("rank", carolRankingEntry.get("rank"));
    assertThat(carolMe).containsEntry("discoveries", carolRankingEntry.get("discoveries"));
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> carolBreakdown = (List<Map<String, Object>>) carolMe.get("breakdown");
    assertThat(carolBreakdown).hasSize((Integer) carolRankingEntry.get("ownedCount"));

    // Repeat GET ranking same caller twice identical entries.
    String aliceRankingBody2 =
        mockMvc
            .perform(get("/api/ranking").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    List<Map<String, Object>> aliceRanking2 = JsonPath.read(aliceRankingBody2, "$");
    assertThat(aliceRanking2).isEqualTo(aliceRanking);
  }

  // --- Test 4: Empty group direct service ---

  @Test
  void emptyGroupDirectService() throws Exception {
    // Disable alice and bob via SQL disabled_at now (no active users).
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id IN (?, ?)",
        Timestamps.format(clock.instant()),
        aliceId,
        bobId);

    // Call rankingService.ranking(aliceId) assert empty list.
    List<Map<String, Object>> emptyRanking = rankingService.ranking(aliceId);
    assertThat(emptyRanking).isEmpty();

    // Insert one active user via userRepository.insert "Zoe" MEMBER.
    String zoeId = userRepository.insert("Zoe", "MEMBER", clock.instant());

    // Assert rankingService.ranking("x") length1 entry Zoe rank1 points0 ownedCount0 discoveries0
    // isCurrentUser false.
    List<Map<String, Object>> singleRanking = rankingService.ranking("x");
    assertThat(singleRanking).hasSize(1);

    Map<String, Object> zoeEntry = singleRanking.get(0);
    assertThat(zoeEntry).containsEntry("rank", 1);
    assertThat(zoeEntry).containsEntry("userId", zoeId);
    assertThat(zoeEntry).containsEntry("displayName", "Zoe");
    assertThat(zoeEntry).containsEntry("role", "MEMBER");
    assertThat(zoeEntry).containsEntry("points", 0);
    assertThat(zoeEntry).containsEntry("ownedCount", 0);
    assertThat(zoeEntry).containsEntry("discoveries", 0);
    assertThat(zoeEntry).containsEntry("isCurrentUser", false);

    @SuppressWarnings("unchecked")
    Map<String, Object> zoeUser = (Map<String, Object>) zoeEntry.get("user");
    assertThat(zoeUser).containsEntry("id", zoeId);
    assertThat(zoeUser).containsEntry("displayName", "Zoe");
    assertThat(zoeUser).containsEntry("role", "MEMBER");
  }

  // --- Test 5: Edition delete/restore changes ranking ---

  @Test
  void editionDeleteRestoreChangesRanking() throws Exception {
    // Active alice+bob M=2. Create brand/flavour/edition X via alice.
    String brandId = createBrand(aliceCookie, "Delete Restore Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionX = createEdition(aliceCookie, flavourId, "Edition X");

    // Alice discovers X 09:00. M=2 k=1 -> rarity5 + bonus10 = 15, discoveries1, owned1.
    String alicePhotoX = insertPhoto(editionX, aliceId);
    createFindViaApi(aliceCookie, editionX, alicePhotoX, "2026-01-01T09:00:00Z");

    // Initial ranking: alice rank1 15/1 owned1 disc1; bob rank2 0.
    List<String> aliceBobIds =
        jdbcTemplate.queryForList(
            "SELECT id FROM users WHERE id IN (?, ?) ORDER BY id", String.class, aliceId, bobId);
    String lowerAliceBobId = aliceBobIds.get(0);

    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].userId").value(aliceId))
        .andExpect(jsonPath("$[0].points").value(15))
        .andExpect(jsonPath("$[0].ownedCount").value(1))
        .andExpect(jsonPath("$[0].discoveries").value(1))
        .andExpect(jsonPath("$[1].userId").value(bobId))
        .andExpect(jsonPath("$[1].points").value(0))
        .andExpect(jsonPath("$[1].ownedCount").value(0));

    // Admin deletes edition X via aliceCookie.
    mockMvc
        .perform(post("/api/admin/editions/" + editionX + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Ranking after delete: both 0 points, order by created_at (same START) then id asc.
    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].userId").value(lowerAliceBobId))
        .andExpect(jsonPath("$[0].points").value(0))
        .andExpect(jsonPath("$[0].ownedCount").value(0))
        .andExpect(jsonPath("$[0].discoveries").value(0))
        .andExpect(jsonPath("$[1].userId").value(lowerAliceBobId.equals(aliceId) ? bobId : aliceId))
        .andExpect(jsonPath("$[1].points").value(0))
        .andExpect(jsonPath("$[1].ownedCount").value(0))
        .andExpect(jsonPath("$[1].discoveries").value(0));

    // Admin restores edition X via aliceCookie.
    mockMvc
        .perform(post("/api/admin/editions/" + editionX + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Ranking after restore: alice rank1 15/1 owned1 disc1; bob rank2 0.
    mockMvc
        .perform(get("/api/ranking").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].userId").value(aliceId))
        .andExpect(jsonPath("$[0].points").value(15))
        .andExpect(jsonPath("$[0].ownedCount").value(1))
        .andExpect(jsonPath("$[0].discoveries").value(1))
        .andExpect(jsonPath("$[1].userId").value(bobId))
        .andExpect(jsonPath("$[1].points").value(0))
        .andExpect(jsonPath("$[1].ownedCount").value(0));
  }

  // --- Helper methods ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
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
    String body =
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + photoId
            + "\","
            + "\"clientFoundAt\":\""
            + clientFoundAt
            + "\"}";
    mockMvc
        .perform(
            post("/api/finds").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().isOk());
  }

  private void insertFindNoPhotoSql(String editionId, String userId, Instant effective) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, NULL, NULL, ?, ?, 0, ?)",
        id,
        editionId,
        userId,
        Timestamps.format(effective),
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-ranking-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-ranking-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
