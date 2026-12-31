package ch.sprudello.scanister.sync;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
import ch.sprudello.scanister.catalog.CatalogService;
import ch.sprudello.scanister.collection.FindService;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for the catalogue snapshot/delta sync API (E2-S1). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(SyncIntegrationTest.SyncTestConfiguration.class)
class SyncIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class SyncTestConfiguration {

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
  @Autowired private CatalogService catalogService;
  @Autowired private FindService findService;
  @Autowired private SyncChangeRecorder changeRecorder;
  @Autowired private PlatformTransactionManager transactionManager;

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

    // Clear tables in FK-safe order. finds.photo_id references photos and photos.find_id
    // references finds (circular), so unlink first. edition_merges references editions, so it is
    // deleted before them.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("DELETE FROM sync_changes");
    // client_mutations references users; content_revisions references users; catalog_admin_audit
    // references both users and editions, so all three are deleted before their parents.
    jdbcTemplate.update("DELETE FROM client_mutations");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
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

    // The user inserts above record USER change rows; clear them so each test starts with an
    // empty change log (maxSeq 0, snapshot cursor 0). Reset the AUTOINCREMENT sequence too:
    // otherwise earlier tests' rows keep counting up and minSeq > cursor + 1 would falsely
    // trigger a full reset.
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM sqlite_sequence WHERE name = 'sync_changes'");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- 1. Authentication ---

