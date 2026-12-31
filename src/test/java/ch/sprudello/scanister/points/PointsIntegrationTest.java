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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for points and rarity engine (E4-S1). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(PointsIntegrationTest.PointsTestConfiguration.class)
class PointsIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class PointsTestConfiguration {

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
  @Autowired private PointsService pointsService;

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

  // --- Test 1: Rarity tables and edition points DTO ---

  @Test
  void rarityTablesAndEditionPointsDto() throws Exception {
    // Create carol as third active member.
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);

    // Create brand/flavour/edition via bob.
    String brandId = createBrand(bobCookie, "Points Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Test Edition");

    // Alice discovers the edition (earliest find with photo).
    String alicePhotoId = insertPhoto(editionId, aliceId);
    createFindViaApi(aliceCookie, editionId, alicePhotoId, "2026-01-01T09:00:00Z");

    // Alice points/me: score 15 (rarity 5 + bonus 10), rank 1, discoveries 1.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15))
        .andExpect(jsonPath("$.rank").value(1))
        .andExpect(jsonPath("$.discoveries").value(1))
        .andExpect(jsonPath("$.activeMembers").value(3))
        .andExpect(jsonPath("$.raritySum").value(5))
        .andExpect(jsonPath("$.bonusSum").value(10))
        .andExpect(jsonPath("$.breakdown.length()").value(1))
        .andExpect(jsonPath("$.breakdown[0].editionId").value(editionId))
        .andExpect(jsonPath("$.breakdown[0].editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.breakdown[0].rarity").value(5))
        .andExpect(jsonPath("$.breakdown[0].owners").value(1))
        .andExpect(jsonPath("$.breakdown[0].activeMembers").value(3))
        .andExpect(jsonPath("$.breakdown[0].bonus").value(10))
        .andExpect(jsonPath("$.rarityExplanation").isString());

    // Edition DTO points.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.points.rarity").value(5))
        .andExpect(jsonPath("$.points.ownerCount").value(1))
        .andExpect(jsonPath("$.points.activeMembers").value(3))
        .andExpect(jsonPath("$.points.discovererBonus").value(10))
        .andExpect(jsonPath("$.points.activeBonus").value(true));

    // Flavour editions[0].points.
    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editions.length()").value(1))
        .andExpect(jsonPath("$.editions[0].points.rarity").value(5))
        .andExpect(jsonPath("$.editions[0].points.discovererBonus").value(10));

    // Sync catalog snapshot.
    MvcResult syncResult =
        mockMvc
            .perform(get("/api/sync/catalog").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn();
    String syncBody = syncResult.getResponse().getContentAsString();
    Map<String, Object> syncJson = JsonPath.read(syncBody, "$");
    List<Map<String, Object>> editions = listOfMaps(syncJson.get("editions"));
    Map<String, Object> editionMap = findEditionById(editions, editionId);
    assertThat(editionMap).isNotNull();
    @SuppressWarnings("unchecked")
    Map<String, Object> points = (Map<String, Object>) editionMap.get("points");
    assertThat(points).containsEntry("rarity", 5);
    assertThat(points).containsEntry("ownerCount", 1);
    assertThat(points).containsEntry("activeMembers", 3);
    assertThat(points).containsEntry("discovererBonus", 10);
    assertThat(points).containsEntry("activeBonus", true);

    // Add carol as owner (later find).
    String carolPhotoId = insertPhoto(editionId, carolId);
    createFindViaApi(carolCookie, editionId, carolPhotoId, "2026-01-01T09:30:00Z");

    // Now k=2 M=3 -> rarity 3.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(3))
        .andExpect(jsonPath("$.points.ownerCount").value(2));

    // Alice score 13 (rarity 3 + bonus 10), carol score 3 (rarity 3, no bonus).
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(13))
        .andExpect(jsonPath("$.raritySum").value(3))
        .andExpect(jsonPath("$.bonusSum").value(10));

