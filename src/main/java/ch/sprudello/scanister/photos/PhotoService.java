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
  private final PhotoValidator photoValidator;
  private final PhotoProperties props;
  private final Clock clock;

  public PhotoService(
      PhotoRepository photoRepository,
      EditionRepository editionRepository,
      PhotoValidator photoValidator,
      PhotoProperties props,
      Clock clock) {
    this.photoRepository = photoRepository;
    this.editionRepository = editionRepository;
    this.photoValidator = photoValidator;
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
          HttpStatus.BAD_REQUEST, "PHOTO_TOO_LARGE", "Photo exceeds the maximum size");
    }
    if (previewFile.getSize() > props.getPreviewMaxBytes()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_TOO_LARGE", "Photo exceeds the maximum size");
    }

    byte[] fullBytes;
    byte[] previewBytes;
    try {
      fullBytes = fullFile.getBytes();
      previewBytes = previewFile.getBytes();
    } catch (IOException e) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Photo could not be read");
    }

    // Size limits are checked on the raw bytes before any parsing.
    checkSize(fullBytes, false);
    checkSize(previewBytes, true);

    PhotoValidator.ValidatedImage full = photoValidator.validate(fullBytes, false);
    PhotoValidator.ValidatedImage preview = photoValidator.validate(previewBytes, true);

    Path dir = photosDir();
    String fileKey = UUID.randomUUID() + ".jpg";
    String previewKey = "preview_" + UUID.randomUUID() + ".jpg";

    try {
      Files.createDirectories(dir);
      writeFile(dir.resolve(fileKey), fullBytes);
    } catch (IOException e) {
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR, "PHOTO_STORAGE_FAILED", "Photo could not be stored");
    }
    boolean previewWritten = false;
    try {
      writeFile(dir.resolve(previewKey), previewBytes);
      previewWritten = true;
    } catch (IOException e) {
      // First file was written: remove it so no orphan remains.
      deleteQuietly(dir.resolve(fileKey));
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR, "PHOTO_STORAGE_FAILED", "Photo could not be stored");
    }

    String id = UUID.randomUUID().toString();
    PhotoRepository.PhotoRecord record =
        new PhotoRepository.PhotoRecord(
            id,
            editionId,
            userId,
            fileKey,
            previewKey,
            fullBytes.length,
            previewBytes.length,
            full.width(),
            full.height(),
            false,
            clock.instant(),
            null);

    try {
      photoRepository.insert(record);
    } catch (RuntimeException e) {
      // DB insert failed: remove the files we just wrote so no orphans remain.
      deleteQuietly(dir.resolve(fileKey));
      if (previewWritten) {
        deleteQuietly(dir.resolve(previewKey));
      }
      throw e;
    }

    return record;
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
          HttpStatus.BAD_REQUEST, "PHOTO_TOO_LARGE", "Photo exceeds the maximum size");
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
