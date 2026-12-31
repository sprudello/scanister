package ch.sprudello.scanister.collection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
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
import ch.sprudello.scanister.catalog.EditionRepository;
import jakarta.servlet.http.Cookie;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.UUID;
import javax.imageio.ImageIO;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for finds, discoverer logic, title photos, places and collections (E1-S7). */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(FindIntegrationTest.FindTestConfiguration.class)
class FindIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void findProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class FindTestConfiguration {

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

  private String aliceId;
  private String bobId;
  private String carolId;
  private Cookie aliceCookie;
  private Cookie bobCookie;
  private Cookie carolCookie;
  private String editionId;
  private String otherEditionId;
  private final List<Path> createdFiles = new ArrayList<>();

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
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM eans");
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
    carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);
    carolCookie = sessionCookie(carolId);

    String brandId = insertBrand("Red Bull");
    String flavourId = insertFlavour(brandId, "Original");
    editionId = insertEdition(flavourId, "Original 330ml");
    otherEditionId = insertEdition(flavourId, "Original 250ml");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  // --- Authentication ---

  @Test
  void createFindRequiresAuthentication() throws Exception {
    mockMvc
        .perform(
            post("/api/finds")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"x\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc.perform(get("/api/collections/me")).andExpect(status().isUnauthorized());
  }

  // --- Happy path: discoverer, title photo, edition detail ---

  @Test
  void createFindWithPhotoAndPlaceMakesDiscoverer() throws Exception {
    String photoId = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photoId
                        + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\","
                        + "\"placeText\":\"  Berlin, Germany  \",\"placeCountry\":\"de\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.editionId").value(editionId))
        .andExpect(jsonPath("$.userId").value(aliceId))
        .andExpect(jsonPath("$.displayName").value("Alice"))
        .andExpect(jsonPath("$.photoId").value(photoId))
        .andExpect(jsonPath("$.clientFoundAt").value("2026-01-01T09:00:00.000Z"))
        .andExpect(jsonPath("$.effectiveFoundAt").value("2026-01-01T09:00:00.000Z"))
        .andExpect(jsonPath("$.receivedAt").value(Timestamps.format(START)))
        .andExpect(jsonPath("$.placeText").value("Berlin, Germany"))
        .andExpect(jsonPath("$.placeCountry").value("DE"))
        .andExpect(jsonPath("$.discoveryBonus").value(10))
        .andExpect(jsonPath("$.isDiscoverer").value(true))
        .andExpect(jsonPath("$.createdAt").value(Timestamps.format(START)));

    // Photo is title in DB.
    Integer isTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, photoId);
    assertThat(isTitle).isEqualTo(1);

    // Edition detail shows everything.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(editionId))
        .andExpect(jsonPath("$.name").value("Original 330ml"))
        .andExpect(jsonPath("$.titlePhotoId").value(photoId))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.discovererName").value("Alice"))
        .andExpect(jsonPath("$.discovered").value(true))
        .andExpect(jsonPath("$.ownerCount").value(1))
        .andExpect(jsonPath("$.owners.length()").value(1))
        .andExpect(jsonPath("$.owners[0].userId").value(aliceId))
        .andExpect(jsonPath("$.owners[0].displayName").value("Alice"))
        .andExpect(jsonPath("$.owners[0].isDiscoverer").value(true))
        .andExpect(jsonPath("$.places.length()").value(1))
        .andExpect(jsonPath("$.places[0].userId").value(aliceId))
        .andExpect(jsonPath("$.places[0].placeText").value("Berlin, Germany"))
        .andExpect(jsonPath("$.places[0].placeCountry").value("DE"))
        .andExpect(jsonPath("$.places[0].foundAt").value("2026-01-01T09:00:00.000Z"))
        .andExpect(jsonPath("$.myFind").doesNotExist())
        .andExpect(jsonPath("$.source").value("OURS"))
        // New fields from E1-S7 review: mergedIntoId and deletedAt (both null for active edition).
        .andExpect(jsonPath("$.mergedIntoId").isEmpty())
        .andExpect(jsonPath("$.deletedAt").isEmpty());

    // Owner sees own myFind.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.myFind.id").isNotEmpty())
        .andExpect(jsonPath("$.myFind.isDiscoverer").value(true))
        .andExpect(jsonPath("$.myFind.discoveryBonus").value(10));
  }

  @Test
  void secondFindLaterIsNotDiscovererAndTitleStays() throws Exception {
    String alicePhoto = uploadPhoto(aliceCookie, editionId);
    createFind(aliceCookie, editionId, alicePhoto, null);

    clock.advance(Duration.ofDays(2));
    String bobPhoto = uploadPhoto(bobCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + bobPhoto + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.userId").value(bobId))
        .andExpect(jsonPath("$.discoveryBonus").value(0))
        .andExpect(jsonPath("$.isDiscoverer").value(false));

    // Title photo remains Alice's.
    Integer aliceTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, alicePhoto);
    Integer bobTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, bobPhoto);
    assertThat(aliceTitle).isEqualTo(1);
    assertThat(bobTitle).isEqualTo(0);

    // Edition detail: two owners, Alice still discoverer.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.ownerCount").value(2))
        .andExpect(jsonPath("$.discovererId").value(aliceId))
        .andExpect(jsonPath("$.owners.length()").value(2))
        .andExpect(jsonPath("$.owners[0].userId").value(aliceId))
        .andExpect(jsonPath("$.owners[0].isDiscoverer").value(true))
        .andExpect(jsonPath("$.myFind").doesNotExist());

    // Non-owner third user sees all details, myFind null.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.titlePhotoId").value(alicePhoto))
        .andExpect(jsonPath("$.myFind").doesNotExist());
  }

  @Test
  void duplicateFindSameUserEditionRejected() throws Exception {
    String photo1 = uploadPhoto(aliceCookie, editionId);
    createFind(aliceCookie, editionId, photo1, null);

    String photo2 = uploadPhoto(aliceCookie, editionId);
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo2 + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("FIND_ALREADY_EXISTS"));
  }

  // --- Effective time clamping ---

  @Test
  void futureClientFoundAtClampedToReceivedAt() throws Exception {
    String photoId = uploadPhoto(aliceCookie, editionId);
    String future = Timestamps.format(START.plus(Duration.ofDays(5)));

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photoId
                        + "\",\"clientFoundAt\":\""
                        + future
                        + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.effectiveFoundAt").value(Timestamps.format(START)))
        .andExpect(jsonPath("$.clientFoundAt").value(future));
  }

  @Test
  void oldClientFoundAtClampedToLowerBound() throws Exception {
    String photoId = uploadPhoto(aliceCookie, editionId);
    // Older than 30 days before received time.
    String tooOld = Timestamps.format(START.minus(Duration.ofDays(45)));

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photoId
                        + "\",\"clientFoundAt\":\""
                        + tooOld
                        + "\"}"))
        .andExpect(status().isOk())
        .andExpect(
            jsonPath("$.effectiveFoundAt")
                .value(Timestamps.format(START.minus(Duration.ofDays(30)))));
  }

  @Test
  void boundaryClientFoundAtAcceptedInclusively() throws Exception {
    String photoId = uploadPhoto(aliceCookie, editionId);
    String exactlyLower = Timestamps.format(START.minus(Duration.ofDays(30)));

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photoId
                        + "\",\"clientFoundAt\":\""
                        + exactlyLower
                        + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.effectiveFoundAt").value(exactlyLower));

    // Exactly receivedAt is also accepted (upper bound inclusive).
    String otherPhoto = uploadPhoto(bobCookie, editionId);
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + otherPhoto
                        + "\",\"clientFoundAt\":\""
                        + Timestamps.format(START)
                        + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.effectiveFoundAt").value(Timestamps.format(START)));
  }

  @Test
  void invalidClientFoundAtRejected() throws Exception {
    String photoId = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photoId
                        + "\",\"clientFoundAt\":\"not-a-timestamp\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  // --- Discoverer tie-break ---

  @Test
  void earlierReceivedAtWinsDiscovererTieBreak() throws Exception {
    // Bob's find has the same effective time as Alice's but is received earlier -> Bob wins.
    String alicePhoto = uploadPhoto(aliceCookie, editionId);
    clock.advance(Duration.ofHours(2));
    String bobPhoto = uploadPhoto(bobCookie, editionId);

    // Both claim the same effective time (same clientFoundAt). Bob's find is created first so
    // received_at is earlier; advance the clock between calls to make received_at differ.
    createFindWithBody(
        bobCookie,
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + bobPhoto
            + "\",\"clientFoundAt\":\"2026-01-01T08:00:00Z\"}");
    clock.advance(Duration.ofHours(1)); // Bob received at START+2h, Alice at START+3h.
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + alicePhoto
            + "\",\"clientFoundAt\":\"2026-01-01T08:00:00Z\"}");

    // Bob received earlier, so with equal effective times Bob is the discoverer.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.titlePhotoId").value(bobPhoto));

    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, bobId);
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, aliceId);
    assertThat(bobBonus).isEqualTo(10);
    assertThat(aliceBonus).isEqualTo(0);
  }

  @Test
  void idTieBreakWhenEffectiveAndReceivedTimesEqual() throws Exception {
    // Insert two finds directly with identical effective_found_at and received_at, but ids such
    // that the lexicographically smaller id wins. Photos have is_title=0 so the unique partial
    // index on title photos is not violated; find_id links are set to satisfy FKs.
    String editionId =
        insertEdition(insertFlavour(insertBrand("TieBreak Brand"), "Tie Flavour"), "Tie Edition");

    String alicePhotoId = UUID.randomUUID().toString();
    String bobPhotoId = UUID.randomUUID().toString();
    String aliceFindId = "a-find-id-00000000-0000-0000-000000000001"; // lexicographically smaller
    String bobFindId = "b-find-id-00000000-0000-0000-000000000002";

    Instant now = clock.instant();
    String nowStr = Timestamps.format(now);

    // Insert photos (is_title=0 so unique title index not violated).
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, 'a.jpg',"
            + " 'a-prev.jpg', 1000, 500, 800, 600, 0, ?)",
        alicePhotoId,
        editionId,
        aliceId,
        nowStr);
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, 'b.jpg',"
            + " 'b-prev.jpg', 1000, 500, 800, 600, 0, ?)",
        bobPhotoId,
        editionId,
        bobId,
        nowStr);

    // Insert finds with identical effective_found_at and received_at.
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
        aliceFindId,
        editionId,
        aliceId,
        alicePhotoId,
        nowStr,
        nowStr,
        nowStr,
        nowStr);
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
        bobFindId,
        editionId,
        bobId,
        bobPhotoId,
        nowStr,
        nowStr,
        nowStr,
        nowStr);

    // Link photos to finds (satisfies FK and unique partial index on find_id).
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", aliceFindId, alicePhotoId);
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", bobFindId, bobPhotoId);

    // Set title photo (Alice's, since she wins the tie-break). This exercises clearTitlePhotos.
    jdbcTemplate.update("UPDATE photos SET is_title = 1 WHERE id = ?", alicePhotoId);

    // Alice's find has the smaller id, so she wins the tie-break.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(aliceId));
  }

  // --- Photo ownership / edition validation ---

  @Test
  void otherUsersPhotoRejected() throws Exception {
    String bobPhoto = uploadPhoto(bobCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + bobPhoto + "\"}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_OWNED"));
  }

  @Test
  void photoFromAnotherEditionRejected() throws Exception {
    String otherPhoto = uploadPhoto(aliceCookie, otherEditionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + otherPhoto + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_EDITION_MISMATCH"));
  }

  @Test
  void alreadyUsedPhotoRejected() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    createFind(aliceCookie, editionId, photo, null);

    // Bob tries to reuse Alice's (already linked) photo on the same edition.
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo + "\"}"))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_OWNED"));

    // Same user, different edition, same photo -> mismatch before already-used check.
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\"" + otherEditionId + "\",\"photoId\":\"" + photo + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_EDITION_MISMATCH"));
  }

  @Test
  void deletedPhotoRejected() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    jdbcTemplate.update(
        "UPDATE photos SET deleted_at = ? WHERE id = ?", Timestamps.format(clock.instant()), photo);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_FOUND"));
  }

  @Test
  void unknownPhotoRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\"00000000-0000-0000-0000-000000000000\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_FOUND"));
  }

  @Test
  void unknownEditionRejected() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\"00000000-0000-0000-0000-000000000000\",\"photoId\":\""
                        + photo
                        + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  @Test
  void dbUniqueConstraintViolationReturns409() throws Exception {
    // Insert a find directly via JdbcTemplate to test the DB-level unique constraint.
    String photo = uploadPhoto(aliceCookie, editionId);
    String nowStr = Timestamps.format(clock.instant());
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
        UUID.randomUUID().toString(),
        editionId,
        aliceId,
        photo,
        nowStr,
        nowStr,
        nowStr,
        nowStr);

    // Now try to create another find for the same user/edition via API -> should get 409.
    String photo2 = uploadPhoto(aliceCookie, editionId);
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo2 + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("FIND_ALREADY_EXISTS"));
  }

  @Test
  void backdatedTakeoverMovesDiscovererAndTitle() throws Exception {
    // Alice has a find with bonus 10 and title photo.
    String alicePhoto = uploadPhoto(aliceCookie, editionId);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + alicePhoto
            + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}");

    // Bob creates a find with clientFoundAt earlier within clamp (advance clock so received_at
    // differs).
    clock.advance(Duration.ofHours(1));
    String bobPhoto = uploadPhoto(bobCookie, editionId);
    createFindWithBody(
        bobCookie,
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + bobPhoto
            + "\",\"clientFoundAt\":\"2026-01-01T08:30:00Z\"}");

    // Bob becomes discoverer: GET edition shows Bob's id and photo.
    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.titlePhotoId").value(bobPhoto));

    // DB finds: Bob discovery_bonus 10, Alice 0.
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, bobId);
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, aliceId);
    assertThat(bobBonus).isEqualTo(10);
    assertThat(aliceBonus).isEqualTo(0);

    // Photos: Bob is_title 1, Alice is_title 0.
    Integer bobTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, bobPhoto);
    Integer aliceTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, alicePhoto);
    assertThat(bobTitle).isEqualTo(1);
    assertThat(aliceTitle).isEqualTo(0);
  }

  @Test
  void photoAlreadyUsedByAnotherFindReturns409() throws Exception {
    // Seed: Alice has a photo P on edition E, Bob has a find for E with photo_id NULL.
    String alicePhoto = uploadPhoto(aliceCookie, editionId);

    // Bob creates a find without a photo (photo_id NULL).
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at)"
            + " VALUES (?, ?, ?, NULL, ?, ?, ?, 0, ?)",
        UUID.randomUUID().toString(),
        editionId,
        bobId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));

    // Link Alice's photo to Bob's find (simulates a race or data corruption).
    String bobFindId =
        jdbcTemplate.queryForObject("SELECT id FROM finds WHERE user_id = ?", String.class, bobId);
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", bobFindId, alicePhoto);

    // Alice tries to create a find with her photo (already linked) -> 409 PHOTO_ALREADY_USED.
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + alicePhoto + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("PHOTO_ALREADY_USED"));
  }

  @Test
  void deletedEditionRejected() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  @Test
  void mergedEditionRejected() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ? WHERE id = ?", otherEditionId, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  @Test
  void missingEditionIdOrPhotoIdRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"photoId\":\"x\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  // --- Place validation ---

  @Test
  void tooLongPlaceTextRejected() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    String longText = "A".repeat(101);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photo
                        + "\",\"placeText\":\""
                        + longText
                        + "\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void invalidPlaceCountryRejected() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photo
                        + "\",\"placeCountry\":\"XX\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photo
                        + "\",\"placeCountry\":\"DEU\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void blankPlaceTextStoredAsNull() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photo
                        + "\",\"placeText\":\"   \"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.placeText").doesNotExist());

    String placeText = jdbcTemplate.queryForObject("SELECT place_text FROM finds", String.class);
    assertThat(placeText).isNull();
  }

  @Test
  void missingPlaceFieldsAreOptional() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.placeText").doesNotExist())
        .andExpect(jsonPath("$.placeCountry").doesNotExist());
  }

  // --- JSON type validation (strictString) ---

  @Test
  void wrongJsonTypeForPlaceTextReturns400() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photo
                        + "\",\"placeText\":123}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void wrongJsonTypeForClientFoundAtReturns400() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"editionId\":\""
                        + editionId
                        + "\",\"photoId\":\""
                        + photo
                        + "\",\"clientFoundAt\":123}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  // --- Collections ---

  @Test
  void myCollectionListsOwnFindsWithNames() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    createFind(aliceCookie, editionId, photo, null);

    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$[0].editionId").value(editionId))
        .andExpect(jsonPath("$[0].editionName").value("Original 330ml"))
        // Edition type (E11-S3): the fixture inserts editions without a type, so SPECIAL is the
        // schema default.
        .andExpect(jsonPath("$[0].editionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$[0].brandName").value("Red Bull"))
        .andExpect(jsonPath("$[0].flavourName").value("Original"))
        .andExpect(jsonPath("$[0].photoId").value(photo))
        .andExpect(jsonPath("$[0].titlePhotoId").value(photo))
        .andExpect(jsonPath("$[0].isDiscoverer").value(true))
        .andExpect(jsonPath("$[0].effectiveFoundAt").value(Timestamps.format(START)))
        .andExpect(jsonPath("$[0].deleted").value(false));
  }

  @Test
  void myCollectionEmptyForNewUser() throws Exception {
    mockMvc
        .perform(get("/api/collections/me").cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void userCollectionRequiresAuthentication() throws Exception {
    mockMvc
        .perform(get("/api/collections/" + aliceId))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
  }

  @Test
  void clientFoundAtDefaultsToReceivedAtWhenAbsent() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);

    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + editionId + "\",\"photoId\":\"" + photo + "\"}"))
        .andExpect(status().isOk())
        // clientFoundAt should default to receivedAt (START) when not provided.
        .andExpect(jsonPath("$.clientFoundAt").value(Timestamps.format(START)))
        .andExpect(jsonPath("$.receivedAt").value(Timestamps.format(START)));

    // Verify in DB that client_found_at is set to received_at.
    String clientFoundAt =
        jdbcTemplate.queryForObject("SELECT client_found_at FROM finds", String.class);
    assertThat(clientFoundAt).isEqualTo(Timestamps.format(START));
  }

  @Test
  void userCollectionOfOtherActiveUserWorks() throws Exception {
    String alicePhoto = uploadPhoto(aliceCookie, editionId);
    createFind(aliceCookie, editionId, alicePhoto, null);
    String bobPhoto = uploadPhoto(bobCookie, otherEditionId);
    createFind(bobCookie, otherEditionId, bobPhoto, null);

    // Bob viewing Alice: envelope with Alice's identity and her items.
    mockMvc
        .perform(get("/api/collections/" + aliceId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.user.id").value(aliceId))
        .andExpect(jsonPath("$.user.displayName").value("Alice"))
        .andExpect(jsonPath("$.user.formerMember").value(false))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].editionId").value(editionId))
        .andExpect(jsonPath("$.items[0].photoId").value(alicePhoto))
        .andExpect(jsonPath("$.items[0].isDiscoverer").value(true));

    // Carol viewing Bob: another member sees Bob's items.
    mockMvc
        .perform(get("/api/collections/" + bobId).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.user.id").value(bobId))
        .andExpect(jsonPath("$.user.displayName").value("Bob"))
        .andExpect(jsonPath("$.user.formerMember").value(false))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].editionId").value(otherEditionId))
        .andExpect(jsonPath("$.items[0].photoId").value(bobPhoto));

    // Viewing your own userId returns the same items as /me.
    mockMvc
        .perform(get("/api/collections/" + aliceId).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.user.id").value(aliceId))
        .andExpect(jsonPath("$.user.displayName").value("Alice"))
        .andExpect(jsonPath("$.user.formerMember").value(false))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].editionId").value(editionId))
        .andExpect(jsonPath("$.items[0].photoId").value(alicePhoto))
        .andExpect(jsonPath("$.items[0].isDiscoverer").value(true));

    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(editionId))
        .andExpect(jsonPath("$[0].photoId").value(alicePhoto))
        .andExpect(jsonPath("$[0].isDiscoverer").value(true));
  }

  @Test
  void formerMemberCollectionIsEmptyList() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    createFind(aliceCookie, editionId, photo, null);

    // Simulate self-delete: anonymise to an arbitrary stored name and mark deleted (both
    // disabled_at and deleted_at set, like admin delete and self-delete do). The envelope must
    // still report the constant "Former member", not the stored display_name.
    jdbcTemplate.update(
        "UPDATE users SET display_name = 'Anonymised User', deleted_at = ?, disabled_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        aliceId);

    mockMvc
        .perform(get("/api/collections/" + aliceId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.user.id").value(aliceId))
        .andExpect(jsonPath("$.user.displayName").value("Former member"))
        .andExpect(jsonPath("$.user.formerMember").value(true))
        .andExpect(jsonPath("$.items.length()").value(0));
  }

  @Test
  void disabledUserCollectionReturns404() throws Exception {
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        aliceId);

    mockMvc
        .perform(get("/api/collections/" + aliceId).cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("USER_NOT_FOUND"));
  }

  @Test
  void unknownUserCollectionReturns404() throws Exception {
    mockMvc
        .perform(get("/api/collections/00000000-0000-0000-0000-000000000000").cookie(bobCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("USER_NOT_FOUND"));
  }

  // --- Privacy: disabled/deleted users' places and discoverer name ---

  @Test
  void deletedUserPlaceNotExposedInEditionDetail() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + photo
            + "\",\"placeText\":\"Berlin\",\"placeCountry\":\"DE\"}");

    // Mark Alice as deleted (former member).
    jdbcTemplate.update(
        "UPDATE users SET display_name = 'Former member', deleted_at = ?, disabled_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        aliceId);

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(bobCookie))
        .andExpect(status().isOk())
        // Alice's place is not in the places list.
        .andExpect(jsonPath("$.places.length()").value(0))
        // Her discovererName shows as 'Former member'.
        .andExpect(jsonPath("$.discovererName").value("Former member"));
  }

  @Test
  void disabledUserPlaceAndOwnerHidden() throws Exception {
    String photo = uploadPhoto(aliceCookie, editionId);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + editionId
            + "\",\"photoId\":\""
            + photo
            + "\",\"placeText\":\"Munich\",\"placeCountry\":\"DE\"}");

    // Mark Alice as disabled (not deleted).
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        aliceId);

    mockMvc
        .perform(get("/api/catalog/editions/" + editionId).cookie(bobCookie))
        .andExpect(status().isOk())
        // Alice's place is not in the places list.
        .andExpect(jsonPath("$.places.length()").value(0))
        // She is not in the owners list (disabled users excluded).
        .andExpect(jsonPath("$.owners.length()").value(0));
  }

  // --- Cluster-aware finds and collections (E3-S3) ---

  @Test
  void duplicateFindOnMergedAliasRejected() throws Exception {
    String brandId = insertBrand("Cluster Brand");
    String flavourId = insertFlavour(brandId, "Original");
    String e1 = insertEdition(flavourId, "250ml");
    String e3 = insertEdition(flavourId, "Limited Edition");

    // Alice has a find on the alias E3 before the merge.
    String alicePhotoE3 = uploadPhoto(aliceCookie, e3);
    createFind(aliceCookie, e3, alicePhotoE3, null);

    // Merge E3 into E1.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);

    // Alice tries to find the canonical E1: the cluster-wide duplicate check sees her find on the
    // merged alias and rejects with 409.
    String alicePhotoE1 = uploadPhoto(aliceCookie, e1);
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(aliceCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + e1 + "\",\"photoId\":\"" + alicePhotoE1 + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.error.code").value("FIND_ALREADY_EXISTS"));

    // Bob has no find in the cluster, so his find on E1 succeeds.
    String bobPhoto = uploadPhoto(bobCookie, e1);
    createFind(bobCookie, e1, bobPhoto, null);

    // A merged alias is not a valid find target: createFind rejects it with 404 before the
    // duplicate check (photo upload on a merged edition is also rejected per E1-S7). Bob's photo
    // belongs to E1, so the mismatch would surface only if the edition check were skipped.
    mockMvc
        .perform(
            post("/api/finds")
                .cookie(bobCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"editionId\":\"" + e3 + "\",\"photoId\":\"" + bobPhoto + "\"}"))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));

    // The alias still resolves to its canonical cluster in edition detail.
    mockMvc
        .perform(get("/api/catalog/editions/" + e3).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(e1));
  }

  @Test
  void discovererAndTitleAreClusterWideAfterMerge() throws Exception {
    String brandId = insertBrand("Discoverer Brand");
    String flavourId = insertFlavour(brandId, "Original");
    String e1 = insertEdition(flavourId, "250ml");
    String e3 = insertEdition(flavourId, "Limited Edition");

    // Alice discovers E1 with a photo; Bob later finds the alias E3 with an earlier effective
    // time.
    String alicePhoto = uploadPhoto(aliceCookie, e1);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + e1
            + "\",\"photoId\":\""
            + alicePhoto
            + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}");
    clock.advance(Duration.ofHours(1));
    String bobPhoto = uploadPhoto(bobCookie, e3);
    createFindWithBody(
        bobCookie,
        "{\"editionId\":\""
            + e3
            + "\",\"photoId\":\""
            + bobPhoto
            + "\",\"clientFoundAt\":\"2026-01-01T08:30:00Z\"}");

    // Merge E3 into E1 through the real merge endpoint (any member may merge) so the cluster title
    // photo and bonuses are recomputed; a raw SQL update would skip that recompute.
    mockMvc
        .perform(
            post("/api/catalog/editions/" + e3 + "/merge")
                .cookie(carolCookie)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"targetEditionId\":\"" + e1 + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.canonicalEditionId").value(e1));

    // The edition detail of the canonical shows the cluster-wide discoverer and title photo: Bob's
    // earlier effective find with a photo wins across the cluster.
    mockMvc
        .perform(get("/api/catalog/editions/" + e1).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(bobId))
        .andExpect(jsonPath("$.titlePhotoId").value(bobPhoto))
        .andExpect(jsonPath("$.ownerCount").value(2));

    // A new find on the canonical with an earlier effective time takes over the discoverer role
    // cluster-wide: Carol becomes discoverer, her photo the title photo, and only she keeps the
    // discovery bonus.
    clock.advance(Duration.ofHours(1));
    String carolPhoto = uploadPhoto(carolCookie, e1);
    createFindWithBody(
        carolCookie,
        "{\"editionId\":\""
            + e1
            + "\",\"photoId\":\""
            + carolPhoto
            + "\",\"clientFoundAt\":\"2026-01-01T07:00:00Z\"}");

    mockMvc
        .perform(get("/api/catalog/editions/" + e1).cookie(carolCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.discovererId").value(carolId))
        .andExpect(jsonPath("$.titlePhotoId").value(carolPhoto));

    // Bonuses: only Carol keeps the discovery bonus across the cluster.
    Integer aliceBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, aliceId);
    Integer bobBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, bobId);
    Integer carolBonus =
        jdbcTemplate.queryForObject(
            "SELECT discovery_bonus FROM finds WHERE user_id = ?", Integer.class, carolId);
    assertThat(aliceBonus).isZero();
    assertThat(bobBonus).isZero();
    assertThat(carolBonus).isEqualTo(10);

    // Exactly one title photo across the cluster: Carol's.
    Integer titleCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM photos WHERE is_title = 1", Integer.class);
    assertThat(titleCount).isEqualTo(1);
    Integer carolTitle =
        jdbcTemplate.queryForObject(
            "SELECT is_title FROM photos WHERE id = ?", Integer.class, carolPhoto);
    assertThat(carolTitle).isEqualTo(1);
  }

  @Test
  void collectionGroupsFindsByCanonicalEdition() throws Exception {
    String brandId = insertBrand("Collection Brand");
    String flavourId = insertFlavour(brandId, "Original");
    String e1 = insertEdition(flavourId, "250ml");
    String e3 = insertEdition(flavourId, "Limited Edition");

    // Alice finds the canonical E1 first, then the alias E3 later.
    String alicePhotoE1 = uploadPhoto(aliceCookie, e1);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + e1
            + "\",\"photoId\":\""
            + alicePhotoE1
            + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}");
    clock.advance(Duration.ofHours(1));
    String alicePhotoE3 = uploadPhoto(aliceCookie, e3);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + e3
            + "\",\"photoId\":\""
            + alicePhotoE3
            + "\",\"clientFoundAt\":\"2026-01-01T08:00:00Z\"}");

    // Merge E3 into E1.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);

    // One item per canonical edition: the earliest effective find (E3's, 08:00) is kept and the
    // item reports the canonical edition id. The item shows the user's earliest find in the
    // cluster; its photoId is that find's photo.
    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(e1))
        .andExpect(jsonPath("$[0].editionName").value("250ml"))
        // Canonical edition type (E11-S3): both editions were inserted without a type, so the
        // schema default SPECIAL is reported.
        .andExpect(jsonPath("$[0].editionType").value(EditionRepository.TYPE_SPECIAL))
        .andExpect(jsonPath("$[0].photoId").value(alicePhotoE3))
        .andExpect(jsonPath("$[0].effectiveFoundAt").value("2026-01-01T08:00:00.000Z"));

    // The other member's collection of Alice shows the same single cluster item.
    mockMvc
        .perform(get("/api/collections/" + aliceId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"))
        .andExpect(jsonPath("$.user.id").value(aliceId))
        .andExpect(jsonPath("$.user.displayName").value("Alice"))
        .andExpect(jsonPath("$.user.formerMember").value(false))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].editionId").value(e1))
        .andExpect(jsonPath("$.items[0].editionName").value("250ml"))
        .andExpect(jsonPath("$.items[0].photoId").value(alicePhotoE3))
        .andExpect(jsonPath("$.items[0].effectiveFoundAt").value("2026-01-01T08:00:00.000Z"));
  }

  @Test
  void collectionItemReportsStandardEditionType() throws Exception {
    String brandId = insertBrand("Standard Type Brand");
    String flavourId = insertFlavour(brandId, "Original");
    // Inserted without a type (schema default SPECIAL), then switched to STANDARD via SQL: the
    // collection item must report the canonical edition's current type. The name avoids the
    // reserved built-in "standard" so no other creation path could clash with it.
    String standardEditionId = insertEdition(flavourId, "Classic");
    jdbcTemplate.update(
        "UPDATE editions SET edition_type = 'STANDARD' WHERE id = ?", standardEditionId);

    String alicePhoto = uploadPhoto(aliceCookie, standardEditionId);
    createFind(aliceCookie, standardEditionId, alicePhoto, null);

    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(standardEditionId))
        .andExpect(jsonPath("$[0].editionType").value(EditionRepository.TYPE_STANDARD));
  }

  @Test
  void collectionTieBreaksEqualEffectiveByReceivedAt() throws Exception {
    // Two finds with EQUAL effective_found_at but different received_at: the earlier-received find
    // wins (tie-break by received_at, then id).
    String brandId = insertBrand("ReceivedTie Brand");
    String flavourId = insertFlavour(brandId, "Original");
    String e1 = insertEdition(flavourId, "250ml");
    String e3 = insertEdition(flavourId, "Limited Edition");

    // Alice finds E1 first (received at START), then E3 with the SAME clientFoundAt but later
    // received_at. Both effective_found_at are equal because the same clientFoundAt is within
    // clamp range for both creates.
    String alicePhotoE1 = uploadPhoto(aliceCookie, e1);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + e1
            + "\",\"photoId\":\""
            + alicePhotoE1
            + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}");

    clock.advance(Duration.ofHours(2)); // E3 find received 2h later.
    String alicePhotoE3 = uploadPhoto(aliceCookie, e3);
    createFindWithBody(
        aliceCookie,
        "{\"editionId\":\""
            + e3
            + "\",\"photoId\":\""
            + alicePhotoE3
            + "\",\"clientFoundAt\":\"2026-01-01T09:00:00Z\"}");

    // Both finds have the same effective_found_at (clamped to 09:00). The E1 find has earlier
    // received_at. Merge E3 into E1.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);

    // Collection keeps the earlier-received find (E1's), not the later-received one (E3's).
    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].editionId").value(e1))
        .andExpect(jsonPath("$[0].photoId").value(alicePhotoE1));

    // Edition detail myFind also picks the earlier-received find: query the earliest E1 find id
    // and assert the exact id, edition and photo instead of just a non-empty id.
    String expectedFindId =
        jdbcTemplate.queryForObject(
            "SELECT id FROM finds WHERE user_id = ? AND edition_id = ?", String.class, aliceId, e1);
    mockMvc
        .perform(get("/api/catalog/editions/" + e1).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.myFind.id").value(expectedFindId))
        .andExpect(jsonPath("$.myFind.editionId").value(e1))
        .andExpect(jsonPath("$.myFind.photoId").value(alicePhotoE1));
  }

  @Test
  void collectionHidesClusterWhenCanonicalDeleted() throws Exception {
    String brandId = insertBrand("Hidden Cluster Brand");
    String flavourId = insertFlavour(brandId, "Original");
    String e1 = insertEdition(flavourId, "250ml");
    String e3 = insertEdition(flavourId, "Limited Edition");

    // Alice has finds on both editions.
    String alicePhotoE1 = uploadPhoto(aliceCookie, e1);
    createFind(aliceCookie, e1, alicePhotoE1, null);
    String alicePhotoE3 = uploadPhoto(aliceCookie, e3);
    createFind(aliceCookie, e3, alicePhotoE3, null);

    // Merge E3 into E1, then delete the canonical: the whole cluster disappears from collections.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", e1, e3);
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?", Timestamps.format(clock.instant()), e1);

    mockMvc
        .perform(get("/api/collections/me").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));

    // The hidden cluster is also absent from another member's view of Alice.
    mockMvc
        .perform(get("/api/collections/" + aliceId).cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.user.id").value(aliceId))
        .andExpect(jsonPath("$.user.formerMember").value(false))
        .andExpect(jsonPath("$.items.length()").value(0));
  }

  // --- Helpers ---

  private Cookie sessionCookie(String userId) {
    String token = sessionService.createSession(userId);
    return new Cookie(SessionService.COOKIE_NAME, token);
  }

  private String uploadPhoto(Cookie cookie, String editionId) throws Exception {
    byte[] full = jpegBytes(800, 600);
    byte[] preview = jpegBytes(200, 150);

    String body =
        mockMvc
            .perform(
                multipart("/api/photos")
                    .cookie(cookie)
                    .param("editionId", editionId)
                    .file(new MockMultipartFile("file", "photo.jpg", null, full))
                    .file(new MockMultipartFile("preview", "preview.jpg", null, preview)))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    createdFiles.addAll(listPhotosDir());
    return jsonPathValue(body, "id");
  }

  private void createFind(Cookie cookie, String editionId, String photoId, String clientFoundAt)
      throws Exception {
    StringBuilder body =
        new StringBuilder("{\"editionId\":\"")
            .append(editionId)
            .append("\",\"photoId\":\"")
            .append(photoId)
            .append("\"");
    if (clientFoundAt != null) {
      body.append(",\"clientFoundAt\":\"").append(clientFoundAt).append("\"");
    }
    body.append("}");
    createFindWithBody(cookie, body.toString());
  }

  private void createFindWithBody(Cookie cookie, String json) throws Exception {
    mockMvc
        .perform(
            post("/api/finds").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(json))
        .andExpect(status().isOk());
  }

  private static String jsonPathValue(String json, String key) {
    String marker = "\"" + key + "\":\"";
    int start = json.indexOf(marker);
    if (start < 0) {
      throw new IllegalStateException("Field " + key + " not found in response: " + json);
    }
    start += marker.length();
    int end = json.indexOf('"', start);
    return json.substring(start, end);
  }

  private List<Path> listPhotosDir() throws IOException {
    try (var stream = Files.list(PHOTOS_DIR)) {
      return stream.toList();
    }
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

  private String insertBrand(String name) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, 'OURS', ?, ?, ?)",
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
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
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
        "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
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
      return Files.createTempFile("scanister-finds-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-finds-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