    mockMvc
        .perform(get("/api/points/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(3))
        .andExpect(jsonPath("$.raritySum").value(3))
        .andExpect(jsonPath("$.bonusSum").value(0));

    // Add bob as owner -> k=3 M=3 -> rarity 1.
    String bobPhotoId = insertPhoto(editionId, bobId);
    createFindViaApi(bobCookie, editionId, bobPhotoId, "2026-01-01T09:45:00Z");

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(1))
        .andExpect(jsonPath("$.points.ownerCount").value(3));

    // Alice score 11 (rarity 1 + bonus 10), carol 1, bob 1.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(11));

    // Unowned edition DTO has zero points.
    String unownedEditionId = createEdition(bobCookie, flavourId, "Unowned Edition");
    mockMvc
        .perform(get("/api/catalog/editions/" + unownedEditionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(0))
        .andExpect(jsonPath("$.points.ownerCount").value(0))
        .andExpect(jsonPath("$.points.activeMembers").value(3))
        .andExpect(jsonPath("$.points.discovererBonus").value(0))
        .andExpect(jsonPath("$.points.activeBonus").value(false));

    // Unauth request returns 401.
    mockMvc.perform(get("/api/points/me")).andExpect(status().isUnauthorized());

    // Authenticated request includes Cache-Control header.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"));
  }

  // --- Test 2: Active member exclusions and new member ---

  @Test
  void activeMemberExclusionsAndNewMember() throws Exception {
    // Create carol as third active member.
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());

    String brandId = createBrand(bobCookie, "Exclusion Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Test Edition");

    // Alice discovers, bob owns.
    String alicePhotoId = insertPhoto(editionId, aliceId);
    createFindViaApi(aliceCookie, editionId, alicePhotoId, "2026-01-01T09:00:00Z");

    String bobPhotoId = insertPhoto(editionId, bobId);
    createFindViaApi(bobCookie, editionId, bobPhotoId, "2026-01-01T09:30:00Z");

    // M=3 k=2 -> rarity 3. Alice score 13 (3+10), bob score 3.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(13))
        .andExpect(jsonPath("$.activeMembers").value(3));

    // Add dave as active member with no finds -> M=4.
    String daveId = userRepository.insert("Dave", "MEMBER", clock.instant());
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.activeMembers").value(4));

    // M=4 k=2 -> rarity 3 (same as before).
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(3))
        .andExpect(jsonPath("$.points.activeMembers").value(4));

