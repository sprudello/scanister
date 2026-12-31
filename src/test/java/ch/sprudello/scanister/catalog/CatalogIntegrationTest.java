package ch.sprudello.scanister.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for catalogue endpoints: brands, flavours, editions, EANs. */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(CatalogIntegrationTest.CatalogTestConfiguration.class)
class CatalogIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class CatalogTestConfiguration {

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

    // Clear catalogue tables in FK-safe order. photos.find_id references finds(id), so unlink
    // first; then delete finds before editions (finds.edition_id), and photos before editions
    // (photos.edition_id). edition_merges references editions, so it is deleted before them.
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM edition_merges");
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
    String aliceToken = sessionService.createSession(aliceId);
    String bobToken = sessionService.createSession(bobId);
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, aliceToken);
    bobCookie = new Cookie(SessionService.COOKIE_NAME, bobToken);
  }

  // --- Owned edition count tests (E1-S8) ---

  @Test
  void ownedEditionCountInBrandList() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String e1 = createEdition(bobCookie, flavourId, "250ml");
    createEdition(bobCookie, flavourId, "330ml");

    // Bob has a find on E1.
    insertFind(e1, bobId);

    mockMvc
        .perform(get("/api/catalog/brands").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$[0].editionCount").value(2));

    // Alice has no finds.
    mockMvc
        .perform(get("/api/catalog/brands").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(0));
  }

  @Test
  void ownedEditionCountInBrandDetail() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String e1 = createEdition(bobCookie, flavourId, "250ml");

    insertFind(e1, bobId);

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(1));

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(0))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(0));
  }

  @Test
  void ownedEditionCountInFlavourDetail() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String e1 = createEdition(bobCookie, flavourId, "250ml");
    String e2 = createEdition(bobCookie, flavourId, "330ml");

    insertFind(e1, bobId);

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.editions[0].id").value(e1))
        .andExpect(jsonPath("$.editions[0].owned").value(true))
        .andExpect(jsonPath("$.editions[1].id").value(e2))
        .andExpect(jsonPath("$.editions[1].owned").value(false));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(0))
        .andExpect(jsonPath("$.editions[0].owned").value(false))
        .andExpect(jsonPath("$.editions[1].owned").value(false));
  }

  @Test
  void ownedCountsAreScopedToRequester() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    // Editions ordered by name: e1 ("250ml") first, e2 ("330ml") second.
    String e1 = createEdition(bobCookie, flavourId, "250ml");
    String e2 = createEdition(bobCookie, flavourId, "330ml");

    // Alice has a find on e1. Charlie is disabled and has a find on e2: his find must never count
    // for anyone (disabled users are excluded from owned counts), and owned flags/counts are
    // scoped per caller — only the requester's own finds make an edition "owned".
    String charlieId = userRepository.insert("Charlie", "MEMBER", clock.instant());
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        charlieId);

    insertFind(e1, aliceId);
    insertFind(e2, charlieId);

    mockMvc
        .perform(get("/api/catalog/brands").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$[0].editionCount").value(2));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.editions[0].id").value(e1))
        .andExpect(jsonPath("$.editions[0].owned").value(true))
        .andExpect(jsonPath("$.editions[1].id").value(e2))
        .andExpect(jsonPath("$.editions[1].owned").value(false));

    // A disabled user with a session cookie is rejected (401), even for catalogue reads.
    String charlieToken = sessionService.createSession(charlieId);
    Cookie charlieCookie = new Cookie(SessionService.COOKIE_NAME, charlieToken);
    mockMvc
        .perform(get("/api/catalog/brands").cookie(charlieCookie))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void brandAggregatesCountsAcrossFlavours() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    // Flavours ordered by name: f1 ("Original") first with e1/e2, f2 ("Zero") second with e3.
    String f1 = createFlavour(bobCookie, brandId, "Original");
    String f2 = createFlavour(bobCookie, brandId, "Zero");
    String e1 = createEdition(bobCookie, f1, "250ml");
    createEdition(bobCookie, f1, "330ml");
    String e3 = createEdition(bobCookie, f2, "500ml");

    insertFind(e1, aliceId);
    insertFind(e3, aliceId);

    mockMvc
        .perform(get("/api/catalog/brands").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(2))
        .andExpect(jsonPath("$[0].editionCount").value(3))
        .andExpect(jsonPath("$[0].flavourCount").value(2));

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(2))
        .andExpect(jsonPath("$.flavours[0].id").value(f1))
        .andExpect(jsonPath("$.flavours[0].editionCount").value(2))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[1].id").value(f2))
        .andExpect(jsonPath("$.flavours[1].editionCount").value(1))
        .andExpect(jsonPath("$.flavours[1].ownedEditionCount").value(1));

    // Soft-delete f2: only f2's edition (e3) and Alice's find on it drop out of the brand
    // aggregates. f1 keeps both of its editions (e1 250ml and 330ml), so editionCount stays 2;
    // ownedEditionCount remains 1 (Alice's find on e1) and flavourCount drops to 1.
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?", Timestamps.format(clock.instant()), f2);

    mockMvc
        .perform(get("/api/catalog/brands").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].editionCount").value(2))
        .andExpect(jsonPath("$[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$[0].flavourCount").value(1));
  }

  @Test
  void countsUpdateAfterFindCreated() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    // Insert a photo row for Alice on the edition (columns per V6__photos.sql).
    String photoId = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, ?, ?, 1000,"
            + " 500, 800, 600, 0, ?)",
        photoId,
        editionId,
        aliceId,
        UUID.randomUUID().toString(),
        UUID.randomUUID().toString(),
        Timestamps.format(clock.instant()));

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photoId + "\"}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(get("/api/catalog/brands").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(1));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.editions[0].owned").value(true))
        .andExpect(jsonPath("$.editions[0].titlePhotoId").value(photoId))
        .andExpect(jsonPath("$.editions[0].ownerCount").value(1))
        .andExpect(jsonPath("$.editions[0].discovererName").value("Alice"));
  }

  @Test
  void deletedAndMergedEditionsExcludedFromOwnedCounts() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String e1 = createEdition(bobCookie, flavourId, "250ml");
    String e2 = createEdition(bobCookie, flavourId, "330ml");
    String e3 = createEdition(bobCookie, flavourId, "Limited Edition");

    insertFind(e1, bobId);
    insertFind(e2, bobId);
    insertFind(e3, bobId);

    // Delete E2.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?", Timestamps.format(clock.instant()), e2);

    // Merge E3 into E1.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);

    mockMvc
        .perform(get("/api/catalog/brands").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$[0].editionCount").value(1));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.editions").isArray())
        .andExpect(jsonPath("$.editions.length()").value(1))
        .andExpect(jsonPath("$.editions[0].id").value(e1));
  }

  // --- Cluster-aware owned counts and flavour summaries (E3-S3) ---

  @Test
  void findOnMergedAliasCountsTowardCanonicalOwnedCount() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String e1 = createEdition(bobCookie, flavourId, "250ml");
    String e3 = createEdition(bobCookie, flavourId, "Limited Edition");

    // Bob has a find only on the merged alias E3.
    insertFind(e3, bobId);

    // Merge E3 into E1.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);

    // The find on the alias counts toward canonical E1 ownership everywhere.
    mockMvc
        .perform(get("/api/catalog/brands").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(1));

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(1));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.editions.length()").value(1))
        .andExpect(jsonPath("$.editions[0].id").value(e1))
        .andExpect(jsonPath("$.editions[0].owned").value(true));

    // Alice owns nothing: ownership is scoped to the requester.
    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(0))
        .andExpect(jsonPath("$.editions[0].owned").value(false));
  }

  @Test
  void findOnDeletedClusterMemberDoesNotCountTowardOwnedCount() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String e1 = createEdition(bobCookie, flavourId, "250ml");
    String e3 = createEdition(bobCookie, flavourId, "Limited Edition");

    // Bob has a find only on E3, which is then deleted.
    insertFind(e3, bobId);
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?", Timestamps.format(clock.instant()), e3);

    // Merge E3 into E1: the cluster exists but its only find sits on a deleted edition.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);

    mockMvc
        .perform(get("/api/catalog/brands").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ownedEditionCount").value(0));

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(0))
        .andExpect(jsonPath("$.editions[0].owned").value(false));
  }

  @Test
  void flavourEditionSummaryIsClusterAwareAfterMerge() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String e1 = createEdition(bobCookie, flavourId, "250ml");
    String e3 = createEdition(bobCookie, flavourId, "Limited Edition");

    // Alice discovers E1 with a photo; Bob later finds the alias E3 with a photo.
    insertFindWithPhoto(e1, aliceId);
    clock.advance(java.time.Duration.ofHours(1));
    insertFindWithPhoto(e3, bobId);

    // Merge E3 into E1.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);

    // The flavour summary describes the whole cluster: one edition entry, Alice still the
    // discoverer (earliest effective find with photo), owner count covers both users.
    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editions.length()").value(1))
        .andExpect(jsonPath("$.editions[0].id").value(e1))
        .andExpect(jsonPath("$.editions[0].discovered").value(true))
        .andExpect(jsonPath("$.editions[0].discovererId").value(aliceId))
        .andExpect(jsonPath("$.editions[0].ownerCount").value(2));

    // The edition detail of the alias resolves to the same cluster view.
    mockMvc
        .perform(get("/api/catalog/editions/" + e3).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(e1))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.ownerCount").value(2));
  }

  // --- assertActiveEditionForPhoto (offline ADD_EDITION_PHOTO re-validation) ---

  @Test
  void assertActiveEditionForPhotoAcceptsActiveEdition() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    // No exception: the edition and its ancestors are all active.
    catalogService.assertActiveEditionForPhoto(editionId);
  }

  @Test
  void assertActiveEditionForPhotoRejectsUnknownEdition() {
    assertThatThrownBy(
            () -> catalogService.assertActiveEditionForPhoto(UUID.randomUUID().toString()))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
              assertThat(e.getCode()).isEqualTo("EDITION_NOT_FOUND");
            });
  }

  @Test
  void assertActiveEditionForPhotoRejectsSoftDeletedEdition() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        editionId);

    assertThatThrownBy(() -> catalogService.assertActiveEditionForPhoto(editionId))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
              assertThat(e.getCode()).isEqualTo("EDITION_NOT_FOUND");
            });
  }

  @Test
  void assertActiveEditionForPhotoRejectsMergedEdition() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String canonicalId = createEdition(bobCookie, flavourId, "250ml");
    String mergedId = createEdition(bobCookie, flavourId, "330ml");

    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", canonicalId, mergedId);
    assertThatThrownBy(() -> catalogService.assertActiveEditionForPhoto(mergedId))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
              assertThat(e.getCode()).isEqualTo("EDITION_NOT_FOUND");
            });
  }

  @Test
  void assertActiveEditionForPhotoRejectsDeletedFlavour() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);

    assertThatThrownBy(() -> catalogService.assertActiveEditionForPhoto(editionId))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
              assertThat(e.getCode()).isEqualTo("EDITION_NOT_FOUND");
            });
  }

  @Test
  void assertActiveEditionForPhotoRejectsDeletedBrand() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);

    assertThatThrownBy(() -> catalogService.assertActiveEditionForPhoto(editionId))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
              assertThat(e.getCode()).isEqualTo("EDITION_NOT_FOUND");
            });
  }

  // --- Helpers ---

  private void insertFind(String editionId, String userId) {
    String id = UUID.randomUUID().toString();
    Instant now = clock.instant();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, effective_found_at, received_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        id,
        editionId,
        userId,
        Timestamps.format(now),
        Timestamps.format(now),
        Timestamps.format(now));
  }

  /**
   * Inserts a find with a photo for the user; the photo becomes the discoverer's title photo.
   * Returns the inserted photo id.
   */
  private String insertFindWithPhoto(String editionId, String userId) {
    String findId = UUID.randomUUID().toString();
    String photoId = UUID.randomUUID().toString();
    Instant now = clock.instant();
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, ?, ?, 1000,"
            + " 500, 800, 600, 0, ?)",
        photoId,
        editionId,
        userId,
        UUID.randomUUID().toString(),
        UUID.randomUUID().toString(),
        Timestamps.format(now));
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, effective_found_at, received_at,"
            + " created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        findId,
        editionId,
        userId,
        photoId,
        Timestamps.format(now),
        Timestamps.format(now),
        Timestamps.format(now));
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", findId, photoId);
    return photoId;
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- Authentication tests ---

  @Test
  void endpointsRequireAuthentication() throws Exception {
    mockMvc.perform(get("/api/catalog/brands")).andExpect(status().isUnauthorized());

    mockMvc
        .perform(
            post("/api/catalog/brands")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Test\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(
            post("/api/catalog/flavours")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"brandId\":\"b1\",\"name\":\"Original\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(
            post("/api/catalog/editions")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"f1\",\"name\":\"250ml\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc
        .perform(
            post("/api/eans")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"flavourId\":\"f1\"}"))
        .andExpect(status().isUnauthorized());

    mockMvc.perform(get("/api/eans/4006381333931")).andExpect(status().isUnauthorized());

    // Detail endpoints also require authentication (unknown ids are fine; the filter rejects
    // before the controller runs).
    mockMvc.perform(get("/api/catalog/brands/nonexistent")).andExpect(status().isUnauthorized());

    mockMvc.perform(get("/api/catalog/flavours/nonexistent")).andExpect(status().isUnauthorized());

    mockMvc.perform(get("/api/catalog/editions/nonexistent")).andExpect(status().isUnauthorized());
  }

  // --- Brand tests ---

  @Test
  void memberCanCreateBrand() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").isNotEmpty())
        .andExpect(jsonPath("$.name").value("Red Bull"))
        .andExpect(jsonPath("$.normalizedName").value("red bull"))
        .andExpect(jsonPath("$.source").value("OURS"))
        .andExpect(jsonPath("$.createdBy").value(bobId))
        .andExpect(jsonPath("$.createdAt").isNotEmpty());

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM brands", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void adminCanCreateBrand() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Coca-Cola\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Coca-Cola"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM brands", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void brandWithOffSource() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Fanta\",\"source\":\"OPEN_FOOD_FACTS\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.source").value("OPEN_FOOD_FACTS"));

    String source = jdbcTemplate.queryForObject("SELECT source FROM brands", String.class);
    assertThat(source).isEqualTo("OPEN_FOOD_FACTS");
  }

  @Test
  void duplicateBrandRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_BRAND"));

    // Similar name allowed.
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull Summer\"}"))
        .andExpect(status().isOk());

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM brands", Integer.class);
    assertThat(count).isEqualTo(2);
  }

  @Test
  void normalizedDuplicateBrandRejected() throws Exception {
    createBrand(bobCookie, "Coca-Cola");

    // Lowercase variant rejected.
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"coca cola\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_BRAND"));

    // Punctuation variant rejected.
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"COCA-COLA!\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_BRAND"));

    // Similar name allowed.
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Coca Cola Zero\"}"))
        .andExpect(status().isOk());

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM brands", Integer.class);
    assertThat(count).isEqualTo(2);
  }

  @Test
  void invalidBrandSourceRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\",\"source\":\"NOPE\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void malformedJsonBodyRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{not json"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  @Test
  void nonObjectJsonBodyRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("[]"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  @Test
  void wrongTypedSourceRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\",\"source\":123}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void emptyBrandNameRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"   \"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void veryLongBrandNameRejected() throws Exception {
    String longName = "A".repeat(121);
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"" + longName + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void nbspOnlyBrandNameRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"\u00A0\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void punctuationOnlyBrandNameRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"!!!\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void exactly120CodePointBrandNameAccepted() throws Exception {
    String name = "A".repeat(120);
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"" + name + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value(name));
  }

  @Test
  void astralSupplementaryBrandNameWith120CodePointsAccepted() throws Exception {
    // U+10400 DESERET CAPITAL LETTER LONG I is a letter (Lo), one code point each.
    String name = new String(Character.toChars(0x10400)).repeat(120);
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"" + name + "\"}"))
        .andExpect(status().isOk())
        // Normalization lowercases U+10400 to U+10428 DESERET SMALL LETTER LONG I.
        .andExpect(
            jsonPath("$.normalizedName").value(new String(Character.toChars(0x10428)).repeat(120)));
  }

  @Test
  void trailingGarbageAfterJsonRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Red Bull\"}junk"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  @Test
  void oversizedJsonBodyRejected() throws Exception {
    // Build a body larger than 100_000 characters.
    String padding = "x".repeat(100_001);
    mockMvc
        .perform(
            post("/api/catalog/brands")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"" + padding + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
  }

  @Test
  void listBrandsWithCounts() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEdition(bobCookie, flavourId, "250ml");

    mockMvc
        .perform(get("/api/catalog/brands").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].id").value(brandId))
        .andExpect(jsonPath("$[0].name").value("Red Bull"))
        .andExpect(jsonPath("$[0].flavourCount").value(1))
        .andExpect(jsonPath("$[0].editionCount").value(1));
  }

  @Test
  void brandDetailWithFlavours() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEdition(bobCookie, flavourId, "250ml");

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(brandId))
        .andExpect(jsonPath("$.name").value("Red Bull"))
        .andExpect(jsonPath("$.flavours").isArray())
        .andExpect(jsonPath("$.flavours[0].id").value(flavourId))
        .andExpect(jsonPath("$.flavours[0].name").value("Original"))
        .andExpect(jsonPath("$.flavours[0].editionCount").value(1));
  }

  @Test
  void unknownBrandReturns404() throws Exception {
    mockMvc
        .perform(get("/api/catalog/brands/nonexistent").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));
  }

  // --- Flavour tests ---

  @Test
  void memberCanCreateFlavour() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");

    mockMvc
        .perform(
            post("/api/catalog/flavours")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"brandId\":\"" + brandId + "\",\"name\":\"Original\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").isNotEmpty())
        .andExpect(jsonPath("$.brandId").value(brandId))
        .andExpect(jsonPath("$.name").value("Original"))
        .andExpect(jsonPath("$.normalizedName").value("original"))
        .andExpect(jsonPath("$.source").value("OURS"))
        .andExpect(jsonPath("$.createdBy").value(bobId));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM flavours", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void duplicateFlavourRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/catalog/flavours")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"brandId\":\"" + brandId + "\",\"name\":\"Original\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_FLAVOUR"));

    // Similar name allowed.
    mockMvc
        .perform(
            post("/api/catalog/flavours")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"brandId\":\"" + brandId + "\",\"name\":\"Original Edition\"}"))
        .andExpect(status().isOk());

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM flavours", Integer.class);
    assertThat(count).isEqualTo(2);
  }

  @Test
  void normalizedDuplicateFlavourRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    createFlavour(bobCookie, brandId, "Crème");

    // Lowercase accent-free variant rejected.
    mockMvc
        .perform(
            post("/api/catalog/flavours")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"brandId\":\"" + brandId + "\",\"name\":\"creme\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_FLAVOUR"));

    // Same name allowed under a different brand.
    String otherBrandId = createBrand(bobCookie, "Coca-Cola");
    mockMvc
        .perform(
            post("/api/catalog/flavours")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"brandId\":\"" + otherBrandId + "\",\"name\":\"Crème\"}"))
        .andExpect(status().isOk());

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM flavours", Integer.class);
    assertThat(count).isEqualTo(2);
  }

  @Test
  void flavourUnderUnknownBrandReturns404() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/flavours")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"brandId\":\"nonexistent\",\"name\":\"Original\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));
  }

  @Test
  void flavourDetailWithEditions() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(flavourId))
        .andExpect(jsonPath("$.name").value("Original"))
        .andExpect(jsonPath("$.brandName").value("Red Bull"))
        .andExpect(jsonPath("$.editions").isArray())
        .andExpect(jsonPath("$.editions[0].id").value(editionId))
        .andExpect(jsonPath("$.editions[0].name").value("250ml"));
  }

  @Test
  void unknownFlavourReturns404() throws Exception {
    mockMvc
        .perform(get("/api/catalog/flavours/nonexistent").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));
  }

  @Test
  void flavourUnderDeletedBrandReturns404() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Soft-delete the brand: its flavours must no longer be reachable.
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("BRAND_NOT_FOUND"));
  }

  // --- Edition tests ---

  @Test
  void memberCanCreateEdition() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"250ml\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").isNotEmpty())
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.name").value("250ml"))
        .andExpect(jsonPath("$.normalizedName").value("250ml"))
        .andExpect(jsonPath("$.source").value("OURS"))
        .andExpect(jsonPath("$.createdBy").value(bobId));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM editions", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void duplicateEditionRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"250ml\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"))
        .andExpect(jsonPath("$.error.existingEditionId").value(editionId));

    // Similar name allowed.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"flavourId\":\"" + flavourId + "\",\"name\":\"250ml Limited Edition\"}"))
        .andExpect(status().isOk());

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM editions", Integer.class);
    assertThat(count).isEqualTo(2);
  }

  @Test
  void normalizedDuplicateEditionRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "Summer Edition");

    // Punctuation variant rejected with the existing edition id.
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"summer-edition!\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("DUPLICATE_EDITION"))
        .andExpect(jsonPath("$.error.existingEditionId").value(editionId));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM editions", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void editionUnderUnknownFlavourReturns404() throws Exception {
    mockMvc
        .perform(
            post("/api/catalog/editions")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"nonexistent\",\"name\":\"250ml\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));
  }

  @Test
  void unknownEditionReturns404() throws Exception {
    mockMvc
        .perform(get("/api/catalog/editions/nonexistent").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  // --- EAN tests ---

  @Test
  void memberCanCreateEanWithFlavourTarget() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "private, no-store"))
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.editionId").doesNotExist())
        .andExpect(jsonPath("$.existing").value(false))
        .andExpect(jsonPath("$.source").value("OURS"))
        .andExpect(jsonPath("$.createdBy").value(bobId))
        .andExpect(jsonPath("$.flavour.id").value(flavourId))
        .andExpect(jsonPath("$.flavour.name").value("Original"))
        .andExpect(jsonPath("$.edition").doesNotExist());

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void memberCanCreateEanWithEditionTarget() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333932\",\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("4006381333932"))
        .andExpect(jsonPath("$.flavourId").doesNotExist())
        .andExpect(jsonPath("$.editionId").value(editionId))
        .andExpect(jsonPath("$.existing").value(false))
        .andExpect(jsonPath("$.flavour").doesNotExist())
        .andExpect(jsonPath("$.edition.id").value(editionId))
        .andExpect(jsonPath("$.edition.name").value("250ml"))
        .andExpect(jsonPath("$.edition.flavourName").value("Original"))
        .andExpect(jsonPath("$.edition.brandName").value("Red Bull"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void eanLookupReturnsExistingMapping() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEan(bobCookie, "4006381333931", flavourId, null);

    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "private, no-store"))
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.existing").value(true))
        .andExpect(jsonPath("$.flavour.id").value(flavourId));
  }

  @Test
  void multipleEansCanShareOneCode() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId1 = createFlavour(bobCookie, brandId, "Original");
    String flavourId2 = createFlavour(bobCookie, brandId, "Zero Sugar");

    // First EAN maps to flavour1.
    createEan(bobCookie, "4006381333931", flavourId1, null);

    // Advance the clock so the two targets have distinct created_at values: targets are ordered
    // by created_at ASC, and equal timestamps would fall back to a non-deterministic tiebreak.
    clock.advance(Duration.ofSeconds(1));

    // Second EAN with same code but different target is allowed (multi-target E11-S5).
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"flavourId\":\"" + flavourId2 + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.flavourId").value(flavourId2))
        .andExpect(jsonPath("$.existing").value(false));

    // Both targets are stored.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(2);

    // Lookup returns both targets in the targets array.
    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.targets.length()").value(2))
        .andExpect(jsonPath("$.targets[0].flavourId").value(flavourId1))
        .andExpect(jsonPath("$.targets[1].flavourId").value(flavourId2));
  }

  @Test
  void duplicateTargetOnSameCodeReturnsExisting() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // First EAN maps to the flavour.
    createEan(bobCookie, "4006381333931", flavourId, null);

    // Second EAN with same code and same target is idempotent (returns existing).
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.existing").value(true));

    // Only one row is stored.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void reassignEanReplacesAllTargets() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId1 = createFlavour(bobCookie, brandId, "Original");
    String flavourId2 = createFlavour(bobCookie, brandId, "Zero Sugar");

    // Create two targets on the same code.
    createEan(bobCookie, "4006381333931", flavourId1, null);
    createEan(aliceCookie, "4006381333931", flavourId2, null);

    // Reassign to a third flavour.
    String flavourId3 = createFlavour(bobCookie, brandId, "Light");
    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId3 + "\"}"))
        .andExpect(status().isOk())
        .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "private, no-store"))
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.flavourId").value(flavourId3))
        .andExpect(jsonPath("$.existing").value(false));

    // Only one row remains, pointing at the new target.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);

    String storedFlavourId =
        jdbcTemplate.queryForObject(
            "SELECT flavour_id FROM eans WHERE code = ?", String.class, "4006381333931");
    assertThat(storedFlavourId).isEqualTo(flavourId3);
  }

  @Test
  void reassignEanNoOpReturnsExisting() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Create one target.
    createEan(bobCookie, "4006381333931", flavourId, null);

    // Reassign to the same target is a no-op and returns existing:true.
    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.flavourId").value(flavourId))
        .andExpect(jsonPath("$.existing").value(true));

    // Still only one row.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void reassignEanRecordsEditionChangeOnlyOnce() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    // Two targets on the same code: one flavour target and an edition target. The edition is
    // already among the removed rows' editions when it is also the new target.
    createEan(bobCookie, "4006381333931", flavourId, null);
    clock.advance(Duration.ofSeconds(1));
    createEan(aliceCookie, "4006381333931", null, editionId);

    long baseline =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(seq),0) FROM sync_changes", Long.class);

    // Reassign to the same edition target: it must be recorded exactly once.
    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("4006381333931"))
        .andExpect(jsonPath("$.editionId").value(editionId))
        .andExpect(jsonPath("$.existing").value(false));

    // Exactly one EDITION change row for the edition after the baseline.
    Integer editionChangeCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE seq > ? AND entity_type = 'EDITION'"
                + " AND entity_id = ?",
            Integer.class,
            baseline,
            editionId);
    assertThat(editionChangeCount).isEqualTo(1);

    // Exactly one EAN change row for the code after the baseline.
    Integer eanChangeCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM sync_changes WHERE seq > ? AND entity_type = 'EAN'"
                + " AND entity_id = ?",
            Integer.class,
            baseline,
            "4006381333931");
    assertThat(eanChangeCount).isEqualTo(1);

    // Only one row remains, pointing at the edition target.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void reassignEanUnknownCodeReturns404() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/eans/9999999999999/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EAN_NOT_FOUND"));
  }

  @Test
  void reassignEanUnknownTargetReturns404() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Create one target.
    createEan(bobCookie, "4006381333931", flavourId, null);

    // Reassign to an unknown flavour returns 404.
    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"nonexistent\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    // Still only the original row.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void reassignEanRequiresAuthentication() throws Exception {
    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"f1\"}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void reassignEanWithBothTargetsRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    // Create one target so the code exists and only the target shape is at fault.
    createEan(bobCookie, "4006381333931", flavourId, null);

    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"flavourId\":\"" + flavourId + "\",\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // The original row is untouched.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void reassignEanWithNeitherTargetRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Create one target so the code exists and only the target shape is at fault.
    createEan(bobCookie, "4006381333931", flavourId, null);

    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // The original row is untouched.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
  }

  @Test
  void reassignEanWithInvalidSourceRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String targetFlavourId = createFlavour(bobCookie, brandId, "Zero Sugar");

    // Create one target so the code exists and only the source is at fault.
    createEan(bobCookie, "4006381333931", flavourId, null);

    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + targetFlavourId + "\",\"source\":\"SOMETHING\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // The original row is untouched.
    String storedFlavourId =
        jdbcTemplate.queryForObject(
            "SELECT flavour_id FROM eans WHERE code = ?", String.class, "4006381333931");
    assertThat(storedFlavourId).isEqualTo(flavourId);
  }

  @Test
  void invalidEanCodeRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    // Too short.
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"1234567\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Too long.
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"12345678901234\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Non-digit.
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"40063813339A1\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void eanWithBothTargetsRejected() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"code\":\"4006381333931\",\"flavourId\":\""
                        + flavourId
                        + "\",\"editionId\":\""
                        + editionId
                        + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void eanWithNeitherTargetRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void eanWithUnknownTargetReturns404() throws Exception {
    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"flavourId\":\"nonexistent\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333932\",\"editionId\":\"nonexistent\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  @Test
  void unknownEanReturns404() throws Exception {
    mockMvc
        .perform(get("/api/eans/9999999999999").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EAN_NOT_FOUND"));
  }

  @Test
  void eightDigitEanAccepted() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"12345678\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("12345678"));

    mockMvc
        .perform(get("/api/eans/12345678").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("12345678"))
        .andExpect(jsonPath("$.flavourId").value(flavourId));
  }

  @Test
  void twelveDigitEanAccepted() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"123456789012\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("123456789012"));

    mockMvc
        .perform(get("/api/eans/123456789012").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("123456789012"))
        .andExpect(jsonPath("$.flavourId").value(flavourId));
  }

  @Test
  void createEanWithFlavourUnderDeletedBrandReturns404() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");

    softDeleteBrand(brandId);

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"flavourId\":\"" + flavourId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(0);
  }

  @Test
  void createEanWithEditionUnderDeletedFlavourReturns404() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    softDeleteFlavour(flavourId);

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(0);
  }

  @Test
  void createEanWithEditionUnderDeletedBrandReturns404() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");

    softDeleteBrand(brandId);

    mockMvc
        .perform(
            post("/api/eans")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"4006381333931\",\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(0);
  }

  @Test
  void reassignEanToFlavourUnderDeletedBrandReturns404AndKeepsExistingRow() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEan(bobCookie, "4006381333931", flavourId, null);

    String targetBrandId = createBrand(bobCookie, "Monster");
    String targetFlavourId = createFlavour(bobCookie, targetBrandId, "Original");
    softDeleteBrand(targetBrandId);

    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"flavourId\":\"" + targetFlavourId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("FLAVOUR_NOT_FOUND"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
    String storedFlavourId =
        jdbcTemplate.queryForObject(
            "SELECT flavour_id FROM eans WHERE code = ?", String.class, "4006381333931");
    assertThat(storedFlavourId).isEqualTo(flavourId);
  }

  @Test
  void reassignEanToEditionUnderDeletedFlavourReturns404AndKeepsExistingRow() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEan(bobCookie, "4006381333931", flavourId, null);

    String targetBrandId = createBrand(bobCookie, "Monster");
    String targetFlavourId = createFlavour(bobCookie, targetBrandId, "Original");
    String targetEditionId = createEdition(bobCookie, targetFlavourId, "250ml");
    softDeleteFlavour(targetFlavourId);

    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + targetEditionId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
    String storedFlavourId =
        jdbcTemplate.queryForObject(
            "SELECT flavour_id FROM eans WHERE code = ?", String.class, "4006381333931");
    assertThat(storedFlavourId).isEqualTo(flavourId);
  }

  @Test
  void reassignEanToEditionUnderDeletedBrandReturns404AndKeepsExistingRow() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEan(bobCookie, "4006381333931", flavourId, null);

    String targetBrandId = createBrand(bobCookie, "Monster");
    String targetFlavourId = createFlavour(bobCookie, targetBrandId, "Original");
    String targetEditionId = createEdition(bobCookie, targetFlavourId, "250ml");
    softDeleteBrand(targetBrandId);

    mockMvc
        .perform(
            post("/api/eans/4006381333931/reassign")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + targetEditionId + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM eans", Integer.class);
    assertThat(count).isEqualTo(1);
    String storedFlavourId =
        jdbcTemplate.queryForObject(
            "SELECT flavour_id FROM eans WHERE code = ?", String.class, "4006381333931");
    assertThat(storedFlavourId).isEqualTo(flavourId);
  }

  @Test
  void eanLookupFiltersTargetsWithDeletedAncestors() throws Exception {
    // Valid flavour target.
    String validBrandId = createBrand(bobCookie, "Valid Brand");
    String validFlavourId = createFlavour(bobCookie, validBrandId, "Original");
    createEan(bobCookie, "4006381333931", validFlavourId, null);

    clock.advance(Duration.ofSeconds(1));
    // Flavour target whose brand will be deleted.
    String deletedBrandId = createBrand(bobCookie, "Deleted Brand");
    String deletedBrandFlavourId = createFlavour(bobCookie, deletedBrandId, "Original");
    createEan(bobCookie, "4006381333931", deletedBrandFlavourId, null);

    clock.advance(Duration.ofSeconds(1));
    // Edition target whose flavour will be deleted.
    String flavourBrandId = createBrand(bobCookie, "Flavour Brand");
    String deletedFlavourId = createFlavour(bobCookie, flavourBrandId, "Original");
    String deletedFlavourEditionId = createEdition(bobCookie, deletedFlavourId, "250ml");
    createEan(bobCookie, "4006381333931", null, deletedFlavourEditionId);

    clock.advance(Duration.ofSeconds(1));
    // Edition target whose brand will be deleted.
    String editionBrandId = createBrand(bobCookie, "Edition Brand");
    String editionFlavourId = createFlavour(bobCookie, editionBrandId, "Original");
    String deletedBrandEditionId = createEdition(bobCookie, editionFlavourId, "250ml");
    createEan(bobCookie, "4006381333931", null, deletedBrandEditionId);

    softDeleteBrand(deletedBrandId);
    softDeleteFlavour(deletedFlavourId);
    softDeleteBrand(editionBrandId);

    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.flavourId").value(validFlavourId))
        .andExpect(jsonPath("$.targets.length()").value(1))
        .andExpect(jsonPath("$.targets[0].flavourId").value(validFlavourId));
  }

  @Test
  void eanLookupReturns404WhenOnlyFlavourTargetBrandDeleted() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEan(bobCookie, "4006381333931", flavourId, null);

    softDeleteBrand(brandId);

    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EAN_NOT_FOUND"));
  }

  @Test
  void eanLookupReturns404WhenOnlyEditionTargetFlavourDeleted() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");
    createEan(bobCookie, "4006381333931", null, editionId);

    softDeleteFlavour(flavourId);

    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EAN_NOT_FOUND"));
  }

  @Test
  void eanLookupReturns404WhenOnlyEditionTargetBrandDeleted() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    String editionId = createEdition(bobCookie, flavourId, "250ml");
    createEan(bobCookie, "4006381333931", null, editionId);

    softDeleteBrand(brandId);

    mockMvc
        .perform(get("/api/eans/4006381333931").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EAN_NOT_FOUND"));
  }

  @Test
  void brandsOrderedAlphabeticallyCaseInsensitive() throws Exception {
    createBrand(bobCookie, "zebra");
    createBrand(bobCookie, "Apple");
    createBrand(bobCookie, "banana");

    mockMvc
        .perform(get("/api/catalog/brands").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].name").value("Apple"))
        .andExpect(jsonPath("$[1].name").value("banana"))
        .andExpect(jsonPath("$[2].name").value("zebra"));
  }

  @Test
  void flavoursOrderedAlphabeticallyCaseInsensitive() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    createFlavour(bobCookie, brandId, "zebra");
    createFlavour(bobCookie, brandId, "Apple");
    createFlavour(bobCookie, brandId, "banana");

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.flavours[0].name").value("Apple"))
        .andExpect(jsonPath("$.flavours[1].name").value("banana"))
        .andExpect(jsonPath("$.flavours[2].name").value("zebra"));
  }

  @Test
  void editionsOrderedAlphabeticallyCaseInsensitive() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String flavourId = createFlavour(bobCookie, brandId, "Original");
    createEdition(bobCookie, flavourId, "zebra");
    createEdition(bobCookie, flavourId, "Apple");
    createEdition(bobCookie, flavourId, "banana");

    mockMvc
        .perform(get("/api/catalog/flavours/" + flavourId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editions[0].name").value("Apple"))
        .andExpect(jsonPath("$.editions[1].name").value("banana"))
        .andExpect(jsonPath("$.editions[2].name").value("zebra"));
  }

  @Test
  void brandDetailIncludesClusterAwareEditionsPerFlavour() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String f1 = createFlavour(bobCookie, brandId, "Original");
    String f2 = createFlavour(bobCookie, brandId, "Zero");

    // Flavour 1 editions created out of order; expected order is case-insensitive by name.
    String zebraId = createEdition(bobCookie, f1, "zebra");
    String appleId = createEdition(bobCookie, f1, "Apple");
    String bananaId = createEdition(bobCookie, f1, "banana");
    String deletedId = createEdition(bobCookie, f1, "Deleted One");
    String aliasId = createEdition(bobCookie, f1, "Limited Edition");

    // Flavour 2 editions, also created out of order.
    String fiveHundredId = createEdition(bobCookie, f2, "500ml");
    String twoFiftyId = createEdition(bobCookie, f2, "250ml");

    // Bob finds only the merged alias (with photo); Alice discovers banana (with photo);
    // Bob finds 250ml without a photo.
    String bobAliasPhotoId = insertFindWithPhoto(aliasId, bobId);
    String aliceBananaPhotoId = insertFindWithPhoto(bananaId, aliceId);
    // Title photos are flagged is_title=1 (as real find creation does).
    jdbcTemplate.update("UPDATE photos SET is_title = 1 WHERE id = ?", bobAliasPhotoId);
    jdbcTemplate.update("UPDATE photos SET is_title = 1 WHERE id = ?", aliceBananaPhotoId);
    insertFind(twoFiftyId, bobId);

    // Soft-delete one edition and merge the alias into Apple.
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        deletedId);
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", appleId, aliasId);

    // Bob: Apple is owned via the alias cluster and its summary is cluster-aware (discoverer,
    // title photo and owner count come from the alias find); banana is not his; 250ml is his.
    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(brandId))
        .andExpect(jsonPath("$.name").value("Red Bull"))
        .andExpect(jsonPath("$.ownedEditionCount").value(2))
        .andExpect(jsonPath("$.flavours[0].id").value(f1))
        .andExpect(jsonPath("$.flavours[0].editionCount").value(3))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[0].editions").isArray())
        .andExpect(jsonPath("$.flavours[0].editions.length()").value(3))
        .andExpect(jsonPath("$.flavours[0].editions[0].id").value(appleId))
        .andExpect(jsonPath("$.flavours[0].editions[0].flavourId").value(f1))
        .andExpect(jsonPath("$.flavours[0].editions[0].name").value("Apple"))
        .andExpect(jsonPath("$.flavours[0].editions[0].normalizedName").value("apple"))
        .andExpect(jsonPath("$.flavours[0].editions[0].editionType").value("SPECIAL"))
        .andExpect(jsonPath("$.flavours[0].editions[0].source").value("OURS"))
        .andExpect(jsonPath("$.flavours[0].editions[0].createdBy").value(bobId))
        .andExpect(jsonPath("$.flavours[0].editions[0].createdAt").isNotEmpty())
        .andExpect(jsonPath("$.flavours[0].editions[0].updatedAt").isNotEmpty())
        .andExpect(jsonPath("$.flavours[0].editions[0].titlePhotoId").value(bobAliasPhotoId))
        .andExpect(jsonPath("$.flavours[0].editions[0].discovererId").value(bobId))
        .andExpect(jsonPath("$.flavours[0].editions[0].discovererName").value("Bob"))
        .andExpect(jsonPath("$.flavours[0].editions[0].discovered").value(true))
        .andExpect(jsonPath("$.flavours[0].editions[0].ownerCount").value(1))
        .andExpect(jsonPath("$.flavours[0].editions[0].points.ownerCount").value(1))
        .andExpect(jsonPath("$.flavours[0].editions[0].points.activeMembers").value(2))
        .andExpect(jsonPath("$.flavours[0].editions[0].owned").value(true))
        .andExpect(jsonPath("$.flavours[0].editions[1].id").value(bananaId))
        .andExpect(jsonPath("$.flavours[0].editions[1].titlePhotoId").value(aliceBananaPhotoId))
        .andExpect(jsonPath("$.flavours[0].editions[1].discovererId").value(aliceId))
        .andExpect(jsonPath("$.flavours[0].editions[1].discovererName").value("Alice"))
        .andExpect(jsonPath("$.flavours[0].editions[1].discovered").value(true))
        .andExpect(jsonPath("$.flavours[0].editions[1].ownerCount").value(1))
        .andExpect(jsonPath("$.flavours[0].editions[1].owned").value(false))
        .andExpect(jsonPath("$.flavours[0].editions[2].id").value(zebraId))
        .andExpect(jsonPath("$.flavours[0].editions[2].discovered").value(false))
        .andExpect(jsonPath("$.flavours[0].editions[2].ownerCount").value(0))
        .andExpect(jsonPath("$.flavours[0].editions[2].points.ownerCount").value(0))
        .andExpect(jsonPath("$.flavours[0].editions[2].owned").value(false))
        .andExpect(jsonPath("$.flavours[1].id").value(f2))
        .andExpect(jsonPath("$.flavours[1].editionCount").value(2))
        .andExpect(jsonPath("$.flavours[1].ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[1].editions.length()").value(2))
        .andExpect(jsonPath("$.flavours[1].editions[0].id").value(twoFiftyId))
        .andExpect(jsonPath("$.flavours[1].editions[0].discovered").value(false))
        .andExpect(jsonPath("$.flavours[1].editions[0].ownerCount").value(1))
        .andExpect(jsonPath("$.flavours[1].editions[0].owned").value(true))
        .andExpect(jsonPath("$.flavours[1].editions[1].id").value(fiveHundredId))
        .andExpect(jsonPath("$.flavours[1].editions[1].ownerCount").value(0))
        .andExpect(jsonPath("$.flavours[1].editions[1].owned").value(false));

    // Alice: same cluster-aware fields, but ownership is scoped to her own finds.
    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[0].editions[0].titlePhotoId").value(bobAliasPhotoId))
        .andExpect(jsonPath("$.flavours[0].editions[0].discovererId").value(bobId))
        .andExpect(jsonPath("$.flavours[0].editions[0].ownerCount").value(1))
        .andExpect(jsonPath("$.flavours[0].editions[0].owned").value(false))
        .andExpect(jsonPath("$.flavours[0].editions[1].owned").value(true))
        .andExpect(jsonPath("$.flavours[1].editions[0].owned").value(false));

    // The brand-detail summaries match flavour detail for the same caller (Bob).
    mockMvc
        .perform(get("/api/catalog/flavours/" + f1).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editions.length()").value(3))
        .andExpect(jsonPath("$.editions[0].id").value(appleId))
        .andExpect(jsonPath("$.editions[0].titlePhotoId").value(bobAliasPhotoId))
        .andExpect(jsonPath("$.editions[0].discovererId").value(bobId))
        .andExpect(jsonPath("$.editions[0].discovered").value(true))
        .andExpect(jsonPath("$.editions[0].ownerCount").value(1))
        .andExpect(jsonPath("$.editions[0].points.ownerCount").value(1))
        .andExpect(jsonPath("$.editions[0].points.activeMembers").value(2))
        .andExpect(jsonPath("$.editions[0].owned").value(true))
        .andExpect(jsonPath("$.editions[1].id").value(bananaId))
        .andExpect(jsonPath("$.editions[1].owned").value(false))
        .andExpect(jsonPath("$.editions[2].id").value(zebraId));
  }

  @Test
  void brandDetailExcludesDeletedFlavourAndItsEditions() throws Exception {
    String brandId = createBrand(bobCookie, "Red Bull");
    String activeFlavourId = createFlavour(bobCookie, brandId, "Original");
    String activeEditionId = createEdition(bobCookie, activeFlavourId, "250ml");
    String deletedFlavourId = createFlavour(bobCookie, brandId, "Zero");
    String deletedEditionId = createEdition(bobCookie, deletedFlavourId, "500ml");

    // Bob owns both editions, so a leak of the deleted flavour would raise the owned counts.
    insertFind(activeEditionId, bobId);
    insertFind(deletedEditionId, bobId);

    softDeleteFlavour(deletedFlavourId);

    mockMvc
        .perform(get("/api/catalog/brands/" + brandId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(brandId))
        .andExpect(jsonPath("$.name").value("Red Bull"))
        .andExpect(jsonPath("$.ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours.length()").value(1))
        .andExpect(
            jsonPath("$.flavours[*].id")
                .value(org.hamcrest.Matchers.not(org.hamcrest.Matchers.hasItem(deletedFlavourId))))
        .andExpect(
            jsonPath("$.flavours[*].editions[*].id")
                .value(org.hamcrest.Matchers.not(org.hamcrest.Matchers.hasItem(deletedEditionId))))
        .andExpect(jsonPath("$.flavours[0].id").value(activeFlavourId))
        .andExpect(jsonPath("$.flavours[0].editionCount").value(1))
        .andExpect(jsonPath("$.flavours[0].ownedEditionCount").value(1))
        .andExpect(jsonPath("$.flavours[0].editions.length()").value(1))
        .andExpect(jsonPath("$.flavours[0].editions[0].id").value(activeEditionId))
        .andExpect(jsonPath("$.flavours[0].editions[0].owned").value(true));
  }

  // --- Helpers ---

  private String createBrand(Cookie cookie, String name) throws Exception {
    var result =
        mockMvc
            .perform(
                post("/api/catalog/brands")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn();
    String json = result.getResponse().getContentAsString();
    return extractId(json);
  }

  private String createFlavour(Cookie cookie, String brandId, String name) throws Exception {
    var result =
        mockMvc
            .perform(
                post("/api/catalog/flavours")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"brandId\":\"" + brandId + "\",\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn();
    String json = result.getResponse().getContentAsString();
    return extractId(json);
  }

  private String createEdition(Cookie cookie, String flavourId, String name) throws Exception {
    var result =
        mockMvc
            .perform(
                post("/api/catalog/editions")
                    .cookie(cookie)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"flavourId\":\"" + flavourId + "\",\"name\":\"" + name + "\"}"))
            .andExpect(status().isOk())
            .andReturn();
    String json = result.getResponse().getContentAsString();
    return extractId(json);
  }

  private void createEan(Cookie cookie, String code, String flavourId, String editionId)
      throws Exception {
    String body = "{\"code\":\"" + code + "\"";
    if (flavourId != null) {
      body += ",\"flavourId\":\"" + flavourId + "\"";
    }
    if (editionId != null) {
      body += ",\"editionId\":\"" + editionId + "\"";
    }
    body += "}";

    mockMvc
        .perform(
            post("/api/eans").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().isOk());
  }

  private void softDeleteBrand(String brandId) {
    jdbcTemplate.update(
        "UPDATE brands SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        brandId);
  }

  private void softDeleteFlavour(String flavourId) {
    jdbcTemplate.update(
        "UPDATE flavours SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        flavourId);
  }

  private String extractId(String json) {
    // Simple extraction of "id":"..." from JSON response.
    int start = json.indexOf("\"id\":\"") + 6;
    int end = json.indexOf("\"", start);
    return json.substring(start, end);
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-catalog-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
