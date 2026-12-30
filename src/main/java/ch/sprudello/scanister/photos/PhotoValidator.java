package ch.sprudello.scanister.photos;

import ch.sprudello.scanister.auth.ApiException;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import javax.imageio.ImageIO;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Validates uploaded photo bytes (ADR-008). Never trusts client filenames or Content-Type headers:
 * only the raw bytes are inspected. Checks, in order: JPEG magic bytes, strict EOI ending, metadata
 * signature scan, then a JPEG segment walk that rejects APP1..APP15/COM metadata segments (except
 * an allowed APP0 JFIF and an APP2 ICC_PROFILE color profile) and enforces SOF header dimensions
 * (before any decode, to avoid decompression bombs), and finally an ImageIO decode for integrity.
 * Raw size limits are enforced by PhotoService before this validator runs.
 */
@Component
public class PhotoValidator {

  /** 12-byte ICC profile signature that must start an allowed APP2 segment payload. */
  private static final byte[] ICC_PROFILE_SIGNATURE = {
    'I', 'C', 'C', '_', 'P', 'R', 'O', 'F', 'I', 'L', 'E', 0x00
  };

  private final PhotoProperties props;

  public PhotoValidator(PhotoProperties props) {
    this.props = props;
  }

  /** Result of a successful validation: decoded image plus its dimensions. */
  public record ValidatedImage(int width, int height) {}

  /**
   * Validates one uploaded image. {@code minDimension} applies to the full photo
   * (64..maxDimension); previews only require 1..maxDimension. Throws ApiException with the
   * contract error codes.
   */
  public ValidatedImage validate(byte[] bytes, boolean isPreview) {
    // JPEG magic bytes FFD8FF; everything else is rejected regardless of filename/Content-Type.
    if (bytes.length < 3
        || (bytes[0] & 0xFF) != 0xFF
        || (bytes[1] & 0xFF) != 0xD8
        || (bytes[2] & 0xFF) != 0xFF) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_INVALID_TYPE", "Only JPEG photos are accepted");
    }

