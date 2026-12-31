package ch.sprudello.scanister.photos;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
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
import jakarta.servlet.http.Cookie;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for photo upload validation, storage and authenticated delivery. */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(PhotosIntegrationTest.PhotosTestConfiguration.class)
class PhotosIntegrationTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  /**
   * A real 400x400 solid-red JPEG produced by headless Chromium {@code canvas.toBlob('image/jpeg',
   * 0.9)}. Contains APP0 JFIF and APP2 ICC_PROFILE segments, matching what a browser actually
   * uploads.
   */
  private static final String CHROMIUM_ICC_JPEG_BASE64 =
      "/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABh"
          + "Y3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAAB"
          + "UAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAA"
          + "AAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9Y"
          + "WVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAM"
          + "ZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYI"
          + "DAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQU"
          + "FBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAGQAZADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/"
          + "xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAcI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQAC"
          + "EQMRAD8Aj4CWN5gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
          + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/2Q==";

  @DynamicPropertySource
  static void photoProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class PhotosTestConfiguration {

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
  private Cookie aliceCookie;
  private Cookie bobCookie;
  private String editionId;
  private final List<Path> createdFiles = new ArrayList<>();

  @BeforeEach
  void setUp() throws IOException {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    // Clear tables in FK-safe order.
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
    String aliceToken = sessionService.createSession(aliceId);
    String bobToken = sessionService.createSession(bobId);
    aliceCookie = new Cookie(SessionService.COOKIE_NAME, aliceToken);
    bobCookie = new Cookie(SessionService.COOKIE_NAME, bobToken);

    // Brand -> flavour -> edition via plain SQL inserts.
    String brandId = insertBrand("Red Bull");
    String flavourId = insertFlavour(brandId, "Original");
    editionId = insertEdition(flavourId, "Original 330ml");
  }

  @AfterEach
  void cleanCreatedFiles() throws IOException {
    // Delete files created during the test individually (no recursive delete).
    for (Path file : createdFiles) {
      Files.deleteIfExists(file);
    }
    createdFiles.clear();
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
    // Attempt to delete the photos dir (non-recursive; should be empty after tracked files
    // deleted).
    Files.deleteIfExists(PHOTOS_DIR);
  }

  // --- Authentication ---

  @Test
  void uploadAndGetRequireAuthentication() throws Exception {
    byte[] full = jpegBytes(800, 600);
    byte[] preview = jpegBytes(200, 150);

    mockMvc
        .perform(
            multipart("/api/photos")
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, full))
                .file(new MockMultipartFile("preview", "preview.jpg", null, preview)))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc.perform(get("/api/photos/some-id")).andExpect(status().isUnauthorized());

    mockMvc.perform(get("/api/photos/some-id/preview")).andExpect(status().isUnauthorized());
  }

  // --- Valid upload ---

  @Test
  void validUploadStoresFilesWithUuidNamesAndReturnsDto() throws Exception {
    byte[] full = jpegBytes(800, 600);
    byte[] preview = jpegBytes(200, 150);

    String body =
        mockMvc
            .perform(
                multipart("/api/photos")
                    .cookie(bobCookie)
                    .param("editionId", editionId)
                    .file(new MockMultipartFile("file", "my-vacation.jpg", null, full))
                    .file(new MockMultipartFile("preview", "preview.jpg", null, preview)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.editionId").value(editionId))
            .andExpect(jsonPath("$.userId").value(bobId))
            .andExpect(jsonPath("$.bytes").value(full.length))
            .andExpect(jsonPath("$.previewBytes").value(preview.length))
            .andExpect(jsonPath("$.width").value(800))
            .andExpect(jsonPath("$.height").value(600))
            .andExpect(jsonPath("$.isTitle").value(false))
            .andExpect(jsonPath("$.createdAt").value(Timestamps.format(START)))
            .andReturn()
            .getResponse()
            .getContentAsString();

    String id = jsonPathValue(body, "id");
    assertThat(id).isNotBlank();

    // Files exist under the photos dir with random UUID names, not the client filename.
    List<Path> files = listPhotosDir();
    assertThat(files).hasSize(2);
    for (Path file : files) {
      String name = file.getFileName().toString();
      assertThat(name).doesNotContain("my-vacation");
      assertThat(name).endsWith(".jpg");
      boolean uuidLike =
          name.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.jpg")
              || name.matches(
                  "preview_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.jpg");
      assertThat(uuidLike).as("file name %s is a UUID name", name).isTrue();
    }
    createdFiles.addAll(files);

    // DB row matches.
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM photos", Integer.class);
    assertThat(count).isEqualTo(1);
    String fileKey =
        jdbcTemplate.queryForObject("SELECT file_key FROM photos WHERE id = ?", String.class, id);
    String previewKey =
        jdbcTemplate.queryForObject(
            "SELECT preview_key FROM photos WHERE id = ?", String.class, id);
    assertThat(fileKey).isNotBlank();
    assertThat(previewKey).isNotBlank();
    Integer isTitle =
        jdbcTemplate.queryForObject("SELECT is_title FROM photos WHERE id = ?", Integer.class, id);
    assertThat(isTitle).isEqualTo(0);
  }

  // --- Authenticated delivery ---

  @Test
  void getFullAndPreviewReturnJpegWithPrivateCacheHeaders() throws Exception {
    byte[] full = jpegBytes(800, 600);
    byte[] preview = jpegBytes(200, 150);

    String body =
        mockMvc
            .perform(
                multipart("/api/photos")
                    .cookie(aliceCookie)
                    .param("editionId", editionId)
                    .file(new MockMultipartFile("file", "photo.jpg", null, full))
                    .file(new MockMultipartFile("preview", "preview.jpg", null, preview)))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String id = jsonPathValue(body, "id");
    createdFiles.addAll(listPhotosDir());

    mockMvc
        .perform(get("/api/photos/" + id).cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Content-Type", "image/jpeg"))
        .andExpect(header().string("Cache-Control", "private, max-age=300"))
        .andExpect(header().string("X-Content-Type-Options", "nosniff"))
        .andExpect(content().bytes(full));

    mockMvc
        .perform(get("/api/photos/" + id + "/preview").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Content-Type", "image/jpeg"))
        .andExpect(header().string("Cache-Control", "private, max-age=300"))
        .andExpect(header().string("X-Content-Type-Options", "nosniff"))
        .andExpect(content().bytes(preview));
  }

  // --- Type validation ---

  @Test
  void pngUploadRejectedAsInvalidType() throws Exception {
    ByteArrayOutputStream baos = new ByteArrayOutputStream();
    ImageIO.write(new BufferedImage(800, 600, BufferedImage.TYPE_INT_RGB), "png", baos);
    byte[] png = baos.toByteArray();

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.png", null, png))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_TYPE"));
  }

  // --- Metadata rejection ---

  @Test
  void jpegWithExifApp1SegmentRejected() throws Exception {
    byte[] withExif = insertSegment(jpegBytes(800, 600), 0xE1, exifPayload());
    expectMetadataRejected(withExif);
  }

  @Test
  void jpegWithXmpApp1SegmentRejected() throws Exception {
    byte[] payload = "http://ns.adobe.com/xap/1.0/\u0000".getBytes(StandardCharsets.UTF_8);
    byte[] withXmp = insertSegment(jpegBytes(800, 600), 0xE1, payload);
    expectMetadataRejected(withXmp);
  }

  @Test
  void jpegWithComSegmentRejected() throws Exception {
    byte[] withCom = insertSegment(jpegBytes(800, 600), 0xFE, "created by test".getBytes());
    expectMetadataRejected(withCom);
  }

  @Test
  void jpegWithIccProfileApp2SegmentAccepted() throws Exception {
    // Real Chromium canvas JPEG with APP0 JFIF and APP2 ICC_PROFILE must be accepted; verifies
    // the validator change for real browser uploads. The synthetic payload built by hand earlier
    // was a malformed ICC profile that ImageIO rejected with PHOTO_INVALID_IMAGE, so this uses an
    // actual 400x400 solid-red JPEG produced by headless Chromium canvas.toBlob('image/jpeg',
    // 0.9).
    byte[] withIcc = java.util.Base64.getDecoder().decode(CHROMIUM_ICC_JPEG_BASE64);

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, withIcc))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.width").value(400))
        .andExpect(jsonPath("$.height").value(400))
        .andExpect(jsonPath("$.bytes").value(withIcc.length));

    createdFiles.addAll(listPhotosDir());
  }

  @Test
  void jpegWithNonIccApp2SegmentRejected() throws Exception {
    // APP2 without the ICC_PROFILE signature is still metadata and must be rejected.
    byte[] withApp2 = insertSegment(jpegBytes(800, 600), 0xE2, "NOTICC_PROFILE_DATA".getBytes());
    expectMetadataRejected(withApp2);
  }

  private void expectMetadataRejected(byte[] bytes) throws Exception {
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, bytes))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_METADATA_REJECTED"));

    // Track any files that may have been written (should be none for rejected uploads).
    createdFiles.addAll(listPhotosDir());
  }

  // --- Corrupt / fake images ---

  @Test
  void corruptFakeJpegRejected() throws Exception {
    byte[] fake = new byte[64];
    fake[0] = (byte) 0xFF;
    fake[1] = (byte) 0xD8;
    fake[2] = (byte) 0xFF;
    // Rest is garbage: not a decodable JPEG.
    for (int i = 3; i < fake.length; i++) {
      fake[i] = (byte) (i % 251);
    }

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, fake))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_IMAGE"));
  }

  @Test
  void sofHeaderDimensionsCheckedBeforeDecode() throws Exception {
    // Patch the SOF width/height in a valid JPEG to 9000x9000. The header check must reject it
    // before ImageIO decodes, so no huge allocation happens.
    byte[] jpeg = jpegBytes(800, 600);
    int sofIndex = findSofMarker(jpeg);
    assertThat(sofIndex).isGreaterThan(0);
    // SOF layout after FF C0: lengthHi,lenLo at sofIndex+2,+3; precision at +4; height at +5,+6;
    // width at +7,+8. Patch height and width to 9000.
    int payload = sofIndex + 4; // After the 2-byte length.
    jpeg[payload + 1] = (byte) ((9000 >> 8) & 0xFF);
    jpeg[payload + 2] = (byte) (9000 & 0xFF);
    jpeg[payload + 3] = (byte) ((9000 >> 8) & 0xFF);
    jpeg[payload + 4] = (byte) (9000 & 0xFF);

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpeg))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_DIMENSION_INVALID"));
  }

  @Test
  void fillBytesBeforeMarkersAllowed() throws Exception {
    // Valid JPEGs may have extra 0xFF fill bytes before markers. Insert one before APP0 and verify
    // the upload still succeeds.
    byte[] jpeg = jpegBytes(800, 600);
    // After SOI (FFD8), if next is FF Ex (APP0), insert an extra FF -> FF FF Ex.
    assertThat(jpeg[2] & 0xFF).isEqualTo(0xFF);
    int markerPos = 3;
    while (markerPos < jpeg.length && (jpeg[markerPos] & 0xFF) == 0xFF) {
      markerPos++;
    }
    // Insert an extra FF before the marker.
    byte[] withFill = new byte[jpeg.length + 1];
    System.arraycopy(jpeg, 0, withFill, 0, markerPos);
    withFill[markerPos] = (byte) 0xFF;
    System.arraycopy(jpeg, markerPos, withFill, markerPos + 1, jpeg.length - markerPos);

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, withFill))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.width").value(800))
        .andExpect(jsonPath("$.height").value(600));

    createdFiles.addAll(listPhotosDir());
  }

  @Test
  void fillBytesBeforeExifSegmentRejected() throws Exception {
    // Insert FF FF E1 (fill byte + APP1 Exif) and verify it is rejected.
    byte[] jpeg = jpegBytes(800, 600);

    // Build the inserted segment: FF (fill) + FF E1 (APP1 marker) + length (2) + "Exif\0\0" +
    // padding.
    byte[] insert = new byte[37]; // 1 fill + 2 marker + 2 length + 6 Exif header + 26 padding.
    insert[0] = (byte) 0xFF; // Fill byte.
    insert[1] = (byte) 0xFF; // Start of marker.
    insert[2] = (byte) 0xE1; // APP1 marker.
    int segmentLength =
        34; // Length includes itself (2 bytes) + payload (32 bytes).    insert[3] = (byte)
    // ((segmentLength >> 8) & 0xFF);
    insert[4] = (byte) (segmentLength & 0xFF);
    insert[5] = 'E';
    insert[6] = 'x';
    insert[7] = 'i';
    insert[8] = 'f';
    insert[9] = 0;
    insert[10] = 0;
    // Remaining bytes are padding (zeros).

    // Assemble: SOI (2) + insert (37) + rest of jpeg.
    byte[] withExif = new byte[2 + insert.length + (jpeg.length - 2)];
    System.arraycopy(jpeg, 0, withExif, 0, 2); // SOI.
    System.arraycopy(insert, 0, withExif, 2, insert.length);
    System.arraycopy(jpeg, 2, withExif, 2 + insert.length, jpeg.length - 2);

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, withExif))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_METADATA_REJECTED"));
  }

  @Test
  void pngWithJpegFilenameAndContentTypeRejected() throws Exception {
    // PNG bytes with JPEG filename and Content-Type must still be rejected (never trust metadata).
    ByteArrayOutputStream baos = new ByteArrayOutputStream();
    ImageIO.write(new BufferedImage(800, 600, BufferedImage.TYPE_INT_RGB), "png", baos);
    byte[] png = baos.toByteArray();

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", "image/jpeg", png))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_TYPE"));
  }

  @Test
  void validHeaderNoEntropyDataRejected() throws Exception {
    // Take a valid JPEG, patch the SOF marker from 0xC0 (baseline) to 0xC9 (arithmetic coding).
    // Standard Java ImageIO has no arithmetic JPEG decoder, so decode returns null/throws.
    byte[] jpeg = jpegBytes(800, 600);
    int sofIndex = findSofMarker(jpeg);
    assertThat(sofIndex).isGreaterThan(0);

    // Patch the SOF marker byte from 0xC0 to 0xC9 (arithmetic coding, unsupported by ImageIO).
    jpeg[sofIndex + 1] = (byte) 0xC9;

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpeg))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_IMAGE"));
  }

  @Test
  void previewWithExifSegmentRejected() throws Exception {
    // Preview with APP1 Exif must be rejected.
    byte[] previewWithExif = insertSegment(jpegBytes(200, 150), 0xE1, exifPayload());

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, previewWithExif)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_METADATA_REJECTED"));
  }

  @Test
  void trailingBytesAfterEoiRejected() throws Exception {
    byte[] jpeg = jpegBytes(800, 600);
    // Append garbage after the EOI marker: strict ending check must reject it.
    byte[] withTrailing = new byte[jpeg.length + 8];
    System.arraycopy(jpeg, 0, withTrailing, 0, jpeg.length);
    for (int i = 0; i < 8; i++) {
      withTrailing[jpeg.length + i] = (byte) (0x41 + i);
    }

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, withTrailing))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_INVALID_IMAGE"));
  }

  // --- Size limits ---

  @Test
  void oversizedFullPhotoRejected() throws Exception {
    byte[] tooLarge = new byte[307201];
    tooLarge[0] = (byte) 0xFF;
    tooLarge[1] = (byte) 0xD8;
    tooLarge[2] = (byte) 0xFF;

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, tooLarge))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_TOO_LARGE"));
  }

  @Test
  void oversizedPreviewRejected() throws Exception {
    byte[] tooLarge = new byte[30721];
    tooLarge[0] = (byte) 0xFF;
    tooLarge[1] = (byte) 0xD8;
    tooLarge[2] = (byte) 0xFF;

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, tooLarge)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_TOO_LARGE"));
  }

  @Test
  void multipartLimitExceededRejectedBySpring() throws Exception {
    // 1.1 MiB exceeds Spring's per-file limit (max-file-size), so the multipart parser rejects it
    // before the controller runs; the handler maps it to PHOTO_TOO_LARGE.
    byte[] huge = new byte[1153434]; // 1.1 * 1024 * 1024
    huge[0] = (byte) 0xFF;
    huge[1] = (byte) 0xD8;
    huge[2] = (byte) 0xFF;

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, huge))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_TOO_LARGE"));
  }

  // --- Dimension validation ---

  @Test
  void fullPhotoBelowMinDimensionRejected() throws Exception {
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(32, 32)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_DIMENSION_INVALID"));
  }

  @Test
  void fullPhotoAboveMaxDimensionRejected() throws Exception {
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(3000, 100)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("PHOTO_DIMENSION_INVALID"));
  }

  @Test
  void smallPreviewAllowedWithValidFullPhoto() throws Exception {
    // Full 800x64 (min dimension) and preview 200x16 (preview min is 1).
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 64)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 16))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.width").value(800))
        .andExpect(jsonPath("$.height").value(64));

    createdFiles.addAll(listPhotosDir());
  }

  // --- Edition validation ---

  @Test
  void unknownEditionRejected() throws Exception {
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", "00000000-0000-0000-0000-000000000000")
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  @Test
  void softDeletedEditionRejected() throws Exception {
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        editionId);

    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("EDITION_NOT_FOUND"));
  }

  // --- Missing parts ---

  @Test
  void missingPartsRejected() throws Exception {
    // No file part.
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No preview part.
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // No editionId.
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Empty file part (zero bytes) is rejected before parsing.
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, new byte[0]))
                .file(new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

    // Empty preview part (zero bytes) is rejected before parsing.
    mockMvc
        .perform(
            multipart("/api/photos")
                .cookie(aliceCookie)
                .param("editionId", editionId)
                .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                .file(new MockMultipartFile("preview", "preview.jpg", null, new byte[0])))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  // --- Photo delivery errors ---

  @Test
  void getUnknownPhotoIdReturns404() throws Exception {
    mockMvc
        .perform(get("/api/photos/00000000-0000-0000-0000-000000000000").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_FOUND"));

    mockMvc
        .perform(
            get("/api/photos/00000000-0000-0000-0000-000000000000/preview").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_FOUND"));
  }

  @Test
  void deletedPhotoRowReturns404() throws Exception {
    String id = uploadValid();

    jdbcTemplate.update(
        "UPDATE photos SET deleted_at = ? WHERE id = ?", Timestamps.format(clock.instant()), id);

    mockMvc
        .perform(get("/api/photos/" + id).cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_FOUND"));

    mockMvc
        .perform(get("/api/photos/" + id + "/preview").cookie(aliceCookie))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_FOUND"));
  }

  @Test
  void pathTraversalFileKeyReturns404AndDoesNotLeak() throws Exception {
    String id = uploadValid();

    // Write a secret file outside the photos dir with a unique name and tamper the row to point at
    // it.
    String secretName = "secret-" + UUID.randomUUID() + ".txt";
    Path secret = PHOTOS_DIR.getParent().resolve(secretName);
    Files.writeString(secret, "top-secret-content");
    try {
      jdbcTemplate.update("UPDATE photos SET file_key = ? WHERE id = ?", "../" + secretName, id);

      mockMvc
          .perform(get("/api/photos/" + id).cookie(aliceCookie))
          .andExpect(status().isNotFound())
          .andExpect(jsonPath("$.error.code").value("PHOTO_NOT_FOUND"))
          .andExpect(
              content()
                  .string(
                      org.hamcrest.Matchers.not(
                          org.hamcrest.Matchers.containsString("top-secret-content"))));
    } finally {
      Files.deleteIfExists(secret);
    }
  }

  // --- Helpers ---

  private String uploadValid() throws Exception {
    String body =
        mockMvc
            .perform(
                multipart("/api/photos")
                    .cookie(aliceCookie)
                    .param("editionId", editionId)
                    .file(new MockMultipartFile("file", "photo.jpg", null, jpegBytes(800, 600)))
                    .file(
                        new MockMultipartFile("preview", "preview.jpg", null, jpegBytes(200, 150))))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String id = jsonPathValue(body, "id");
    // Track files for cleanup.
    createdFiles.addAll(listPhotosDir());
    return id;
  }

  /** Extracts a top-level string field from a JSON response body without extra dependencies. */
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

  /** Writes a JPEG of the given dimensions using ImageIO (no EXIF segments). */
  private static byte[] jpegBytes(int width, int height) throws IOException {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    // Random pixels so larger images exceed small size thresholds when needed.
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

  /** Inserts a JPEG segment (marker + length + payload) right after the SOI marker. */
  private static byte[] insertSegment(byte[] jpeg, int marker, byte[] payload) {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    // SOI (FFD8) then the injected segment, then the rest of the original file.
    out.write(jpeg, 0, 2);
    out.write(0xFF);
    out.write(marker);
    int length = payload.length + 2;
    out.write((length >> 8) & 0xFF);
    out.write(length & 0xFF);
    out.write(payload, 0, payload.length);
    out.write(jpeg, 2, jpeg.length - 2);
    return out.toByteArray();
  }

  /** Minimal EXIF-like APP1 payload (Exif header + padding). */
  private static byte[] exifPayload() {
    byte[] payload = new byte[32];
    payload[0] = 'E';
    payload[1] = 'x';
    payload[2] = 'i';
    payload[3] = 'f';
    payload[4] = 0;
    payload[5] = 0;
    return payload;
  }

  /** Finds the index of the first SOF marker (0xFF 0xC0..0xCF, excluding DHT/JPG/DAC) in a JPEG. */
  private static int findSofMarker(byte[] jpeg) {
    for (int i = 0; i + 1 < jpeg.length; i++) {
      if ((jpeg[i] & 0xFF) != 0xFF) {
        continue;
      }
      int marker = jpeg[i + 1] & 0xFF;
      boolean sof =
          (marker >= 0xC0 && marker <= 0xC3)
              || (marker >= 0xC5 && marker <= 0xC7)
              || (marker >= 0xC9 && marker <= 0xCB)
              || (marker >= 0xCD && marker <= 0xCF);
      if (sof) {
        return i;
      }
    }
    return -1;
  }

  /** Finds the index of the SOS marker (0xFF 0xDA) in a JPEG. */
  private static int findSosMarker(byte[] jpeg) {
    for (int i = 0; i + 1 < jpeg.length; i++) {
      if ((jpeg[i] & 0xFF) != 0xFF) {
        continue;
      }
      int marker = jpeg[i + 1] & 0xFF;
      if (marker == 0xDA) {
        return i;
      }
    }
    return -1;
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
      return Files.createTempFile("scanister-photos-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
