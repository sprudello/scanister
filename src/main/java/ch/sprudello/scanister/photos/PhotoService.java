package ch.sprudello.scanister.photos;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.catalog.EditionRepository;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

/** Photo upload, storage and authenticated delivery (ADR-008). */
@Service
public class PhotoService {

  private final PhotoRepository photoRepository;
  private final EditionRepository editionRepository;
  private final PhotoSanitizer photoSanitizer;
  private final PhotoProperties props;
  private final Clock clock;

  public PhotoService(
      PhotoRepository photoRepository,
      EditionRepository editionRepository,
      PhotoSanitizer photoSanitizer,
      PhotoProperties props,
      Clock clock) {
    this.photoRepository = photoRepository;
    this.editionRepository = editionRepository;
    this.photoSanitizer = photoSanitizer;
    this.props = props;
    this.clock = clock;
  }

  /**
   * Uploads a photo: validates fields and edition, enforces size limits, validates the image bytes,
   * writes both files to disk, then inserts the DB row. Not transactional on purpose: the single
   * insert is atomic, and holding the single Hikari connection during decode/disk I/O would block
   * all other requests. If a file write fails after another succeeded, the written file(s) are
   * deleted; if the DB insert fails, both files are deleted so no orphans remain.
   */
  public PhotoRepository.PhotoRecord upload(
      String editionId, MultipartFile fullFile, MultipartFile previewFile, String userId) {
    if (editionId == null || editionId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionId is required");
    }
    if (fullFile == null || fullFile.isEmpty()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "file is required");
    }
    if (previewFile == null || previewFile.isEmpty()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "preview is required");
    }

    EditionRepository.EditionRecord edition =
        editionRepository.findById(editionId).orElseThrow(() -> notFoundEdition());
    if (edition.deletedAt() != null || edition.mergedIntoId() != null) {
      throw notFoundEdition();
    }

    // Check sizes before buffering to avoid reading oversized parts into memory.
    if (fullFile.getSize() > props.getMaxBytes()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_TOO_LARGE",
          "The photo is too large. Please choose a smaller photo.");
    }
    if (previewFile.getSize() > props.getPreviewMaxBytes()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_TOO_LARGE",
          "The photo is too large. Please choose a smaller photo.");
    }

    byte[] fullBytes;
    byte[] previewBytes;
    try {
      fullBytes = fullFile.getBytes();
      previewBytes = previewFile.getBytes();
    } catch (IOException e) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_INVALID_IMAGE",
          "This photo could not be read. Please choose another photo or take a new one.");
    }

    return uploadBytes(editionId, fullBytes, previewBytes, userId);
  }

  /**
   * Stores already-decoded photo bytes: validates edition and sizes, validates the images, writes
   * both files to disk, then inserts the DB row. Not transactional on purpose (see {@link
   * #upload}); callers that run inside a transaction must clean up written files themselves if the
   * mutation fails afterwards ({@link #discardUploadedFiles(String)}).
   */
  public PhotoRepository.PhotoRecord uploadBytes(
      String editionId, byte[] fullBytes, byte[] previewBytes, String userId) {
    PhotoRepository.PhotoRecord record =
        prepareUploadBytes(editionId, fullBytes, previewBytes, userId);
    try {
      savePreparedPhoto(record);
    } catch (RuntimeException e) {
      discardUploadedFiles(record);
      throw e;
    }
    return record;
  }

  /**
   * Validates and writes photo files to disk without inserting the DB row. Returns a {@link
   * PhotoRepository.PhotoRecord} with UUID id/clock that can be passed to {@link
   * #savePreparedPhoto}. Callers must clean up files via {@link #discardUploadedFiles} if the
   * mutation fails afterwards.
   */
  public PhotoRepository.PhotoRecord prepareUploadBytes(
      String editionId, byte[] fullBytes, byte[] previewBytes, String userId) {
    if (editionId == null || editionId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionId is required");
    }

    EditionRepository.EditionRecord edition =
        editionRepository.findById(editionId).orElseThrow(() -> notFoundEdition());
    if (edition.deletedAt() != null || edition.mergedIntoId() != null) {
      throw notFoundEdition();
    }

    return prepareUploadBytesInternal(editionId, fullBytes, previewBytes, userId);
  }

  /**
   * Validates and writes photo files to disk without inserting the DB row. Returns a {@link
   * PhotoRepository.PhotoRecord} with UUID id/clock that can be passed to {@link
   * #savePreparedPhoto}. Callers must clean up files via {@link #discardUploadedFiles} if the
   * mutation fails afterwards. The editionId is not validated against the database; use this when
   * the edition will be created in the same transaction and you need to set the editionId on the
   * record before saving it.
   */
  public PhotoRepository.PhotoRecord prepareUploadBytesForNewEdition(
      byte[] fullBytes, byte[] previewBytes, String userId) {
    return prepareUploadBytesInternal("", fullBytes, previewBytes, userId);
  }

  /**
   * Shared implementation for preparing photo uploads: validates input sizes, sanitises both images
   * (decode, EXIF orientation, sRGB conversion, metadata-free JPEG re-encode; E12-S4) and writes
   * only the sanitised bytes to disk, then returns a prepared record. The editionId is used as-is
   * without validation.
   */
  private PhotoRepository.PhotoRecord prepareUploadBytesInternal(
      String editionId, byte[] fullBytes, byte[] previewBytes, String userId) {
    // Size limits are checked on the raw bytes before any parsing.
    checkSize(fullBytes, false);
    checkSize(previewBytes, true);

    PhotoSanitizer.SanitizedImage full = photoSanitizer.sanitize(fullBytes, false);
    PhotoSanitizer.SanitizedImage preview = photoSanitizer.sanitize(previewBytes, true);
    byte[] storedFull = full.jpeg();
    byte[] storedPreview = preview.jpeg();

    Path dir = photosDir();
    String fileKey = UUID.randomUUID() + ".jpg";
    String previewKey = "preview_" + UUID.randomUUID() + ".jpg";

    try {
      Files.createDirectories(dir);
      writeFile(dir.resolve(fileKey), storedFull);
    } catch (IOException e) {
      // A partial file may have been written: remove it so no orphan remains.
      deleteQuietly(dir.resolve(fileKey));
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR, "PHOTO_STORAGE_FAILED", "Photo could not be stored");
    }
    try {
      writeFile(dir.resolve(previewKey), storedPreview);
    } catch (IOException e) {
      // First file was written: remove both so no orphan remains.
      deleteQuietly(dir.resolve(fileKey));
      deleteQuietly(dir.resolve(previewKey));
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR, "PHOTO_STORAGE_FAILED", "Photo could not be stored");
    }

    String id = UUID.randomUUID().toString();
    return new PhotoRepository.PhotoRecord(
        id,
        editionId,
        userId,
        fileKey,
        previewKey,
        storedFull.length,
        storedPreview.length,
        full.width(),
        full.height(),
        false,
        clock.instant(),
        null);
  }

  /** Inserts the DB row for a prepared photo. Caller handles cleanup if this fails. */
  public void savePreparedPhoto(PhotoRepository.PhotoRecord record) {
    photoRepository.insert(record);
  }

  /**
   * Best-effort deletion of files belonging to a photo record (used when a mutation that uploaded
   * the photo fails and its transaction rolls back). Never touches the DB row: rollback removes it.
   * Null keys or missing files are ignored.
   */
  public void discardUploadedFiles(PhotoRepository.PhotoRecord record) {
    if (record == null) {
      return;
    }
    deleteQuietly(resolveSafeOrNull(record.fileKey()));
    deleteQuietly(resolveSafeOrNull(record.previewKey()));
  }

  /**
   * Best-effort deletion of the files belonging to a photo row (used when a mutation that uploaded
   * the photo fails and its transaction rolls back). Never touches the DB row: rollback removes it.
   * Unknown ids or missing files are ignored.
   */
  public void discardUploadedFiles(String photoId) {
    if (photoId == null || photoId.isBlank()) {
      return;
    }
    photoRepository
        .findById(photoId)
        .ifPresent(record -> {
          deleteQuietly(resolveSafeOrNull(record.fileKey()));
          deleteQuietly(resolveSafeOrNull(record.previewKey()));
        });
  }

  /** Like {@link #resolveSafe(String)} but returns null instead of throwing for unsafe keys. */
  private Path resolveSafeOrNull(String key) {
    if (key == null) {
      return null;
    }
    try {
      return resolveSafe(key);
    } catch (ApiException e) {
      return null;
    }
  }

  /** Loads and returns the stored bytes for a photo variant ("full" or "preview"). */
  public byte[] loadBytes(String id, boolean preview) {
    PhotoRepository.PhotoRecord record =
        photoRepository.findById(id).orElseThrow(() -> notFoundPhoto());
    if (record.deletedAt() != null) {
      throw notFoundPhoto();
    }

    String key = preview ? record.previewKey() : record.fileKey();
    Path path = resolveSafe(key);
    try {
      return Files.readAllBytes(path);
    } catch (IOException e) {
      throw notFoundPhoto();
    }
  }

  private ApiException notFoundEdition() {
    return new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found");
  }

  /** Enforces the raw byte-size limits before any parsing happens. */
  private void checkSize(byte[] bytes, boolean isPreview) {
    long maxBytes = isPreview ? props.getPreviewMaxBytes() : props.getMaxBytes();
    if (bytes.length == 0) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Photo file is empty");
    }
    if (bytes.length > maxBytes) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_TOO_LARGE",
          "The photo is too large. Please choose a smaller photo.");
    }
  }

  private ApiException notFoundPhoto() {
    return new ApiException(HttpStatus.NOT_FOUND, "PHOTO_NOT_FOUND", "Photo not found");
  }

  private Path photosDir() {
    return Path.of(props.getDir()).toAbsolutePath().normalize();
  }

  /**
   * Resolves a stored file key against the photos directory. Rejects keys with path separators or
   * dot segments and verifies the normalized path stays inside the photos directory.
   */
  private Path resolveSafe(String key) {
    if (key == null
        || key.isEmpty()
        || key.contains("/")
        || key.contains("\\")
        || key.contains("..")) {
      throw notFoundPhoto();
    }
    Path dir = photosDir();
    Path resolved = dir.resolve(key).normalize();
    if (!resolved.startsWith(dir)) {
      throw notFoundPhoto();
    }
    return resolved;
  }

  private void deleteQuietly(Path path) {
    if (path == null) {
      return;
    }
    try {
      Files.deleteIfExists(path);
    } catch (IOException e) {
      // Best effort cleanup only; the upload already failed.
    }
  }

  /** Writes one photo file to disk. Extracted for clarity; failure is handled by the caller. */
  private void writeFile(Path path, byte[] bytes) throws IOException {
    Files.write(path, bytes);
  }
}