    // Strict ending: the file must end with the EOI marker FF D9. Trailing bytes after EOI are
    // rejected (they could smuggle metadata); canvas-generated JPEGs always end with EOI.
    if ((bytes[bytes.length - 2] & 0xFF) != 0xFF || (bytes[bytes.length - 1] & 0xFF) != 0xD9) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Malformed JPEG structure");
    }

    rejectMetadataSignatures(bytes);

    // Header walk: rejects metadata segments and checks SOF dimensions before decoding.
    ValidatedImage headerDims = walkSegmentsAndCheckDimensions(bytes, isPreview);

    BufferedImage image;
    try {
      image = ImageIO.read(new ByteArrayInputStream(bytes));
    } catch (IOException | RuntimeException e) {
      image = null;
    }
    if (image == null) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Photo could not be decoded");
    }

    // Decoded dimensions must match the SOF header.
    int width = image.getWidth();
    int height = image.getHeight();
    if (width != headerDims.width() || height != headerDims.height()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Photo could not be decoded");
    }

    return headerDims;
  }

  /**
   * Scans the entire byte array for known metadata signatures (Exif and XMP). Defense in depth on
   * top of the segment walk.
   */
  private void rejectMetadataSignatures(byte[] bytes) {
    if (containsAscii(bytes, "Exif\u0000\u0000") || containsAscii(bytes, "http://ns.adobe.com")) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_METADATA_REJECTED",
          "Photos with EXIF/XMP/GPS metadata are rejected");
    }
  }

  private static boolean containsAscii(byte[] bytes, String needle) {
    byte[] pattern = needle.getBytes(StandardCharsets.UTF_8);
    outer:
    for (int i = 0; i + pattern.length <= bytes.length; i++) {
      for (int j = 0; j < pattern.length; j++) {
        if (bytes[i + j] != pattern[j]) {
          continue outer;
        }
      }
      return true;
    }
    return false;
  }

  /**
   * Walks JPEG markers before SOS/EOI. Rejects any APP1..APP15 (0xE1..0xEF) or COM (0xFE) segment:
   * those carry EXIF/XMP/GPS metadata. Allowed exceptions: APP0 (JFIF, 0xE0) and an APP2 (0xE2)
   * whose payload begins with the 12-byte ICC_PROFILE signature ({@code ICC_PROFILE\0}), which is
   * the standard color profile segment Chromium canvas JPEGs emit. Extracts SOF dimensions and
   * validates them against the bounds immediately, before any decode happens (decompression-bomb
   * protection). Malformed segment structure is treated as an invalid image. Reaching SOS without a
   * preceding SOF is also an invalid image. Handles JPEG 0xFF fill bytes robustly.
   */
  private ValidatedImage walkSegmentsAndCheckDimensions(byte[] bytes, boolean isPreview) {
    int i = 2; // Skip SOI marker (FFD8); third byte already checked to be FF.
    Integer headerWidth = null;
    Integer headerHeight = null;
    while (i + 1 < bytes.length) {
      if ((bytes[i] & 0xFF) != 0xFF) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Malformed JPEG structure");
      }
      int markerPos = i + 1;
      // Skip any fill bytes (0xFF) before the actual marker byte.
      while (markerPos < bytes.length && (bytes[markerPos] & 0xFF) == 0xFF) {
        markerPos++;
      }
      if (markerPos >= bytes.length) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Malformed JPEG structure");
      }
      int marker = bytes[markerPos] & 0xFF;
      int afterMarker = markerPos + 1;

      // Standalone markers without a length payload: 0x00, 0x01, RST0..RST7 (D0..D7), SOI (D8).
      if (marker == 0x00 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xD8)) {
        i = afterMarker;
        continue;
      }

      // EOI or SOS: no more segment headers before image data / end.
      if (marker == 0xD9 || marker == 0xDA) {
        break;
      }

      // Any other marker must carry a length payload.
      if (afterMarker + 1 >= bytes.length) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Malformed JPEG structure");
      }
      int segmentLength = ((bytes[afterMarker] & 0xFF) << 8) | (bytes[afterMarker + 1] & 0xFF);
      if (segmentLength < 2 || afterMarker + segmentLength > bytes.length) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Malformed JPEG structure");
      }

      if (marker == 0xFE || (marker >= 0xE1 && marker <= 0xEF)) {
        // APP2 with the standard ICC_PROFILE signature is allowed: Chromium canvas JPEGs embed a
        // color profile there. Any other APP segment or COM still carries metadata and is rejected.
        if (marker == 0xE2 && isIccProfileSegment(bytes, afterMarker, segmentLength)) {
          i = afterMarker + segmentLength;
          continue;
        }
        throw new ApiException(
            HttpStatus.BAD_REQUEST,
            "PHOTO_METADATA_REJECTED",
            "Photos with EXIF/XMP/GPS metadata are rejected");
      }

      // SOF markers: after the 2-byte length comes precision (1 byte), height (2 bytes
      // big-endian), width (2 bytes big-endian), components (1 byte). Validate bounds before any
      // decode.
      if (isSofMarker(marker)) {
        if (segmentLength < 8) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Malformed JPEG structure");
        }
        int payload = afterMarker + 2;
        int height = ((bytes[payload + 1] & 0xFF) << 8) | (bytes[payload + 2] & 0xFF);
        int width = ((bytes[payload + 3] & 0xFF) << 8) | (bytes[payload + 4] & 0xFF);
        checkHeaderDimensions(width, height, isPreview);
        headerWidth = width;
        headerHeight = height;
      }

      i = afterMarker + segmentLength;
    }

    if (headerWidth == null || headerHeight == null) {
      // Reached SOS/EOI without any SOF segment: not a decodable image.
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", "Malformed JPEG structure");
    }
    return new ValidatedImage(headerWidth, headerHeight);
  }

  /** True for baseline/extended/progressive/differential SOF markers (no DHT/JPG/DAC). */
  private static boolean isSofMarker(int marker) {
    return (marker >= 0xC0 && marker <= 0xC3)
        || (marker >= 0xC5 && marker <= 0xC7)
        || (marker >= 0xC9 && marker <= 0xCB)
        || (marker >= 0xCD && marker <= 0xCF);
  }

  /** True when an APP2 segment payload begins with the 12-byte ICC_PROFILE signature. */
  private static boolean isIccProfileSegment(byte[] bytes, int afterMarker, int segmentLength) {
    // Payload starts after the 2 length bytes; must be at least as long as the signature.
    if (segmentLength - 2 < ICC_PROFILE_SIGNATURE.length) {
      return false;
    }
    int payload = afterMarker + 2;
    for (int j = 0; j < ICC_PROFILE_SIGNATURE.length; j++) {
      if (bytes[payload + j] != ICC_PROFILE_SIGNATURE[j]) {
        return false;
      }
    }
    return true;
  }

  private void checkHeaderDimensions(int width, int height, boolean isPreview) {
    int minDimension = isPreview ? 1 : props.getMinDimension();
    if (width < minDimension
        || height < minDimension
        || width > props.getMaxDimension()
        || height > props.getMaxDimension()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "PHOTO_DIMENSION_INVALID",
          "Photo dimensions must be between "
              + minDimension
              + " and "
              + props.getMaxDimension()
              + " pixels");
    }
  }
}