    // Add eve -> M=5 k=2 -> rarity 4.
    String eveId = userRepository.insert("Eve", "MEMBER", clock.instant());
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(4));

    // Alice score 14 (rarity 4 + bonus 10), bob 4.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(14));

    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(4));

    // Disable bob -> M=4 k=1 (only alice owns) -> rarity 5.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(5))
        .andExpect(jsonPath("$.points.ownerCount").value(1))
        .andExpect(jsonPath("$.points.activeMembers").value(4));

    // Alice score 15 (rarity 5 + bonus 10).
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15));

    // Re-enable bob -> M=5 k=2 -> rarity 4.
    jdbcTemplate.update("UPDATE users SET disabled_at = NULL WHERE id = ?", bobId);

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(4));

    // Bob score 4 again.
    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(4));

    // Delete bob (disabled + deleted) -> M=4 k=1 -> rarity 5.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ?, deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        bobId);

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(5));
  }

  // --- Test 3: Score breakdown and ranking tie-breaks ---

  @Test
  void scoreBreakdownAndRankingTieBreaks() throws Exception {
    // Create users with controlled created_at for tie-breaking.
    clock.advance(Duration.ofHours(-1));
    String bobEarlyId = userRepository.insert("Bob Early", "MEMBER", clock.instant());
    Cookie bobEarlyCookie = sessionCookie(bobEarlyId);

    clock.set(START);
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);

    // dave and eve with same created_at to test user id tie-break.
    String daveId = userRepository.insert("Dave", "MEMBER", clock.instant());
    String eveId = userRepository.insert("Eve", "MEMBER", clock.instant());

    // Query their ids to determine which is lower (for rank assertion).
    List<String> userIds =
        jdbcTemplate.queryForList(
            "SELECT id FROM users WHERE id IN (?, ?) ORDER BY id", String.class, daveId, eveId);
    String lowerUserId = userIds.get(0);

    String brandId = createBrand(bobCookie, "Ranking Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "Edition A");
    String editionB = createEdition(bobCookie, flavourId, "Edition B");
    String editionU = createEdition(bobCookie, flavourId, "Unowned Edition");

    // Alice discovers A (earlier).
    clock.set(START);
    String alicePhotoA = insertPhoto(editionA, aliceId);
    createFindViaApi(aliceCookie, editionA, alicePhotoA, "2026-01-01T09:00:00Z");

    // Bob Early discovers B.
    clock.advance(Duration.ofMinutes(30));
    String bobPhotoB = insertPhoto(editionB, bobEarlyId);
    createFindViaApi(bobEarlyCookie, editionB, bobPhotoB, "2026-01-01T09:15:00Z");

    // Carol owns both A and B (no discoverer bonus).
    String carolPhotoA = insertPhoto(editionA, carolId);
    createFindViaApi(carolCookie, editionA, carolPhotoA, "2026-01-01T09:30:00Z");

    String carolPhotoB = insertPhoto(editionB, carolId);
    createFindViaApi(carolCookie, editionB, carolPhotoB, "2026-01-01T09:45:00Z");

    // Disable setUp's bob so M is 5 (alice, bob early, carol, dave, eve).
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);

    // M=5 (alice, bob, carol, dave, eve). k for A and B = 2 -> rarity R(2,5) = 4.
    // Alice: score 14 (rarity 4 + bonus 10), discoveries 1.
    // Bob Early: score 14 (rarity 4 + bonus 10), discoveries 1.
    // Carol: score 8 (rarity 4 + rarity 4, no bonuses), discoveries 0.
    // Dave/Eve: score 0, discoveries 0.

    // Bob Early created earlier than Alice -> Bob rank 1, Alice rank 2.
    mockMvc
        .perform(get("/api/points/me").cookie(bobEarlyCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(14))
        .andExpect(jsonPath("$.rank").value(1))
        .andExpect(jsonPath("$.discoveries").value(1));

    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(14))
        .andExpect(jsonPath("$.rank").value(2))
        .andExpect(jsonPath("$.discoveries").value(1));

    // Carol rank 3.
    mockMvc
        .perform(get("/api/points/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(8))
        .andExpect(jsonPath("$.rank").value(3))
        .andExpect(jsonPath("$.discoveries").value(0))
        .andExpect(jsonPath("$.breakdown.length()").value(2));

    // Dave and Eve rank 4 and 5 based on user id.
    Cookie daveCookie = sessionCookie(daveId);
    Cookie eveCookie = sessionCookie(eveId);

    mockMvc
        .perform(get("/api/points/me").cookie(daveCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(0))
        .andExpect(jsonPath("$.rank").value(lowerUserId.equals(daveId) ? 4 : 5));

    mockMvc
        .perform(get("/api/points/me").cookie(eveCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(0))
        .andExpect(jsonPath("$.rank").value(lowerUserId.equals(eveId) ? 4 : 5));

    // Unowned edition U not in any breakdown.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.breakdown.length()").value(1))
        .andExpect(jsonPath("$.breakdown[0].editionId").value(editionA));

    // Verify rarityExplanation contains formula text.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(
            jsonPath("$.rarityExplanation").value(org.hamcrest.Matchers.containsString("floor")));
  }

  // --- Test 4: Merge/undo bonus suspension and restore ---

  @Test
  void mergeUndoBonusSuspensionAndRestore() throws Exception {
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);

    String brandId = createBrand(bobCookie, "Merge Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "A");
    String editionB = createEdition(bobCookie, flavourId, "B");

    // Alice finds A earlier, Bob finds B later.
    String alicePhotoA = insertPhoto(editionA, aliceId);
    createFindViaApi(aliceCookie, editionA, alicePhotoA, "2026-01-01T09:00:00Z");

    String bobPhotoB = insertPhoto(editionB, bobId);
    createFindViaApi(bobCookie, editionB, bobPhotoB, "2026-01-01T09:30:00Z");

    // Before merge: each score 15 (rarity 5 + bonus 10).
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15));

    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15));

    // Merge A into B.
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

    // After merge: cluster k=2 M=3 -> rarity 3. Alice earliest keeps bonus 10, Bob loses it.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(13))
        .andExpect(jsonPath("$.discoveries").value(1));

    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(3))
        .andExpect(jsonPath("$.discoveries").value(0));

    // DB bonuses: alice 10, bob 0.
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionA);
    assertThat(aliceBonus).isEqualTo(10);

    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            bobId,
            editionB);
    assertThat(bobBonus).isEqualTo(0);

    // Edition B points: rarity 3, ownerCount 2, discovererBonus 10.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionB).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(3))
        .andExpect(jsonPath("$.points.ownerCount").value(2))
        .andExpect(jsonPath("$.points.discovererBonus").value(10));

    // Carol finds B later -> Alice bonus stays 10, Carol gets 0.
    String carolPhotoB = insertPhoto(editionB, carolId);
    createFindViaApi(carolCookie, editionB, carolPhotoB, "2026-01-01T09:45:00Z");

    // After Carol finds B: cluster k=3 M=3 -> rarity R(3,3) = 1.
    // Alice score 11 (rarity 1 + bonus 10), Bob 1, Carol 1.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(11));

    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(1));

    mockMvc
        .perform(get("/api/points/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(1));

    // Undo merge.
    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());

    // After undo: A alice only rarity 5 bonus 10 score 15; B bob+carol k=2 rarity 3.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15));

    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(13))
        .andExpect(jsonPath("$.discoveries").value(1));

    mockMvc
        .perform(get("/api/points/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(3));

    // DB bonuses after undo: A alice 10, B bob 10 (earliest), carol 0.
    Integer aliceBonusAfterUndo =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionA);
    assertThat(aliceBonusAfterUndo).isEqualTo(10);

    Integer bobBonusAfterUndo =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            bobId,
            editionB);
    assertThat(bobBonusAfterUndo).isEqualTo(10);

    Integer carolBonusAfterUndo =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            carolId,
            editionB);
    assertThat(carolBonusAfterUndo).isEqualTo(0);
  }

  // --- Test 5: Deleted edition suspended and restored ---

  @Test
  void deletedEditionSuspendedAndRestored() throws Exception {
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());

    String brandId = createBrand(bobCookie, "Delete Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionX = createEdition(bobCookie, flavourId, "Test Edition X");

    // Alice discovers X with bonus 10.
    String alicePhotoX = insertPhoto(editionX, aliceId);
    createFindViaApi(aliceCookie, editionX, alicePhotoX, "2026-01-01T09:00:00Z");

    // Alice score 15 (rarity 5 + bonus 10), breakdown length 1.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15))
        .andExpect(jsonPath("$.breakdown.length()").value(1));

    // Admin delete edition X.
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/admin/editions/" + editionX + "/delete").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Alice score 0, breakdown empty, but rank still assigned.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(0))
        .andExpect(jsonPath("$.raritySum").value(0))
        .andExpect(jsonPath("$.bonusSum").value(0))
        .andExpect(jsonPath("$.breakdown.length()").value(0))
        .andExpect(jsonPath("$.rank").isNumber());

    // DB find discovery_bonus still 10.
    Integer bonusAfterDelete =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionX);
    assertThat(bonusAfterDelete).isEqualTo(10);

    // GET edition returns 404.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionX).cookie(aliceCookie))
        .andExpect(status().isNotFound());

    // Sync snapshot has edition with deleted true and points present.
    MvcResult syncResult =
        mockMvc
            .perform(get("/api/sync/catalog").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn();
    String syncBody = syncResult.getResponse().getContentAsString();
    Map<String, Object> syncJson = JsonPath.read(syncBody, "$");
    List<Map<String, Object>> editions = listOfMaps(syncJson.get("editions"));
    Map<String, Object> deletedEdition = findEditionById(editions, editionX);
    assertThat(deletedEdition).isNotNull();
    assertThat(deletedEdition).containsEntry("deleted", true);
    @SuppressWarnings("unchecked")
    Map<String, Object> deletedPoints = (Map<String, Object>) deletedEdition.get("points");
    assertThat(deletedPoints).containsEntry("ownerCount", 1);
    assertThat(deletedPoints).containsEntry("activeMembers", 3);
    assertThat(deletedPoints).containsEntry("rarity", 5);
    assertThat(deletedPoints).containsEntry("discovererBonus", 10);

    // Admin restore. Capture baseline before restore so sync delta includes the restored edition.
    long baseline = maxSeq();
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(post("/api/admin/editions/" + editionX + "/restore").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Alice score 15 again, breakdown length 1.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15))
        .andExpect(jsonPath("$.breakdown.length()").value(1));

    // Sync delta after restore has edition points.
    clock.advance(Duration.ofMinutes(30));
    MvcResult deltaResult =
        mockMvc
            .perform(
                get("/api/sync/catalog")
                    .cookie(aliceCookie)
                    .param("cursor", String.valueOf(baseline)))
            .andExpect(status().isOk())
            .andReturn();
    String deltaBody = deltaResult.getResponse().getContentAsString();
    Map<String, Object> deltaJson = JsonPath.read(deltaBody, "$");
    List<Map<String, Object>> deltaEditions = listOfMaps(deltaJson.get("editions"));
    Map<String, Object> restoredEdition = findEditionById(deltaEditions, editionX);
    assertThat(restoredEdition).isNotNull();
    @SuppressWarnings("unchecked")
    Map<String, Object> points = (Map<String, Object>) restoredEdition.get("points");
    assertThat(points).containsEntry("rarity", 5);
    assertThat(points).containsEntry("ownerCount", 1);
    assertThat(points).containsEntry("discovererBonus", 10);
    assertThat(points).containsEntry("activeBonus", true);
  }

  // --- Test 6: Bonus persistence for discoverer and former member ---

  @Test
  void bonusPersistenceForDiscovererAndFormerMember() throws Exception {
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    Cookie carolCookie = sessionCookie(carolId);

    String brandId = createBrand(bobCookie, "Bonus Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionA = createEdition(bobCookie, flavourId, "Edition A");
    String editionB = createEdition(bobCookie, flavourId, "Edition B");

    // Alice discovers A (earliest), Bob finds A later.
    String alicePhotoA = insertPhoto(editionA, aliceId);
    createFindViaApi(aliceCookie, editionA, alicePhotoA, "2026-01-01T09:00:00Z");

    String bobPhotoA = insertPhoto(editionA, bobId);
    createFindViaApi(bobCookie, editionA, bobPhotoA, "2026-01-01T09:30:00Z");

    // Bob discovers B.
    String bobPhotoB = insertPhoto(editionB, bobId);
    createFindViaApi(bobCookie, editionB, bobPhotoB, "2026-01-01T09:45:00Z");

    // M=3 k=2 for A -> rarity 3. Alice score 13 (3+10), Bob score 3 (rarity 3).
    // B: k=1 M=3 -> rarity 5. Bob score 15 (5+10). Total Bob = 3 + 15 = 18.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(13));

    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(18));

    // Add carol as owner of B -> B rarity changes from 5 to 3 (k=2 M=3). Bob bonus stays 10.
    String carolPhotoB = insertPhoto(editionB, carolId);
    createFindViaApi(carolCookie, editionB, carolPhotoB, "2026-01-01T10:00:00Z");

    // Bob score: A rarity 3 + B rarity 3 + bonus 10 = 16.
    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(16));

    // Disabled-discoverer cycle: disable bob (not deleted) so he is inactive but not deleted.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?", Timestamps.format(clock.instant()), bobId);

    // Edition B: M=2 (alice, carol), k=1 (carol owns B) -> rarity 5. Bob was discoverer but is
    // now inactive; discovererBonus still 10 from DB, activeBonus false.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionB).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(5))
        .andExpect(jsonPath("$.points.discovererBonus").value(10))
        .andExpect(jsonPath("$.points.activeBonus").value(false));

    // Carol score 5 (rarity 5 for B, no bonus since bob is inactive).
    mockMvc
        .perform(get("/api/points/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(5))
        .andExpect(jsonPath("$.breakdown.length()").value(1))
        .andExpect(jsonPath("$.breakdown[0].rarity").value(5))
        .andExpect(jsonPath("$.breakdown[0].bonus").value(0));

    // Re-enable bob.
    jdbcTemplate.update("UPDATE users SET disabled_at = NULL WHERE id = ?", bobId);

    // Bob score 16 again after re-enabling.
    mockMvc
        .perform(get("/api/points/me").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(16));

    // Delete bob (disabled + deleted).
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ?, deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        bobId);

    // M=2 (alice, carol). B: k=1 (carol) -> rarity 5. discovererBonus 10, activeBonus false.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionB).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(5))
        .andExpect(jsonPath("$.points.discovererBonus").value(10))
        .andExpect(jsonPath("$.points.activeBonus").value(false));

    // Alice and Carol scores don't include Bob's bonus.
    mockMvc
        .perform(get("/api/points/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.breakdown.length()").value(1))
        .andExpect(jsonPath("$.breakdown[0].editionId").value(editionB))
        .andExpect(jsonPath("$.breakdown[0].rarity").value(5))
        .andExpect(jsonPath("$.breakdown[0].bonus").value(0));

    // Edition A: alice bonus 10 still active.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionA).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.discovererBonus").value(10))
        .andExpect(jsonPath("$.points.activeBonus").value(true));
  }

  // --- Test 7: Duplicate owner across merged sides counted once ---

  @Test
  void duplicateOwnerAcrossMergedSidesCountedOnce() throws Exception {
    String brandId = createBrand(bobCookie, "Duplicate Owner Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionC = createEdition(bobCookie, flavourId, "C");
    String editionD = createEdition(bobCookie, flavourId, "D");

    // Alice discovers C (earliest).
    String alicePhotoC = insertPhoto(editionC, aliceId);
    createFindViaApi(aliceCookie, editionC, alicePhotoC, "2026-01-01T09:00:00Z");

    // Alice also discovers D later (separate editions before merge, so allowed).
    clock.advance(Duration.ofMinutes(30));
    String alicePhotoD = insertPhoto(editionD, aliceId);
    createFindViaApi(aliceCookie, editionD, alicePhotoD, "2026-01-01T09:30:00Z");

    // Merge C into D. Alice is owner of both sides but should count once.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + editionC + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + editionD + "\"}"))
        .andExpect(status().isOk());

    // Alice score 15 (rarity 5 once + bonus 10), breakdown length 1.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(15))
        .andExpect(jsonPath("$.breakdown.length()").value(1))
        .andExpect(jsonPath("$.breakdown[0].editionId").value(editionD))
        .andExpect(jsonPath("$.breakdown[0].rarity").value(5))
        .andExpect(jsonPath("$.breakdown[0].owners").value(1))
        .andExpect(jsonPath("$.breakdown[0].activeMembers").value(2))
        .andExpect(jsonPath("$.breakdown[0].bonus").value(10))
        .andExpect(jsonPath("$.discoveries").value(1));

    // DB bonuses after merge: alice find on C discovery_bonus 10 (earliest), alice find on D 0.
    Integer aliceBonusC =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionC);
    assertThat(aliceBonusC).isEqualTo(10);

    Integer aliceBonusD =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionD);
    assertThat(aliceBonusD).isEqualTo(0);

    // Edition D points: rarity 5, ownerCount 1 (alice counted once), activeMembers 2.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionD).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.points.rarity").value(5))
        .andExpect(jsonPath("$.points.ownerCount").value(1))
        .andExpect(jsonPath("$.points.activeMembers").value(2))
        .andExpect(jsonPath("$.points.discovererBonus").value(10))
        .andExpect(jsonPath("$.points.activeBonus").value(true));

    // Undo merge C<-D. After undo: C and D are separate, alice owns both.
    String mergeId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM edition_merges WHERE source_edition_id = ?", String.class, editionC);
    assertThat(mergeId).isNotNull();

    mockMvc
        .perform(post("/api/catalog/merges/" + mergeId + "/undo").cookie(aliceCookie))
        .andExpect(status().isOk());

    // Alice score 30 (rarity 5+10 for C, rarity 5+10 for D), discoveries 2.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.score").value(30))
        .andExpect(jsonPath("$.discoveries").value(2))
        .andExpect(jsonPath("$.breakdown.length()").value(2))
        .andExpect(jsonPath("$.breakdown[0].rarity").value(5))
        .andExpect(jsonPath("$.breakdown[0].owners").value(1))
        .andExpect(jsonPath("$.breakdown[0].bonus").value(10))
        .andExpect(jsonPath("$.breakdown[1].rarity").value(5))
        .andExpect(jsonPath("$.breakdown[1].owners").value(1))
        .andExpect(jsonPath("$.breakdown[1].bonus").value(10));

    // DB bonuses after undo: C alice 10, D alice 10 (both earliest in their editions).
    Integer aliceBonusCAfterUndo =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionC);
    assertThat(aliceBonusCAfterUndo).isEqualTo(10);

    Integer aliceBonusDAfterUndo =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionD);
    assertThat(aliceBonusDAfterUndo).isEqualTo(10);
  }

  // --- Test 8: Breakdown includes editionType (SPECIAL default, STANDARD when set) ---

  @Test
  void breakdownIncludesEditionType() throws Exception {
    String brandId = createBrand(bobCookie, "Edition Type Brand");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Create a SPECIAL edition (default for named editions).
    String specialEditionId = createEdition(bobCookie, flavourId, "Summer Edition");

    // Alice discovers the Special edition.
    String alicePhotoSpecial = insertPhoto(specialEditionId, aliceId);
    createFindViaApi(aliceCookie, specialEditionId, alicePhotoSpecial, "2026-01-01T09:00:00Z");

    // Breakdown item for Special edition has editionType SPECIAL.
    mockMvc
        .perform(get("/api/points/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.breakdown.length()").value(1))
        .andExpect(jsonPath("$.breakdown[0].editionId").value(specialEditionId))
        .andExpect(jsonPath("$.breakdown[0].editionType").value("SPECIAL"));

    // Create a STANDARD edition under the same flavour.
    String standardEditionId = createStandardEdition(bobCookie, flavourId);

    // Alice discovers the Standard edition.
    String alicePhotoStandard = insertPhoto(standardEditionId, aliceId);
    createFindViaApi(aliceCookie, standardEditionId, alicePhotoStandard, "2026-01-01T09:30:00Z");

    // Breakdown now has two items; find the Standard one and verify editionType STANDARD.
    MvcResult result =
        mockMvc
            .perform(get("/api/points/me").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn();
    String body = result.getResponse().getContentAsString();
    List<Map<String, Object>> breakdown = JsonPath.read(body, "$.breakdown");

    Map<String, Object> standardItem = null;
    for (Map<String, Object> item : breakdown) {
      if (standardEditionId.equals(item.get("editionId"))) {
        standardItem = item;
        break;
      }
    }

    assertThat(standardItem).isNotNull();
    assertThat(standardItem).containsEntry("editionType", "STANDARD");
  }

  // --- Test 9: M=0 and unknown user return zero rank null ---

  @Test
  void mZeroAndUnknownUserReturnZeroRankNull() throws Exception {
    // Disable alice and bob so M=0.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id IN (?, ?)",
        Timestamps.format(clock.instant()),
        aliceId,
        bobId);

    Map<String, Object> me = pointsService.getMe(aliceId);
    assertThat(me)
        .containsEntry("activeMembers", 0)
        .containsEntry("score", 0)
        .containsEntry("discoveries", 0)
        .containsEntry("raritySum", 0)
        .containsEntry("bonusSum", 0)
        .containsEntry("rank", null);
    assertThat((List<?>) me.get("breakdown")).isEmpty();
    assertThat(me.get("rarityExplanation")).isInstanceOf(String.class);

    // Unknown user also returns zero rank null.
    Map<String, Object> unknownMe = pointsService.getMe("unknown-user-id");
    assertThat(unknownMe)
        .containsEntry("activeMembers", 0)
        .containsEntry("score", 0)
        .containsEntry("rank", null);
    assertThat((List<?>) unknownMe.get("breakdown")).isEmpty();
  }

  // --- Helper methods ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  private long maxSeq() {
    Long value =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(seq),0) FROM sync_changes", Long.class);
    return value != null ? value : 0L;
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

  @SuppressWarnings("unchecked")
  private static List<Map<String, Object>> listOfMaps(Object value) {
    return (List<Map<String, Object>>) value;
  }

  private static Map<String, Object> findEditionById(
      List<Map<String, Object>> editions, String editionId) {
    for (Map<String, Object> edition : editions) {
      if (editionId.equals(edition.get("id"))) {
        return edition;
      }
    }
    return null;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-points-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-points-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