  @Test
  void unauthenticatedRequestReturns401() throws Exception {
    mockMvc
        .perform(get("/api/sync/catalog"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  // --- 2. Empty snapshot shape ---

  @Test
  void emptyCatalogueSnapshotHasExpectedShape() throws Exception {
    Map<String, Object> body = getJson(aliceCookie, null);

    assertThat(body.get("fullReset")).isEqualTo(true);
    assertThat(body.get("hasMore")).isEqualTo(false);
    assertThat(((Number) body.get("cursor")).longValue()).isEqualTo(0L);
    assertThat(body.get("serverTime")).isEqualTo(Timestamps.format(START));

    @SuppressWarnings("unchecked")
    Map<String, Object> currentUser = (Map<String, Object>) body.get("currentUser");
    assertThat(currentUser).containsEntry("id", aliceId).containsEntry("role", "ADMIN");

    assertThat((List<?>) body.get("users")).hasSize(2);
    assertThat((List<?>) body.get("brands")).isEmpty();
    assertThat((List<?>) body.get("flavours")).isEmpty();
    assertThat((List<?>) body.get("editions")).isEmpty();
    assertThat((List<?>) body.get("eans")).isEmpty();
    assertThat((List<?>) body.get("myFinds")).isEmpty();
    assertThat((List<?>) body.get("wishlist")).isEmpty();
  }

  // --- 3. Full snapshot with catalogue and personal state ---

  @Test
  void fullSnapshotIncludesCatalogueAndPersonalState() throws Exception {
    String brandId = createBrand(aliceCookie, "Red Bull");
    String flavourId = createFlavour(aliceCookie, brandId, "Original");
    String editionId = createEdition(aliceCookie, flavourId, "Original 330ml");
    createEan(aliceCookie, "9000123456789", null, editionId);

    // Alice finds the edition with a place and becomes discoverer.
    String alicePhoto = uploadPhoto(aliceCookie, editionId);
    createFind(
        aliceCookie, editionId, alicePhoto, "{\"placeText\":\"Berlin\",\"placeCountry\":\"de\"}");

    Map<String, Object> body = getJson(aliceCookie, null);
    assertThat(body.get("fullReset")).isEqualTo(true);

    // Users: both active, not former members.
    List<Map<String, Object>> users = listOfMaps(body.get("users"));
    assertThat(users).hasSize(2);
    Map<String, Object> aliceUser = userById(users, aliceId);
    assertThat(aliceUser)
        .containsEntry("displayName", "Alice")
        .containsEntry("role", "ADMIN")
        .containsEntry("active", true)
        .containsEntry("formerMember", false);
    Map<String, Object> bobUser = userById(users, bobId);
    assertThat(bobUser).containsEntry("role", "MEMBER");

    // Brand.
    List<Map<String, Object>> brands = listOfMaps(body.get("brands"));
    assertThat(brands).hasSize(1);
    Map<String, Object> brand = brands.get(0);
    assertThat(brand)
        .containsEntry("id", brandId)
        .containsEntry("name", "Red Bull")
        .containsEntry("normalizedName", "red bull")
        .containsEntry("source", "OURS")
        .containsEntry("createdBy", aliceId)
        .containsEntry("deleted", false);
    assertThat(brand.get("deletedAt")).isNull();

    // Flavour.
    List<Map<String, Object>> flavours = listOfMaps(body.get("flavours"));
    assertThat(flavours).hasSize(1);
    Map<String, Object> flavour = flavours.get(0);
    assertThat(flavour)
        .containsEntry("id", flavourId)
        .containsEntry("brandId", brandId)
        .containsEntry("name", "Original")
        .containsEntry("normalizedName", "original")
        .containsEntry("source", "OURS")
        .containsEntry("deleted", false);
    assertThat(flavour.get("deletedAt")).isNull();

    // Edition with all derived fields.
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    Map<String, Object> edition = editions.get(0);
    assertThat(edition)
        .containsEntry("id", editionId)
        .containsEntry("flavourId", flavourId)
        .containsEntry("name", "Original 330ml")
        .containsEntry("normalizedName", "original 330ml")
        .containsEntry("source", "OURS")
        .containsEntry("deleted", false)
        .containsEntry("canonicalId", editionId)
        .containsEntry("ownerCount", 1)
        .containsEntry("discovererId", aliceId)
        .containsEntry("discovererName", "Alice")
        .containsEntry("titlePhotoId", alicePhoto);
    assertThat(edition.get("mergedIntoId")).isNull();
    assertThat(edition.get("deletedAt")).isNull();
    assertThat(listOfStrings(edition.get("eans"))).containsExactly("9000123456789");

    List<Map<String, Object>> places = listOfMaps(edition.get("places"));
    assertThat(places).hasSize(1);
    assertThat(places.get(0))
        .containsEntry("userId", aliceId)
        .containsEntry("displayName", "Alice")
        .containsEntry("placeText", "Berlin")
        .containsEntry("placeCountry", "DE");

    // EAN.
    List<Map<String, Object>> eans = listOfMaps(body.get("eans"));
    assertThat(eans).hasSize(1);
    assertThat(eans.get(0))
        .containsEntry("code", "9000123456789")
        .containsEntry("editionId", editionId)
        .containsEntry("flavourId", null)
        .containsEntry("source", "OURS")
        .containsEntry("createdBy", aliceId);

    // Personal state: Alice's own find.
    List<Map<String, Object>> myFinds = listOfMaps(body.get("myFinds"));
    assertThat(myFinds).hasSize(1);
    Map<String, Object> myFind = myFinds.get(0);
    assertThat(myFind)
        .containsEntry("editionId", editionId)
        .containsEntry("photoId", alicePhoto)
        .containsEntry("placeText", "Berlin")
        .containsEntry("placeCountry", "DE")
        .containsEntry("discoveryBonus", 10)
        .containsEntry("isDiscoverer", true);
    assertThat(myFind.get("clientFoundAt")).isEqualTo(Timestamps.format(START));

    // Wishlist: empty when no wishes exist.
    assertThat((List<?>) body.get("wishlist")).isEmpty();
  }

  // --- E5-S3: Sync wishlist personal state ---

  @Test
  void snapshotAndDeltaCarryOwnCanonicalDedupedVisibleWishlist() throws Exception {
    String brandId = createBrand(aliceCookie, "WL Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "WL Flavour");
    String edition1 = createEdition(aliceCookie, flavourId, "WL Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "WL Edition 2");

    // Alice wishes both editions.
    postWishlistMutation(aliceCookie, "WISHLIST_ADD", edition1);
    clock.advance(java.time.Duration.ofHours(1));
    postWishlistMutation(aliceCookie, "WISHLIST_ADD", edition2);

    // Bob wishes a different edition (privacy: must not appear in Alice's list).
    String bobEdition = createEdition(bobCookie, flavourId, "WL Bob Edition");
    postWishlistMutation(bobCookie, "WISHLIST_ADD", bobEdition);

    // Snapshot: only Alice's two wishes, newest createdAt DESC.
    Map<String, Object> snapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> wishlist = listOfMaps(snapshot.get("wishlist"));
    assertThat(wishlist).hasSize(2);
    // Newest first (edition2 was added after edition1).
    assertThat(wishlist.get(0)).containsEntry("editionId", edition2);
    assertThat(wishlist.get(1)).containsEntry("editionId", edition1);

    // Delta from baseline: wishlist still carries the full personal state.
    long baseline = maxSeq();
    Map<String, Object> delta = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> deltaWishlist = listOfMaps(delta.get("wishlist"));
    assertThat(deltaWishlist).hasSize(2);

    // Bob's snapshot: only his wish.
    Map<String, Object> bobSnapshot = getJson(bobCookie, null);
    List<Map<String, Object>> bobWishlist = listOfMaps(bobSnapshot.get("wishlist"));
    assertThat(bobWishlist).hasSize(1);
    assertThat(bobWishlist.get(0)).containsEntry("editionId", bobEdition);
  }

  @Test
  void emptyDeltaCarriesFullWishlist() throws Exception {
    String brandId = createBrand(aliceCookie, "WL Empty Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "WL Empty Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "WL Empty Edition");

    postWishlistMutation(aliceCookie, "WISHLIST_ADD", editionId);

    // Catch-up cursor: no changes, but wishlist is still the full personal state.
    long caughtUp = maxSeq();
    Map<String, Object> emptyDelta = getJson(aliceCookie, String.valueOf(caughtUp));
    assertThat(emptyDelta.get("fullReset")).isEqualTo(false);
    List<Map<String, Object>> wishlist = listOfMaps(emptyDelta.get("wishlist"));
    assertThat(wishlist).hasSize(1);
    assertThat(wishlist.get(0)).containsEntry("editionId", editionId);
  }

  @Test
  void wishlistHiddenForDeletedOrMergedAliasCanonical() throws Exception {
    String brandId = createBrand(aliceCookie, "WL Merge Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "WL Merge Flavour");
    String sourceId = createEdition(aliceCookie, flavourId, "WL Source Edition");
    String targetId = createEdition(aliceCookie, flavourId, "WL Target Edition");

    // Alice wishes the source edition.
    postWishlistMutation(aliceCookie, "WISHLIST_ADD", sourceId);

    // Merge source -> target: the wishlist item must map to the canonical (target) id.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    Map<String, Object> snapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> wishlist = listOfMaps(snapshot.get("wishlist"));
    assertThat(wishlist).hasSize(1);
    // Canonical id (target), not the merged alias (source).
    assertThat(wishlist.get(0)).containsEntry("editionId", targetId);

    // Soft-delete the canonical: the wish is hidden.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        targetId);
    Map<String, Object> afterDelete = getJson(aliceCookie, null);
    assertThat(listOfMaps(afterDelete.get("wishlist"))).isEmpty();
  }

  // --- 4. Delta returns only changes after the cursor ---

  @Test
  void deltaReturnsOnlyChangesAfterCursor() throws Exception {
    long baseline = maxSeq();

    String brandId = createBrand(aliceCookie, "Delta Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Delta Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "Delta Edition");
    createEan(aliceCookie, "4000123456789", null, editionId);

    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    assertThat(body.get("fullReset")).isEqualTo(false);
    assertThat(body.get("hasMore")).isEqualTo(false);
    long newCursor = ((Number) body.get("cursor")).longValue();
    assertThat(newCursor).isGreaterThan(baseline);

    // Only the four created entities are present.
    List<Map<String, Object>> brands = listOfMaps(body.get("brands"));
    assertThat(brands).hasSize(1);
    assertThat(brands.get(0)).containsEntry("id", brandId);
    List<Map<String, Object>> flavours = listOfMaps(body.get("flavours"));
    assertThat(flavours).hasSize(1);
    assertThat(flavours.get(0)).containsEntry("id", flavourId);
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    assertThat(editions.get(0)).containsEntry("id", editionId);
    List<Map<String, Object>> eans = listOfMaps(body.get("eans"));
    assertThat(eans).hasSize(1);
    assertThat(eans.get(0)).containsEntry("code", "4000123456789");

    // Immediate re-request with the new cursor: no changes, stable cursor.
    Map<String, Object> again = getJson(aliceCookie, String.valueOf(newCursor));
    assertThat(again.get("fullReset")).isEqualTo(false);
    assertThat(again.get("hasMore")).isEqualTo(false);
    assertThat(((Number) again.get("cursor")).longValue()).isEqualTo(newCursor);
    assertThat((List<?>) again.get("users")).isEmpty();
    assertThat((List<?>) again.get("brands")).isEmpty();
    assertThat((List<?>) again.get("flavours")).isEmpty();
    assertThat((List<?>) again.get("editions")).isEmpty();
    assertThat((List<?>) again.get("eans")).isEmpty();
  }

  // --- 5. Find change updates owner count, places and myFinds ---

  @Test
  void findChangeUpdatesEditionOwnerCountPlacesAndMyFinds() throws Exception {
    String brandId = createBrand(aliceCookie, "Find Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Find Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "Find Edition");

    long baseline = maxSeq();

    // Alice finds first (discoverer).
    String alicePhoto = uploadPhoto(aliceCookie, editionId);
    createFind(
        aliceCookie, editionId, alicePhoto, "{\"placeText\":\"Zurich\",\"placeCountry\":\"ch\"}");

    // Bob finds second.
    clock.advance(java.time.Duration.ofHours(1));
    String bobPhoto = uploadPhoto(bobCookie, editionId);
    createFind(bobCookie, editionId, bobPhoto, "{\"placeText\":\"Bern\",\"placeCountry\":\"ch\"}");

    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    assertThat(body.get("fullReset")).isEqualTo(false);

    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    Map<String, Object> edition = editions.get(0);
    assertThat(edition).containsEntry("id", editionId).containsEntry("ownerCount", 2);
    // Discoverer and title unchanged.
    assertThat(edition)
        .containsEntry("discovererId", aliceId)
        .containsEntry("titlePhotoId", alicePhoto);

    List<Map<String, Object>> places = listOfMaps(edition.get("places"));
    assertThat(places).hasSize(2);
    List<String> placeTexts = places.stream().map(p -> (String) p.get("placeText")).toList();
    assertThat(placeTexts).containsExactlyInAnyOrder("Zurich", "Bern");

    // Alice's myFinds is unaffected by Bob's find.
    List<Map<String, Object>> aliceFinds = listOfMaps(body.get("myFinds"));
    assertThat(aliceFinds).hasSize(1);
    assertThat(aliceFinds.get(0))
        .containsEntry("editionId", editionId)
        .containsEntry("isDiscoverer", true);

    // Bob's delta contains his new find in myFinds.
    Map<String, Object> bobBody = getJson(bobCookie, String.valueOf(baseline));
    List<Map<String, Object>> bobFinds = listOfMaps(bobBody.get("myFinds"));
    assertThat(bobFinds).hasSize(1);
    assertThat(bobFinds.get(0))
        .containsEntry("editionId", editionId)
        .containsEntry("photoId", bobPhoto)
        .containsEntry("isDiscoverer", false);
  }

  // --- 6. New EAN records EAN and edition change; duplicate does not advance cursor ---

  @Test
  void newEanRecordsEanAndEditionChange() throws Exception {
    String brandId = createBrand(aliceCookie, "Ean Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Ean Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "Ean Edition");

    long baseline = maxSeq();
    createEan(aliceCookie, "5000123456789", null, editionId);

    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> eans = listOfMaps(body.get("eans"));
    assertThat(eans).hasSize(1);
    assertThat(eans.get(0)).containsEntry("code", "5000123456789");

    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    assertThat(listOfStrings(editions.get(0).get("eans"))).containsExactly("5000123456789");

    // Posting the same EAN again returns the existing one and records no change.
    long cursorAfterFirst = ((Number) body.get("cursor")).longValue();
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"5000123456789\",\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.existing").value(true));

    assertThat(maxSeq()).isEqualTo(cursorAfterFirst);
  }

  // --- E11-S5: multi-target EAN rows in snapshot and delta ---

  @Test
  void snapshotAndDeltaCarryMultipleEanRowsForSameCode() throws Exception {
    String brandId = createBrand(aliceCookie, "Multi Target Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Multi Target Flavour");
    String edition1 = createEdition(aliceCookie, flavourId, "Multi Target Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Multi Target Edition 2");

    long baseline = maxSeq();
    createEan(aliceCookie, "7000123456789", null, edition1);

    // Add a second target for the same code (another edition).
    clock.advance(java.time.Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"7000123456789\",\"editionId\":\"" + edition2 + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.existing").value(false));

    // Snapshot: both flat rows share the code, ordered deterministically by created_at.
    Map<String, Object> snapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> eans = listOfMaps(snapshot.get("eans"));
    assertThat(eans).hasSize(2);
    assertThat(eans.get(0))
        .containsEntry("code", "7000123456789")
        .containsEntry("editionId", edition1)
        .containsEntry("flavourId", null);
    assertThat(eans.get(1))
        .containsEntry("code", "7000123456789")
        .containsEntry("editionId", edition2)
        .containsEntry("flavourId", null);

    // Delta after adding the second target: all rows for the code plus EDITION changes for both
    // edition targets.
    Map<String, Object> delta = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> deltaEans = listOfMaps(delta.get("eans"));
    assertThat(deltaEans).hasSize(2);
    assertThat(deltaEans.get(0)).containsEntry("editionId", edition1);
    assertThat(deltaEans.get(1)).containsEntry("editionId", edition2);

    List<Map<String, Object>> deltaEditions = listOfMaps(delta.get("editions"));
    assertThat(deltaEditions).hasSize(2);
    Map<String, Object> deltaEdition1 =
        deltaEditions.stream().filter(e -> edition1.equals(e.get("id"))).findFirst().orElseThrow();
    Map<String, Object> deltaEdition2 =
        deltaEditions.stream().filter(e -> edition2.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(listOfStrings(deltaEdition1.get("eans"))).containsExactly("7000123456789");
    assertThat(listOfStrings(deltaEdition2.get("eans"))).containsExactly("7000123456789");
  }

  @Test
  void reassignDeltaReturnsOnlyNewRowAndUpdatesBothEditionDtos() throws Exception {
    String brandId = createBrand(aliceCookie, "Reassign Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Reassign Flavour");
    String edition1 = createEdition(aliceCookie, flavourId, "Reassign Edition 1");
    String edition2 = createEdition(aliceCookie, flavourId, "Reassign Edition 2");

    createEan(aliceCookie, "8000123456789", null, edition1);
    clock.advance(java.time.Duration.ofHours(1));
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"8000123456789\",\"editionId\":\"" + edition2 + "\"}"))
        .andExpect(status().isOk());

    long baseline = maxSeq();

    // Reassign the code to edition2 only.
    mockMvc
        .perform(
            post("/api/eans/8000123456789/reassign")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + edition2 + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.existing").value(false));

    // Delta: only the new single row for the code; both editions carry updated DTO state.
    Map<String, Object> delta = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> eans = listOfMaps(delta.get("eans"));
    assertThat(eans).hasSize(1);
    assertThat(eans.get(0))
        .containsEntry("code", "8000123456789")
        .containsEntry("editionId", edition2)
        .containsEntry("flavourId", null);

    List<Map<String, Object>> editions = listOfMaps(delta.get("editions"));
    assertThat(editions).hasSize(2);
    Map<String, Object> deltaEdition1 =
        editions.stream().filter(e -> edition1.equals(e.get("id"))).findFirst().orElseThrow();
    Map<String, Object> deltaEdition2 =
        editions.stream().filter(e -> edition2.equals(e.get("id"))).findFirst().orElseThrow();
    // Old target no longer lists the code; new target does.
    assertThat(listOfStrings(deltaEdition1.get("eans"))).isEmpty();
    assertThat(listOfStrings(deltaEdition2.get("eans"))).containsExactly("8000123456789");

    // Snapshot confirms the single remaining row.
    Map<String, Object> snapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> snapshotEans = listOfMaps(snapshot.get("eans"));
    assertThat(snapshotEans).hasSize(1);
    assertThat(snapshotEans.get(0)).containsEntry("editionId", edition2);
  }

  // --- 7. Merge, delete and restore tombstones in snapshot and delta ---

  @Test
  void mergeDeleteAndRestoreTombstonesInSnapshotAndDelta() throws Exception {
    String brandId = createBrand(aliceCookie, "Merge Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Merge Flavour");
    String sourceId = createEdition(aliceCookie, flavourId, "Source Edition");
    String targetId = createEdition(aliceCookie, flavourId, "Target Edition");

    long baseline = maxSeq();

    // Merge: source -> target.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", targetId, sourceId);
    changeRecorder.recordEdition(sourceId);

    Map<String, Object> mergeDelta = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> editions = listOfMaps(mergeDelta.get("editions"));
    assertThat(editions).hasSize(1);
    Map<String, Object> source = editions.get(0);
    assertThat(source)
        .containsEntry("id", sourceId)
        .containsEntry("mergedIntoId", targetId)
        .containsEntry("canonicalId", targetId)
        .containsEntry("deleted", false);

    // Undo merge.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = NULL WHERE id = ?", sourceId);
    changeRecorder.recordEdition(sourceId);
    Map<String, Object> undoDelta = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> undoEditions = listOfMaps(undoDelta.get("editions"));
    assertThat(undoEditions).hasSize(1);
    assertThat(undoEditions.get(0))
        .containsEntry("id", sourceId)
        .containsEntry("mergedIntoId", null)
        .containsEntry("canonicalId", sourceId);

    // Soft delete.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ?, deleted_by = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        aliceId,
        sourceId);
    changeRecorder.recordEdition(sourceId);
    Map<String, Object> deleteDelta = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> deletedEditions = listOfMaps(deleteDelta.get("editions"));
    assertThat(deletedEditions).hasSize(1);
    assertThat(deletedEditions.get(0)).containsEntry("id", sourceId).containsEntry("deleted", true);
    assertThat(deletedEditions.get(0).get("deletedAt")).isNotNull();

    // Snapshot also shows the tombstone.
    Map<String, Object> snapshot = getJson(aliceCookie, null);
    List<Map<String, Object>> snapshotEditions = listOfMaps(snapshot.get("editions"));
    assertThat(snapshotEditions).hasSize(2);
    Map<String, Object> tombstone =
        snapshotEditions.stream()
            .filter(e -> sourceId.equals(e.get("id")))
            .findFirst()
            .orElseThrow();
    assertThat(tombstone).containsEntry("deleted", true);
    assertThat(tombstone.get("deletedAt")).isNotNull();

    // Restore.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = NULL, deleted_by = NULL WHERE id = ?", sourceId);
    changeRecorder.recordEdition(sourceId);
    Map<String, Object> restoreDelta = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> restoredEditions = listOfMaps(restoreDelta.get("editions"));
    assertThat(restoredEditions).hasSize(1);
    assertThat(restoredEditions.get(0))
        .containsEntry("id", sourceId)
        .containsEntry("deleted", false);
    assertThat(restoredEditions.get(0).get("deletedAt")).isNull();

    // Deleted brand and flavour flags in the snapshot.
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ?, deleted_by = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        aliceId,
        brandId);
    changeRecorder.recordBrand(brandId);
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ?, deleted_by = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        aliceId,
        flavourId);
    changeRecorder.recordFlavour(flavourId);

    Map<String, Object> tombstoneSnapshot = getJson(aliceCookie, null);
    Map<String, Object> deletedBrand =
        listOfMaps(tombstoneSnapshot.get("brands")).stream()
            .filter(b -> brandId.equals(b.get("id")))
            .findFirst()
            .orElseThrow();
    assertThat(deletedBrand).containsEntry("deleted", true);
    assertThat(deletedBrand.get("deletedAt")).isNotNull();

    Map<String, Object> deletedFlavour =
        listOfMaps(tombstoneSnapshot.get("flavours")).stream()
            .filter(f -> flavourId.equals(f.get("id")))
            .findFirst()
            .orElseThrow();
    assertThat(deletedFlavour).containsEntry("deleted", true);
    assertThat(deletedFlavour.get("deletedAt")).isNotNull();
  }

  // --- 8. User display name change updates users and editions ---

  @Test
  void userDisplayNameChangeUpdatesUsersAndEditions() throws Exception {
    String brandId = createBrand(aliceCookie, "Name Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Name Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "Name Edition");

    // Bob finds the edition so his rename affects it.
    String bobPhoto = uploadPhoto(bobCookie, editionId);
    createFind(bobCookie, editionId, bobPhoto, null);

    long baseline = maxSeq();
    userRepository.updateDisplayName(bobId, "New Name");

    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> users = listOfMaps(body.get("users"));
    assertThat(users).hasSize(1);
    assertThat(users.get(0))
        .containsEntry("id", bobId)
        .containsEntry("displayName", "New Name")
        .containsEntry("active", true)
        .containsEntry("formerMember", false);

    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    Map<String, Object> edition = editions.get(0);
    assertThat(edition).containsEntry("discovererName", "New Name");
    List<Map<String, Object>> places = listOfMaps(edition.get("places"));
    // No place was set, so the places list stays empty; discoverer name is what updates.
    assertThat(places).isEmpty();
  }

  // --- 9. User disable and enable records user and edition changes ---

  @Test
  void userDisableAndEnableRecordsUserAndEditionChanges() throws Exception {
    String brandId = createBrand(aliceCookie, "Disable Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Disable Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "Disable Edition");

    // Bob finds the edition (he is the discoverer).
    String bobPhoto = uploadPhoto(bobCookie, editionId);
    createFind(
        bobCookie, editionId, bobPhoto, "{\"placeText\":\"Luzern\",\"placeCountry\":\"ch\"}");

    long baseline = maxSeq();

    // Disable Bob via admin endpoint.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":true}"))
        .andExpect(status().isOk());

    Map<String, Object> disabled = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> users = listOfMaps(disabled.get("users"));
    assertThat(users).hasSize(1);
    assertThat(users.get(0))
        .containsEntry("id", bobId)
        .containsEntry("active", false)
        .containsEntry("formerMember", false);

    List<Map<String, Object>> editions = listOfMaps(disabled.get("editions"));
    assertThat(editions).hasSize(1);
    Map<String, Object> edition = editions.get(0);
    // Disabled users are excluded from owner counts and places.
    assertThat(edition).containsEntry("ownerCount", 0);
    assertThat(listOfMaps(edition.get("places"))).isEmpty();

    // Re-enable Bob.
    mockMvc
        .perform(
            put("/api/admin/users/" + bobId)
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"disabled\":false}"))
        .andExpect(status().isOk());

    Map<String, Object> enabled = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> enabledUsers = listOfMaps(enabled.get("users"));
    assertThat(enabledUsers).hasSize(1);
    assertThat(enabledUsers.get(0)).containsEntry("active", true);

    List<Map<String, Object>> enabledEditions = listOfMaps(enabled.get("editions"));
    assertThat(enabledEditions).hasSize(1);
    assertThat(enabledEditions.get(0)).containsEntry("ownerCount", 1);
    assertThat(listOfMaps(enabledEditions.get(0).get("places"))).hasSize(1);
  }

  // --- 10. Transaction rollback does not leave a change entry ---

  @Test
  void transactionRollbackDoesNotLeaveChangeEntry() throws Exception {
    long baseline = maxSeq();

    TransactionTemplate tx = new TransactionTemplate(transactionManager);
    tx.execute(status -> {
      catalogService.createBrand("Rolled Back Brand", "OURS", aliceId);
      status.setRollbackOnly();
      return null;
    });

    assertThat(maxSeq()).isEqualTo(baseline);
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM brands WHERE name = ?", Integer.class, "Rolled Back Brand");
    assertThat(count).isEqualTo(0);
  }

  // --- 11. Delta pagination bounds the payload and continues from the cursor ---

  @Test
  void deltaPaginationBoundsPayloadAndContinuesFromCursor() throws Exception {
    String brandId = createBrand(aliceCookie, "Paging Brand");
    long baseline = maxSeq();

    // Record 505 changes for the same brand directly through the recorder.
    for (int i = 0; i < 505; i++) {
      changeRecorder.recordBrand(brandId);
    }
    long maxAfterLoop = maxSeq();
    assertThat(maxAfterLoop).isEqualTo(baseline + 505);

    Map<String, Object> first = getJson(aliceCookie, String.valueOf(baseline));
    assertThat(first.get("fullReset")).isEqualTo(false);
    assertThat(first.get("hasMore")).isEqualTo(true);
    long firstCursor = ((Number) first.get("cursor")).longValue();
    assertThat(firstCursor).isLessThan(maxAfterLoop);

    // Only the one brand is in the payload.
    List<Map<String, Object>> brands = listOfMaps(first.get("brands"));
    assertThat(brands).hasSize(1);
    assertThat(brands.get(0)).containsEntry("id", brandId);

    Map<String, Object> second = getJson(aliceCookie, String.valueOf(firstCursor));
    assertThat(second.get("hasMore")).isEqualTo(false);
    assertThat(((Number) second.get("cursor")).longValue()).isEqualTo(maxAfterLoop);
  }

  // --- 12. Invalid and future cursor handling ---

  @Test
  void invalidAndFutureCursorHandling() throws Exception {
    mockMvc
        .perform(get("/api/sync/catalog").param("cursor", "abc").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    mockMvc
        .perform(get("/api/sync/catalog").param("cursor", "-1").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Future cursor forces a full snapshot with the current max cursor.
    Map<String, Object> future = getJson(aliceCookie, "999999");
    assertThat(future.get("fullReset")).isEqualTo(true);
    assertThat(((Number) future.get("cursor")).longValue()).isEqualTo(maxSeq());

    // Caught-up cursor returns an empty delta.
    Map<String, Object> caughtUp = getJson(aliceCookie, String.valueOf(maxSeq()));
    assertThat(caughtUp.get("fullReset")).isEqualTo(false);
    assertThat((List<?>) caughtUp.get("brands")).isEmpty();
  }

  // --- 13. Blank cursor forces a full snapshot ---

  @Test
  void blankCursorReturnsFullSnapshot() throws Exception {
    createBrand(aliceCookie, "Blank Cursor Brand");

    Map<String, Object> body = getJson(aliceCookie, "");
    assertThat(body.get("fullReset")).isEqualTo(true);
    assertThat((List<?>) body.get("users")).hasSize(2);
    assertThat((List<?>) body.get("brands")).hasSize(1);
    assertThat((List<?>) body.get("flavours")).isEmpty();
    assertThat((List<?>) body.get("editions")).isEmpty();
    assertThat((List<?>) body.get("eans")).isEmpty();
  }

  // --- 14. Pruned cursor forces a full snapshot ---

  @Test
  void prunedCursorForcesFullSnapshot() throws Exception {
    String brandId = createBrand(aliceCookie, "Pruned Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Pruned Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "Pruned Edition");

    // Delete the earliest change row so the oldest retained seq advances past any older cursor.
    jdbcTemplate.update("DELETE FROM sync_changes WHERE seq = (SELECT MIN(seq) FROM sync_changes)");

    Map<String, Object> body = getJson(aliceCookie, "0");
    assertThat(body.get("fullReset")).isEqualTo(true);
    assertThat((List<?>) body.get("brands")).hasSize(1);
    assertThat(listOfMaps(body.get("brands")).get(0)).containsEntry("id", brandId);
    assertThat((List<?>) body.get("flavours")).hasSize(1);
    assertThat(listOfMaps(body.get("flavours")).get(0)).containsEntry("id", flavourId);
    assertThat((List<?>) body.get("editions")).hasSize(1);
    assertThat(listOfMaps(body.get("editions")).get(0)).containsEntry("id", editionId);
  }

  // --- 15. Admin delete records Former member and edition changes ---

  @Test
  void adminDeleteRecordsFormerMemberAndEditionChanges() throws Exception {
    String brandId = createBrand(aliceCookie, "Delete Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Delete Flavour");
    String editionId = createEdition(aliceCookie, flavourId, "Delete Edition");

    // Bob finds the edition with a photo and place (he is the discoverer).
    String bobPhoto = uploadPhoto(bobCookie, editionId);
    createFind(bobCookie, editionId, bobPhoto, "{\"placeText\":\"Basel\",\"placeCountry\":\"ch\"}");

    long baseline = maxSeq();

    mockMvc
        .perform(delete("/api/admin/users/" + bobId).cookie(aliceCookie))
        .andExpect(status().isNoContent());

    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> users = listOfMaps(body.get("users"));
    assertThat(users).hasSize(1);
    Map<String, Object> bob = users.get(0);
    assertThat(bob)
        .containsEntry("id", bobId)
        .containsEntry("displayName", "Former member")
        .containsEntry("active", false)
        .containsEntry("formerMember", true)
        .containsEntry("role", "MEMBER");

    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(1);
    Map<String, Object> edition = editions.get(0);
    assertThat(edition).containsEntry("id", editionId).containsEntry("ownerCount", 0);
    assertThat(edition).containsEntry("discovererName", "Former member");
    assertThat(edition.get("titlePhotoId")).isNotNull();
    assertThat(listOfMaps(edition.get("places"))).isEmpty();
  }

  // --- 16. EAN targeting a flavour records only the EAN change ---

  @Test
  void eanTargetingFlavourRecordsOnlyEanChange() throws Exception {
    String brandId = createBrand(aliceCookie, "Flavour Ean Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Flavour Ean Flavour");

    long baseline = maxSeq();
    createEan(aliceCookie, "6000123456789", flavourId, null);

    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> eans = listOfMaps(body.get("eans"));
    assertThat(eans).hasSize(1);
    assertThat(eans.get(0))
        .containsEntry("code", "6000123456789")
        .containsEntry("flavourId", flavourId)
        .containsEntry("editionId", null);

    assertThat((List<?>) body.get("editions")).isEmpty();
  }

  // --- 17. Large snapshot chunks the batched edition queries beyond one chunk ---

  @Test
  void largeSnapshotChunksEditionQueries() throws Exception {
    String brandId = createBrand(aliceCookie, "Chunk Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Chunk Flavour");

    // Insert 1005 editions directly (more than two chunks of 500) with unique ids/names.
    int editionCount = 1005;
    List<Object[]> batch = new java.util.ArrayList<>();
    String now = Timestamps.format(clock.instant());
    for (int i = 0; i < editionCount; i++) {
      batch.add(
          new Object[] {
            UUID.randomUUID().toString(),
            flavourId,
            "Chunk Edition " + i,
            "chunk edition " + i,
            "OURS",
            aliceId,
            now,
            now
          });
    }
    jdbcTemplate.batchUpdate(
        "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        batch);

    Map<String, Object> body = getJson(aliceCookie, null);
    assertThat(body.get("fullReset")).isEqualTo(true);
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(editionCount);
  }

  // --- 18. Cluster-aware snapshot: merged cluster state on the canonical edition ---

  @Test
  void fullSnapshotMergedClusterState() throws Exception {
    String brandId = createBrand(aliceCookie, "Cluster Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Cluster Flavour");
    String sourceId = createEdition(aliceCookie, flavourId, "Source Edition");
    String targetId = createEdition(aliceCookie, flavourId, "Target Edition");

    // Alice finds the source (T2) and Bob finds the target (T1); both have photos and places.
    clock.set(START.minus(java.time.Duration.ofHours(1))); // T1: Bob's find on target
    String bobPhoto = uploadPhoto(bobCookie, targetId);
    createFind(bobCookie, targetId, bobPhoto, "{\"placeText\":\"Bern\",\"placeCountry\":\"ch\"}");

    clock.set(START.plus(java.time.Duration.ofHours(2))); // T2: Alice's find on source
    String alicePhoto = uploadPhoto(aliceCookie, sourceId);
    createFind(
        aliceCookie, sourceId, alicePhoto, "{\"placeText\":\"Zurich\",\"placeCountry\":\"ch\"}");

    // EANs attached to both editions (8 and 13 digits).
    createEan(aliceCookie, "9000123456789", null, sourceId);
    createEan(bobCookie, "4000123456789", null, targetId);

    // Merge source -> target via the endpoint (recomputes cluster bonuses and title photo).
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    Map<String, Object> body = getJson(aliceCookie, null);
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(2);

    // Source (merged alias) keeps its own mergedIntoId and canonicalId.
    Map<String, Object> source =
        editions.stream().filter(e -> sourceId.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(source)
        .containsEntry("id", sourceId)
        .containsEntry("mergedIntoId", targetId)
        .containsEntry("canonicalId", targetId);

    // Target (canonical) shows cluster-wide state.
    Map<String, Object> target =
        editions.stream().filter(e -> targetId.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(target)
        .containsEntry("id", targetId)
        .containsEntry("mergedIntoId", null)
        .containsEntry("canonicalId", targetId)
        .containsEntry("ownerCount", 2)
        .containsEntry("discovererId", bobId) // Bob's find on target is earliest (T1)
        .containsEntry("discovererName", "Bob")
        .containsEntry("titlePhotoId", bobPhoto);

    // Places: union of both active finds.
    List<Map<String, Object>> places = listOfMaps(target.get("places"));
    assertThat(places).hasSize(2);
    List<String> placeTexts = places.stream().map(p -> (String) p.get("placeText")).toList();
    assertThat(placeTexts).containsExactlyInAnyOrder("Bern", "Zurich");

    // EANs: union of source and target codes, sorted.
    assertThat(listOfStrings(target.get("eans"))).containsExactly("4000123456789", "9000123456789");
  }

  // --- 19. Cluster-aware myFinds: dedupe and mapping to canonical edition ---

  @Test
  void myFindsMapsMergedEditionsToCanonicalAndDedupes() throws Exception {
    String brandId = createBrand(aliceCookie, "MyFind Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "MyFind Flavour");
    String sourceId = createEdition(aliceCookie, flavourId, "Source Edition");
    String targetId = createEdition(aliceCookie, flavourId, "Target Edition");

    // Alice finds source (T2) and target (T3).
    clock.advance(java.time.Duration.ofHours(2)); // T2
    String aliceSourcePhoto = uploadPhoto(aliceCookie, sourceId);
    createFind(aliceCookie, sourceId, aliceSourcePhoto, null);

    clock.advance(java.time.Duration.ofHours(1)); // T3
    String aliceTargetPhoto = uploadPhoto(aliceCookie, targetId);
    createFind(aliceCookie, targetId, aliceTargetPhoto, null);

    // Merge source -> target.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // Alice's myFinds: one entry per cluster, mapped to canonical (target), earliest find (T2).
    Map<String, Object> body = getJson(aliceCookie, null);
    List<Map<String, Object>> myFinds = listOfMaps(body.get("myFinds"));
    assertThat(myFinds).hasSize(1);
    Map<String, Object> myFind = myFinds.get(0);
    assertThat(myFind)
        .containsEntry("editionId", targetId) // mapped to canonical
        .containsEntry("photoId", aliceSourcePhoto) // earliest find (T2) on source
        .containsEntry("isDiscoverer", true) // Alice is the cluster discoverer
        .containsEntry("discoveryBonus", 10);

    // Bob finds only target; his myFinds entry is mapped to target and is not the discoverer.
    clock.advance(java.time.Duration.ofHours(1)); // T4
    String bobPhoto = uploadPhoto(bobCookie, targetId);
    createFind(bobCookie, targetId, bobPhoto, null);

    Map<String, Object> bobBody = getJson(bobCookie, null);
    List<Map<String, Object>> bobFinds = listOfMaps(bobBody.get("myFinds"));
    assertThat(bobFinds).hasSize(1);
    assertThat(bobFinds.get(0))
        .containsEntry("editionId", targetId)
        .containsEntry("isDiscoverer", false)
        .containsEntry("discoveryBonus", 0);
  }

  // --- 20. Cluster-aware delta: merged source and canonical target in change log ---

  @Test
  void deltaMergedClusterIncludesSourceAndCanonical() throws Exception {
    String brandId = createBrand(aliceCookie, "Delta Cluster Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Delta Cluster Flavour");
    String sourceId = createEdition(aliceCookie, flavourId, "Source Edition");
    String targetId = createEdition(aliceCookie, flavourId, "Target Edition");

    long baseline = maxSeq();

    // Alice finds source and Bob finds target.
    String alicePhoto = uploadPhoto(aliceCookie, sourceId);
    createFind(aliceCookie, sourceId, alicePhoto, null);
    clock.advance(java.time.Duration.ofHours(1));
    String bobPhoto = uploadPhoto(bobCookie, targetId);
    createFind(bobCookie, targetId, bobPhoto, null);

    // EANs on both.
    createEan(aliceCookie, "9000123456789", null, sourceId);
    createEan(bobCookie, "4000123456789", null, targetId);

    // Merge source -> target (records EDITION changes for both).
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // Delta from baseline includes both editions with cluster state.
    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(2);

    Map<String, Object> source =
        editions.stream().filter(e -> sourceId.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(source)
        .containsEntry("id", sourceId)
        .containsEntry("mergedIntoId", targetId)
        .containsEntry("canonicalId", targetId);

    Map<String, Object> target =
        editions.stream().filter(e -> targetId.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(target)
        .containsEntry("id", targetId)
        .containsEntry("canonicalId", targetId)
        .containsEntry("ownerCount", 2)
        .containsEntry("discovererId", aliceId); // Alice's find on source is earliest

    // myFinds: Alice has one entry mapped to canonical (target).
    List<Map<String, Object>> myFinds = listOfMaps(body.get("myFinds"));
    assertThat(myFinds).hasSize(1);
    assertThat(myFinds.get(0)).containsEntry("editionId", targetId);
  }

  // --- 21. Sync canonical resolution: 50-edge merge chain resolves correctly ---

  @Test
  void syncResolvesCanonicalIdForFiftyEdgeMergeChain() throws Exception {
    String brandId = createBrand(aliceCookie, "Chain50 Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Chain50 Flavour");

    // Build a chain of 51 editions: source -> e1 -> ... -> e49 -> canonical.
    // The old SyncService.canonicalId used step < 50 and would fail at exactly 50 edges; the
    // CanonicalResolver uses hop <= MAX_HOPS (50) so it handles this correctly.
    String now = Timestamps.format(clock.instant());
    List<String> chainIds = new java.util.ArrayList<>();
    for (int i = 0; i < 51; i++) {
      String id = UUID.randomUUID().toString();
      jdbcTemplate.update(
          "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by,"
              + " created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
          id,
          flavourId,
          "Chain50 Edition " + i,
          "chain50 edition " + i,
          aliceId,
          now,
          now);
      chainIds.add(id);
    }

    // Chain: source (index 0) -> e1 (index 1) -> ... -> canonical (index 50).
    String sourceId = chainIds.get(0);
    String canonicalId = chainIds.get(50);
    for (int i = 0; i < 50; i++) {
      jdbcTemplate.update(
          "UPDATE editions SET merged_into_id = ? WHERE id = ?",
          chainIds.get(i + 1),
          chainIds.get(i));
    }

    // Full snapshot: the source edition DTO's canonicalId must equal the final canonical.
    Map<String, Object> body = getJson(aliceCookie, null);
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));

    Map<String, Object> sourceEdition =
        editions.stream().filter(e -> sourceId.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(sourceEdition)
        .containsEntry("id", sourceId)
        .containsEntry("canonicalId", canonicalId);

    // The canonical edition itself resolves to itself.
    Map<String, Object> canonicalEdition =
        editions.stream().filter(e -> canonicalId.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(canonicalEdition).containsEntry("canonicalId", canonicalId);
  }

  // --- 22. Cluster-aware myFinds tie-break: equal effective time, earlier received_at wins ---

  @Test
  void myFindsTieBreaksEqualEffectiveByReceivedAt() throws Exception {
    String brandId = createBrand(aliceCookie, "MyFind Tie Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "MyFind Tie Flavour");
    String sourceId = createEdition(aliceCookie, flavourId, "Source Edition");
    String targetId = createEdition(aliceCookie, flavourId, "Target Edition");

    // Alice finds source at clock START with clientFoundAt 09:00 (within the 30-day clamp window).
    String sourcePhoto = uploadPhoto(aliceCookie, sourceId);
    createFind(aliceCookie, sourceId, sourcePhoto, "{\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}");

    // Advance clock 2 hours; Alice finds target with the SAME clientFoundAt. Both effective times
    // are equal (09:00 is within clamp for both creates), but source has earlier received_at.
    clock.advance(java.time.Duration.ofHours(2));
    String targetPhoto = uploadPhoto(aliceCookie, targetId);
    createFind(aliceCookie, targetId, targetPhoto, "{\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}");

    // Merge source into target.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + sourceId + "/merge")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + targetId + "\"}"))
        .andExpect(status().isOk());

    // myFinds: one entry mapped to canonical (target), but the photo is from the earlier-received
    // source find because it wins the tie-break on equal effective_found_at.
    Map<String, Object> body = getJson(aliceCookie, null);
    List<Map<String, Object>> myFinds = listOfMaps(body.get("myFinds"));
    assertThat(myFinds).hasSize(1);
    Map<String, Object> myFind = myFinds.get(0);
    assertThat(myFind)
        .containsEntry("editionId", targetId) // mapped to canonical
        .containsEntry("photoId", sourcePhoto) // earlier received_at wins over later target find
        .containsEntry("isDiscoverer", true)
        .containsEntry("discoveryBonus", 10);
  }

  // --- E11-S3: editionType in sync DTOs ---

  @Test
  void snapshotIncludesEditionTypeForStandardAndSpecial() throws Exception {
    String brandId = createBrand(aliceCookie, "Type Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Type Flavour");

    // Create a Standard edition via the mutation API (editionType STANDARD, no name).
    String standardBody =
        "{\"clientMutationId\":\""
            + UUID.randomUUID()
            + "\","
            + "\"type\":\"CREATE_EDITION\","
            + "\"payload\":{\"flavourId\":\""
            + flavourId
            + "\",\"editionType\":\"STANDARD\"}}";
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(standardBody))
        .andExpect(status().isOk());

    // Create a Special edition via the HTTP endpoint (editionType SPECIAL with name).
    String specialBody =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(aliceCookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"flavourId\":\""
                            + flavourId
                            + "\",\"editionType\":\"SPECIAL\",\"name\":\"Cherry Edition\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String specialEditionId = JsonPath.read(specialBody, "$.id");

    Map<String, Object> body = getJson(aliceCookie, null);
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(2);

    // Standard edition: editionType STANDARD, name "Standard".
    Map<String, Object> standardEdition =
        editions.stream()
            .filter(e -> "STANDARD".equals(e.get("editionType")))
            .findFirst()
            .orElseThrow();
    assertThat(standardEdition).containsEntry("name", "Standard");

    // Special edition: editionType SPECIAL with the given name.
    Map<String, Object> specialEdition =
        editions.stream()
            .filter(e -> specialEditionId.equals(e.get("id")))
            .findFirst()
            .orElseThrow();
    assertThat(specialEdition)
        .containsEntry("editionType", "SPECIAL")
        .containsEntry("name", "Cherry Edition");
  }

  @Test
  void deltaIncludesEditionTypeForChangedEditions() throws Exception {
    String brandId = createBrand(aliceCookie, "Delta Type Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Delta Type Flavour");

    long baseline = maxSeq();

    // Create a Standard edition via the mutation API.
    String standardBody =
        "{\"clientMutationId\":\""
            + UUID.randomUUID()
            + "\","
            + "\"type\":\"CREATE_EDITION\","
            + "\"payload\":{\"flavourId\":\""
            + flavourId
            + "\",\"editionType\":\"STANDARD\"}}";
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(standardBody))
        .andExpect(status().isOk());

    // Create a Special edition via the HTTP endpoint.
    String specialBody =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(aliceCookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        "{\"flavourId\":\""
                            + flavourId
                            + "\",\"editionType\":\"SPECIAL\",\"name\":\"Berry Edition\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String specialEditionId = JsonPath.read(specialBody, "$.id");

    // Delta from baseline includes both editions with their types.
    Map<String, Object> body = getJson(aliceCookie, String.valueOf(baseline));
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    assertThat(editions).hasSize(2);

    Map<String, Object> standardEdition =
        editions.stream()
            .filter(e -> "STANDARD".equals(e.get("editionType")))
            .findFirst()
            .orElseThrow();
    assertThat(standardEdition).containsEntry("name", "Standard");

    Map<String, Object> specialEdition =
        editions.stream()
            .filter(e -> specialEditionId.equals(e.get("id")))
            .findFirst()
            .orElseThrow();
    assertThat(specialEdition)
        .containsEntry("editionType", "SPECIAL")
        .containsEntry("name", "Berry Edition");
  }

  @Test
  void migratedRowWithLegacyStandardNameShowsEditionTypeStandard() throws Exception {
    String brandId = createBrand(aliceCookie, "Migrate Brand");
    String flavourId = createFlavour(aliceCookie, brandId, "Migrate Flavour");

    // Insert an edition row directly with name "Standard" and no edition_type (simulates a
    // pre-migration row). The migration would set edition_type to STANDARD; here we verify that
    // the sync DTO reads whatever is in the column.
    String editionId = UUID.randomUUID().toString();
    String now = Timestamps.format(clock.instant());
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at) VALUES (?, ?, 'Standard', 'standard', 'OURS', ?, ?, ?)",
        editionId,
        flavourId,
        aliceId,
        now,
        now);

    // The row has no edition_type yet (NULL). After the migration it would be STANDARD.
    // For this test we set it explicitly to verify the DTO reads it.
    jdbcTemplate.update("UPDATE editions SET edition_type = 'STANDARD' WHERE id = ?", editionId);

    Map<String, Object> body = getJson(aliceCookie, null);
    List<Map<String, Object>> editions = listOfMaps(body.get("editions"));
    Map<String, Object> migratedEdition =
        editions.stream().filter(e -> editionId.equals(e.get("id"))).findFirst().orElseThrow();
    assertThat(migratedEdition)
        .containsEntry("editionType", "STANDARD")
        .containsEntry("name", "Standard");
  }

  // --- Helpers ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  private long maxSeq() {
    Long value =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(seq),0) FROM sync_changes", Long.class);
    return value != null ? value : 0L;
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> getJson(Cookie cookie, String cursor) throws Exception {
    var builder = get("/api/sync/catalog").cookie(cookie);
    if (cursor != null) {
      builder.param("cursor", cursor);
    }
    MvcResult result = mockMvc.perform(builder).andExpect(status().isOk()).andReturn();
    return JsonPath.read(result.getResponse().getContentAsString(), "$");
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

  private void createEan(Cookie cookie, String code, String flavourId, String editionId)
      throws Exception {
    StringBuilder body = new StringBuilder("{\"code\":\"").append(code).append("\"");
    if (flavourId != null) {
      body.append(",\"flavourId\":\"").append(flavourId).append("\"");
    }
    if (editionId != null) {
      body.append(",\"editionId\":\"").append(editionId).append("\"");
    }
    body.append("}");
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body.toString()))
        .andExpect(status().isOk());
  }

  private String uploadPhoto(Cookie cookie, String editionId) throws Exception {
    // Insert the photo row directly: sync tests do not need real image bytes on disk.
    String photoId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, 'a.jpg',"
            + " 'a-prev.jpg', 1000, 500, 800, 600, 0, ?)",
        photoId,
        editionId,
        userIdOf(cookie),
        Timestamps.format(clock.instant()));
    return photoId;
  }

  private String userIdOf(Cookie cookie) {
    // Sessions are created per user in setUp; map the cookie value back to the user id.
    String token = cookie.getValue();
    String hash = ch.sprudello.scanister.auth.Crypto.hashToken(token);
    return jdbcTemplate.queryForObject(
        "SELECT user_id FROM user_sessions WHERE token_hash = ?", String.class, hash);
  }

  private void createFind(Cookie cookie, String editionId, String photoId, String extraJson)
      throws Exception {
    String body =
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + photoId
            + "\""
            + (extraJson != null ? "," + extraJson.substring(1, extraJson.length() - 1) : "")
            + "}";
    mockMvc
        .perform(
            post("/api/finds").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().isOk());
  }

  private void postWishlistMutation(Cookie cookie, String type, String editionId) throws Exception {
    mockMvc
        .perform(
            post("/api/sync/mutations")
                .cookie(cookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"clientMutationId\":\""
                        + UUID.randomUUID()
                        + "\","
                        + "\"type\":\""
                        + type
                        + "\","
                        + "\"payload\":{\"editionId\":\""
                        + editionId
                        + "\"}}"))
        .andExpect(status().isOk());
  }

  @SuppressWarnings("unchecked")
  private static List<Map<String, Object>> listOfMaps(Object value) {
    return (List<Map<String, Object>>) value;
  }

  @SuppressWarnings("unchecked")
  private static List<String> listOfStrings(Object value) {
    return (List<String>) value;
  }

  private static Map<String, Object> userById(List<Map<String, Object>> users, String id) {
    return users.stream()
        .filter(u -> id.equals(u.get("id")))
        .findFirst()
        .orElseThrow(() -> new AssertionError("User not found: " + id));
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-sync-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
