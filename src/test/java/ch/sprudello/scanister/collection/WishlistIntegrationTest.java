package ch.sprudello.scanister.collection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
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
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/**
 * Integration tests for the private wish list (E5-S3): auth, privacy, canonical resolution and
 * sync.
 */
@SpringBootTest(classes = ScanisterApplication.class)
@Import(WishlistIntegrationTest.WishlistTestConfiguration.class)
class WishlistIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void wishlistProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.auth.public-origin", () -> "http://localhost:24751");
    registry.add("scanister.auth.webauthn-rp-id", () -> "localhost");
  }

  @TestConfiguration
  static class WishlistTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  @Autowired private WishlistService wishlistService;

  private MockMvc mockMvc;
  @Autowired private WebApplicationContext webApplicationContext;
  @Autowired private RequestLoggingFilter requestLoggingFilter;
  @Autowired private AuthFilter authFilter;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private MutableClock clock;
  @Autowired private UserRepository userRepository;
  @Autowired private SessionService sessionService;

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;
  private String brandId;
  private String flavourId;
  private String editionId;
  private String otherEditionId;

  @BeforeEach
  void setUp() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    // Clear tables in FK-safe order. wishlist_items references users and editions, so it is
    // deleted before them; edition_merges references editions too. catalog_admin_audit references
    // editions and users; content_revisions references users; client_mutations references users.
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

    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);

    brandId = insertBrand("Red Bull");
    flavourId = insertFlavour(brandId, "Original");
    editionId = insertEdition(flavourId, "Original 330ml");
    otherEditionId = insertEdition(flavourId, "Original 250ml");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- Authentication and privacy ---

  @Test
  void wishlistRequiresAuthentication() throws Exception {
    mockMvc.perform(get("/api/wishlist")).andExpect(status().isUnauthorized());

    mockMvc
        .perform(put("/api/wishlist/" + editionId))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(delete("/api/wishlist/" + editionId))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  @Test
  void wishlistResponsesAreNotCached() throws Exception {
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "private, no-store"));

    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "private, no-store"));

    mockMvc
        .perform(delete("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "private, no-store"));
  }

  @Test
  void wishlistIsPrivatePerUser() throws Exception {
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    // Bob sees his own (empty) list, never Alice's wish.
    mockMvc
        .perform(get("/api/wishlist").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));

    // And deleting from Bob's list does not remove Alice's wish.
    mockMvc
        .perform(delete("/api/wishlist/" + editionId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.removed").value(false));

    Integer aliceRows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(aliceRows).isEqualTo(1);
  }

  // --- Add (PUT) ---

  @Test
  void addWishReturnsFullDto() throws Exception {
    String photoId = insertPhoto(editionId, aliceId, true);
    insertFind(aliceId, editionId, photoId, "Berlin, Germany", "DE");

    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(editionId))
        .andExpect(jsonPath("$.createdAt").value(Timestamps.format(START)))
        .andExpect(jsonPath("$.editionName").value("Original 330ml"))
        .andExpect(jsonPath("$.editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.brandId").value(brandId))
        .andExpect(jsonPath("$.brandName").value("Red Bull"))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.flavourName").value("Original"))
        .andExpect(jsonPath("$.titlePhotoId").value(photoId))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.discovererName").value("Alice"))
        .andExpect(jsonPath("$.owners.length()").value(1))
        .andExpect(jsonPath("$.owners[0].userId").value(aliceId))
        .andExpect(jsonPath("$.owners[0].displayName").value("Alice"))
        .andExpect(jsonPath("$.owners[0].isDiscoverer").value(true))
        .andExpect(jsonPath("$.places.length()").value(1))
        .andExpect(jsonPath("$.places[0].userId").value(aliceId))
        .andExpect(jsonPath("$.places[0].placeText").value("Berlin, Germany"))
        .andExpect(jsonPath("$.places[0].placeCountry").value("DE"));

    // Wishing an edition the wisher does not own is allowed.
    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            bobId,
            editionId);
    assertThat(rows).isEqualTo(1);
  }

  @Test
  void addWishRejectsBlankUnknownAndDeletedEditions() throws Exception {
    // Blank edition id: the service rejects it with 400 VALIDATION_ERROR. (A whitespace-only
    // path segment never reaches the controller; AuthFilter answers it first.)
    assertThatThrownBy(() -> wishlistService.addWish(aliceId, " "))
        .isInstanceOf(ApiException.class)
        .satisfies(e -> {
          ApiException api = (ApiException) e;
          assertThat(api.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
          assertThat(api.getCode()).isEqualTo("VALIDATION_ERROR");
        });

    // Unknown edition: 404 EDITION_NOT_FOUND.
    mockMvc
        .perform(put("/api/wishlist/" + UUID.randomUUID()).cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Soft-deleted edition: 404 EDITION_NOT_FOUND.
    softDeleteEdition(editionId);
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Deleted parent flavour: 404 EDITION_NOT_FOUND.
    String otherFlavour = insertFlavour(brandId, "Yellow");
    String otherEdition = insertEdition(otherFlavour, "Tropical");
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        otherFlavour);
    mockMvc
        .perform(put("/api/wishlist/" + otherEdition).cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Deleted parent brand: 404 EDITION_NOT_FOUND.
    String otherBrand = insertBrand("Coca-Cola");
    String otherBrandFlavour = insertFlavour(otherBrand, "Original Taste");
    String otherBrandEdition = insertEdition(otherBrandFlavour, "330ml");
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        otherBrand);
    mockMvc
        .perform(put("/api/wishlist/" + otherBrandEdition).cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  @Test
  void duplicateAddIsIdempotentAndKeepsOriginalCreatedAt() throws Exception {
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    clock.advance(Duration.ofHours(2));
    String secondCreatedAt = Timestamps.format(clock.instant());
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.createdAt").value(Timestamps.format(START)));

    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(rows).isEqualTo(1);
    String stored =
        jdbcTemplate.queryForObject(
            "SELECT created_at FROM wishlist_items WHERE user_id = ?", String.class, aliceId);
    assertThat(stored).isEqualTo(Timestamps.format(START));
    assertThat(secondCreatedAt).isNotEqualTo(Timestamps.format(START));
  }

  // --- List (GET) ---

  @Test
  void listWishlistReturnsOwnWishesNewestFirst() throws Exception {
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(put("/api/wishlist/" + otherEditionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        // Newest wish first.
        .andExpect(jsonPath("$[0].editionId").value(otherEditionId))
        .andExpect(
            jsonPath("$[0].createdAt").value(Timestamps.format(START.plus(Duration.ofHours(1)))))
        .andExpect(jsonPath("$[1].editionId").value(editionId))
        .andExpect(jsonPath("$[1].createdAt").value(Timestamps.format(START)));
  }

  @Test
  void listWishlistOwnersAreActiveOnlyAndPlacesAreClusterWide() throws Exception {
    // Alice discovers with a photo and place; Bob owns without photo/place.
    String photoId = insertPhoto(editionId, aliceId, true);
    insertFind(aliceId, editionId, photoId, "Berlin, Germany", "de");
    insertFind(bobId, editionId, null, null, null);

    // A third user owns but is deleted: excluded from owners and places.
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    insertFind(carolId, editionId, null, "Zurich, Switzerland", "ch");
    jdbcTemplate.update(
        "UPDATE users SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        carolId);

    // A fourth user owns but is disabled: also excluded.
    String daveId = userRepository.insert("Dave", "MEMBER", clock.instant());
    insertFind(daveId, editionId, null, null, null);
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        daveId);

    mockMvc.perform(put("/api/wishlist/" + editionId).cookie(bobCookie)).andExpect(status().isOk());

    mockMvc
        .perform(get("/api/wishlist").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownerCount").value(2))
        .andExpect(jsonPath("$[0].owners.length()").value(2))
        // Discoverer first.
        .andExpect(jsonPath("$[0].owners[0].userId").value(aliceId))
        .andExpect(jsonPath("$[0].owners[0].isDiscoverer").value(true))
        .andExpect(jsonPath("$[0].owners[1].userId").value(bobId))
        .andExpect(jsonPath("$[0].owners[1].isDiscoverer").value(false))
        // Only Alice's place shows; deleted and disabled users are excluded.
        .andExpect(jsonPath("$[0].places.length()").value(1))
        .andExpect(jsonPath("$[0].places[0].userId").value(aliceId));
  }

  // --- Remove (DELETE) ---

  @Test
  void removeWishDeletesTheRow() throws Exception {
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    mockMvc
        .perform(delete("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(editionId))
        .andExpect(jsonPath("$.removed").value(true));

    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(rows).isZero();

    // Removing again is a no-op with removed false.
    mockMvc
        .perform(delete("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(editionId))
        .andExpect(jsonPath("$.removed").value(false));
  }

  @Test
  void removeWishForNonWishedOrUnknownEditionIsNoOp() throws Exception {
    // Known edition, never wished.
    mockMvc
        .perform(delete("/api/wishlist/" + otherEditionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(otherEditionId))
        .andExpect(jsonPath("$.removed").value(false));

    // Unknown edition id.
    String unknownId = UUID.randomUUID().toString();
    mockMvc
        .perform(delete("/api/wishlist/" + unknownId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(unknownId))
        .andExpect(jsonPath("$.removed").value(false));

    // Blank edition id: the service rejects it with 400 VALIDATION_ERROR. (A whitespace-only
    // path segment never reaches the controller; AuthFilter answers it first.)
    assertThatThrownBy(() -> wishlistService.removeWish(aliceId, " "))
        .isInstanceOf(ApiException.class)
        .satisfies(e -> {
          ApiException api = (ApiException) e;
          assertThat(api.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
          assertThat(api.getCode()).isEqualTo("VALIDATION_ERROR");
        });
  }

  // --- Merge behaviour ---

  @Test
  void wishOnAliasBeforeMergeShowsCanonicalAfterMerge() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");

    mockMvc.perform(put("/api/wishlist/" + aliasId).cookie(aliceCookie)).andExpect(status().isOk());

    // Merge the canonical into the alias: reads resolve to the alias as canonical.
    mergeEditions(editionId, aliasId);

    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(aliasId));
  }

  @Test
  void wishOnAliasAndCanonicalDedupesKeepingEarliestCreatedAt() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");

    // Wish the canonical first.
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());
    clock.advance(Duration.ofHours(1));
    // Merge the alias into the canonical, then wish via the alias id: it resolves to the
    // canonical edition and is ignored as a duplicate.
    mergeEditions(aliasId, editionId);
    mockMvc.perform(put("/api/wishlist/" + aliasId).cookie(aliceCookie)).andExpect(status().isOk());

    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(rows).isEqualTo(1);

    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(editionId))
        // Earliest createdAt kept.
        .andExpect(jsonPath("$[0].createdAt").value(Timestamps.format(START)));
  }

  @Test
  void wishOnAliasWhileMergedStoresCanonicalId() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");
    mergeEditions(editionId, aliasId);

    // Wishing the merged-away alias stores the canonical (alias) id.
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    String stored =
        jdbcTemplate.queryForObject(
            "SELECT edition_id FROM wishlist_items WHERE user_id = ?", String.class, aliceId);
    assertThat(stored).isEqualTo(aliasId);
  }

  @Test
  void addWishAfterMergeDoesNotCreateDuplicateAndKeepsEarliestCreatedAt() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");

    // Wish the alias while it is still separate.
    mockMvc.perform(put("/api/wishlist/" + aliasId).cookie(aliceCookie)).andExpect(status().isOk());

    // Merge the canonical into the alias: reads resolve to the alias as canonical.
    String mergeId = mergeEditionsReturningId(editionId, aliasId);

    // PUT the canonical (now merged away) and the alias while merged: both must be no-ops that
    // return the existing wish with its original createdAt, not a second row.
    clock.advance(Duration.ofHours(2));
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(aliasId))
        .andExpect(jsonPath("$.createdAt").value(Timestamps.format(START)));
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(put("/api/wishlist/" + aliasId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(aliasId))
        .andExpect(jsonPath("$.createdAt").value(Timestamps.format(START)));

    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(rows).isEqualTo(1);

    // Undo the merge: only the original alias wish remains; the PUT did not create a new
    // canonical wish that would reappear as a separate entry.
    undoMerge(mergeId);
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(aliasId))
        .andExpect(jsonPath("$[0].createdAt").value(Timestamps.format(START)));

    rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(rows).isEqualTo(1);
  }

  @Test
  void undoMergeShowsSeparateWishesAgain() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");

    // Wish both editions while separate.
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());
    clock.advance(Duration.ofHours(1));
    mockMvc.perform(put("/api/wishlist/" + aliasId).cookie(aliceCookie)).andExpect(status().isOk());

    // Merge: both wishes collapse into the canonical cluster.
    String mergeId = mergeEditionsReturningId(editionId, aliasId);
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(aliasId));

    // Undo: both wishes are visible again with their original createdAt values.
    undoMerge(mergeId);
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].editionId").value(aliasId))
        .andExpect(
            jsonPath("$[0].createdAt").value(Timestamps.format(START.plus(Duration.ofHours(1)))))
        .andExpect(jsonPath("$[1].editionId").value(editionId))
        .andExpect(jsonPath("$[1].createdAt").value(Timestamps.format(START)));
  }

  @Test
  void deleteCanonicalAfterMergeRemovesAliasRowAndUndoDoesNotResurrect() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    mergeEditions(editionId, aliasId);

    // Delete by canonical id removes the cluster rows (here: the raw canonical row).
    mockMvc
        .perform(delete("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(aliasId))
        .andExpect(jsonPath("$.removed").value(true));

    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(rows).isZero();

    // Undo the merge: the wish must not come back.
    String mergeId = jdbcTemplate.queryForObject("SELECT id FROM edition_merges", String.class);
    undoMerge(mergeId);
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void deleteAliasResolvesCanonicalAndRemovesClusterRows() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");
    // Wish the canonical while it is still separate.
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    mergeEditions(editionId, aliasId);

    // Delete via the merged-away alias id: resolves to the canonical and removes its rows.
    mockMvc
        .perform(delete("/api/wishlist/" + aliasId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(aliasId))
        .andExpect(jsonPath("$.removed").value(true));

    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", Integer.class, aliceId);
    assertThat(rows).isZero();
  }

  // --- Soft delete behaviour ---

  @Test
  void softDeletedEditionIsHiddenButRowRetainedAndRestoreReshows() throws Exception {
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    Instant deletedAt = clock.instant();
    softDeleteEdition(editionId);

    // Hidden from GET and sync while deleted.
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));
    assertThat(syncWishlist(aliceId)).isEmpty();

    // Row retained in the DB.
    Integer rows =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM wishlist_items WHERE user_id = ? AND edition_id = ?",
            Integer.class,
            aliceId,
            editionId);
    assertThat(rows).isEqualTo(1);

    // PUT on a deleted edition is rejected.
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // Restore: the wish reappears with its original createdAt.
    clock.advance(Duration.ofHours(3));
    restoreEdition(editionId);
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(editionId))
        .andExpect(jsonPath("$[0].createdAt").value(Timestamps.format(START)));

    // DELETE on a deleted edition still removes the retained row.
    mockMvc
        .perform(delete("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.removed").value(true));
  }

  @Test
  void softDeletedFlavourHidesWishUntilRestored() throws Exception {
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);

    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));
    assertThat(syncWishlist(aliceId)).isEmpty();

    jdbcTemplate.update("UPDATE flavours SET deleted_at = NULL WHERE id = ?", flavourId);
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1));
  }

  @Test
  void softDeletedBrandHidesWishUntilRestored() throws Exception {
    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());

    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);

    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));
    assertThat(syncWishlist(aliceId)).isEmpty();

    jdbcTemplate.update("UPDATE brands SET deleted_at = NULL WHERE id = ?", brandId);
    mockMvc
        .perform(get("/api/wishlist").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1));
  }

  // --- Sync view ---

  @Test
  void syncWishlistReturnsCanonicalDedupedVisibleItems() throws Exception {
    String aliasId = insertEdition(flavourId, "Original Limited");

    mockMvc
        .perform(put("/api/wishlist/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk());
    clock.advance(Duration.ofHours(1));
    mockMvc
        .perform(put("/api/wishlist/" + otherEditionId).cookie(aliceCookie))
        .andExpect(status().isOk());
    // Duplicate wish on the alias of the first edition: deduped, earliest createdAt kept.
    clock.advance(Duration.ofHours(1));
    mergeEditions(editionId, aliasId);
    mockMvc.perform(put("/api/wishlist/" + aliasId).cookie(aliceCookie)).andExpect(status().isOk());

    List<java.util.Map<String, Object>> items = syncWishlist(aliceId);
    assertThat(items).hasSize(2);
    // Newest first: otherEdition (wished at +1h), then the merged cluster (earliest +0h).
    assertThat(items.get(0))
        .containsEntry("editionId", otherEditionId)
        .containsEntry("createdAt", Timestamps.format(START.plus(Duration.ofHours(1))))
        .hasSize(2);
    assertThat(items.get(1))
        .containsEntry("editionId", aliasId)
        .containsEntry("createdAt", Timestamps.format(START))
        .hasSize(2);

    // Hidden cluster excluded from sync.
    softDeleteEdition(otherEditionId);
    List<java.util.Map<String, Object>> afterDelete = syncWishlist(aliceId);
    assertThat(afterDelete).hasSize(1);
    assertThat(afterDelete.get(0)).containsEntry("editionId", aliasId);
  }

  // --- Helpers ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  /** Calls the service's sync view directly (no endpoint in package P1). */
  private List<java.util.Map<String, Object>> syncWishlist(String userId) {
    return wishlistService.syncWishlist(userId);
  }

  private void mergeEditions(String sourceId, String targetId) throws Exception {
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", targetId, sourceId);
    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by,"
            + " merged_at, undone_at)"
            + " VALUES (?, ?, ?, ?, ?, NULL)",
        UUID.randomUUID().toString(),
        sourceId,
        targetId,
        aliceId,
        Timestamps.format(clock.instant()));
  }

  private String mergeEditionsReturningId(String sourceId, String targetId) throws Exception {
    String mergeId = UUID.randomUUID().toString();
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", targetId, sourceId);
    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by,"
            + " merged_at, undone_at)"
            + " VALUES (?, ?, ?, ?, ?, NULL)",
        mergeId,
        sourceId,
        targetId,
        aliceId,
        Timestamps.format(clock.instant()));
    return mergeId;
  }

  private void undoMerge(String mergeId) {
    jdbcTemplate.update(
        "UPDATE edition_merges SET undone_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        mergeId);
    // Clear the alias of whatever source this merge recorded.
    String sourceId =
        jdbcTemplate.queryForObject(
            "SELECT source_edition_id FROM edition_merges WHERE id = ?", String.class, mergeId);
    jdbcTemplate.update("UPDATE editions SET merged_into_id = NULL WHERE id = ?", sourceId);
  }

  private void softDeleteEdition(String id) {
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ?, deleted_by = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        aliceId,
        id);
  }

  private void restoreEdition(String id) {
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = NULL, deleted_by = NULL WHERE id = ?", id);
  }

  private String insertPhoto(String editionId, String userId, boolean isTitle) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at)"
            + " VALUES (?, ?, ?, ?, ?, 1000, 500, 800, 600, ?, ?)",
        id,
        editionId,
        userId,
        "photos/" + id + ".jpg",
        "photos/" + id + "-preview.jpg",
        isTitle ? 1 : 0,
        Timestamps.format(clock.instant()));
    return id;
  }

  private void insertFind(
      String userId, String editionId, String photoId, String placeText, String placeCountry) {
    String findId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, place_text, place_country, discovery_bonus,"
            + " created_at)"
            + " VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, ?)",
        findId,
        editionId,
        userId,
        photoId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        placeText,
        placeCountry,
        Timestamps.format(clock.instant()));
    if (photoId != null) {
      jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", findId, photoId);
    }
  }

  private String insertBrand(String name) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        name,
        name.toLowerCase(Locale.ROOT),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    return id;
  }

  private String insertFlavour(String brandId, String name) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        brandId,
        name,
        name.toLowerCase(Locale.ROOT),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    return id;
  }

  private String insertEdition(String flavourId, String name) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, edition_type, name, normalized_name, source,"
            + " created_by, created_at, updated_at)"
            + " VALUES (?, ?, 'SPECIAL', ?, ?, 'OURS', ?, ?, ?)",
        id,
        flavourId,
        name,
        name.toLowerCase(Locale.ROOT),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
    return id;
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-wishlist-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
