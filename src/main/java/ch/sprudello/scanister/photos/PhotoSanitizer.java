package ch.sprudello.scanister.photos;

import ch.sprudello.scanister.auth.ApiException;
import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi;
import java.awt.Graphics2D;
import java.awt.color.ColorSpace;
import java.awt.color.ICC_ColorSpace;
import java.awt.color.ICC_Profile;
import java.awt.image.BufferedImage;
import java.awt.image.ColorConvertOp;
import java.awt.image.DataBufferInt;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.zip.Inflater;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.spi.IIORegistry;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Sanitises uploaded photos (E12-S4, ADR-019): decodes the image, applies the EXIF orientation to
 * the pixels, converts an embedded colour profile (for example iPhone Display P3) to sRGB, and
 * re-encodes a metadata-free JPEG. Only the new bytes are stored; the original upload is never
 * written to disk. Metadata (EXIF including GPS, XMP, IPTC, comments, embedded thumbnails, ICC
 * profiles) is never a reason to reject a photo, even if it is broken or unusual; broken or
 * unreadable metadata is ignored and the image is used as it is. Content type is sniffed from the
 * raw bytes (JPEG, PNG, WebP); dimensions are checked before any decode to guard against
 * decompression bombs. Other unsupported formats (including HEIC/HEIF/AVIF) and broken files are
 * rejected with clear, user-facing messages.
 */
@Component
public class PhotoSanitizer {

  /** Cap for embedded ICC profiles (JPEG APP2 chunks, PNG iCCP, WebP ICCP) to bound memory. */
  private static final int MAX_ICC_BYTES = 4 * 1024 * 1024;

  private static final double INITIAL_JPEG_QUALITY = 0.85;
  private static final double MIN_JPEG_QUALITY = 0.40;
  private static final double JPEG_QUALITY_STEP = 0.10;

  private static final String MSG_INVALID_TYPE =
      "This photo format is not supported. Please choose a JPG, PNG or WebP photo.";
  private static final String MSG_TOO_LARGE =
      "The photo is too large. Please choose a smaller photo.";
  private static final String MSG_INVALID_IMAGE =
      "This photo could not be read. Please choose another photo or take a new one.";
  private static final String MSG_DIMENSIONS =
      "The photo dimensions are not supported. Please choose another photo.";

  static {
    // Explicit registration also works inside the Spring Boot executable jar where ServiceLoader
    // discovery of nested-jar providers can be unreliable.
    try {
      IIORegistry.getDefaultInstance().registerServiceProvider(new WebPImageReaderSpi());
    } catch (RuntimeException | LinkageError e) {
      // ServiceLoader discovery still applies when explicit registration is unavailable.
    }
  }

  private final PhotoProperties props;

  public PhotoSanitizer(PhotoProperties props) {
    this.props = props;
  }

  /** Result of a successful sanitising pass: metadata-free JPEG bytes plus oriented dimensions. */
  public record SanitizedImage(byte[] jpeg, int width, int height) {}

  private enum Kind {
    JPEG,
    PNG,
    WEBP
  }

  private record ParsedImage(int width, int height, int orientation, byte[] iccProfile) {}

  /**
   * Sanitises one uploaded image. {@code isPreview} only relaxes the minimum dimension to 1 px and
   * the output size cap to the preview limit. Throws ApiException with the contract error codes.
   */
  public SanitizedImage sanitize(byte[] input, boolean isPreview) {
    if (input == null || input.length == 0) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Photo file is empty");
    }
    Kind kind = sniff(input);
    ParsedImage parsed;
    try {
      parsed =
          switch (kind) {
            case JPEG -> parseJpeg(input);
            case PNG -> parsePng(input);
            case WEBP -> parseWebp(input);
          };
    } catch (ApiException e) {
      throw e;
    } catch (RuntimeException e) {
      throw invalidImage();
    }
    checkDimensions(parsed.width(), parsed.height(), isPreview);
    BufferedImage decoded = decode(input, parsed);
    BufferedImage srgb = convertToSrgb(decoded, parsed.iccProfile(), kind);
    BufferedImage oriented = applyOrientation(srgb, parsed.orientation());
    long maxBytes = isPreview ? props.getPreviewMaxBytes() : props.getMaxBytes();
    byte[] jpeg = encodeJpeg(oriented, maxBytes);
    return new SanitizedImage(jpeg, oriented.getWidth(), oriented.getHeight());
  }

  /**
   * Sniffs the image kind from the raw bytes only (JPEG magic FFD8FF, PNG signature, WebP
   * RIFF/WEBP); file names and Content-Type headers are never trusted.
   */
  private Kind sniff(byte[] bytes) {
    if (bytes.length >= 3 && u8(bytes[0]) == 0xFF && u8(bytes[1]) == 0xD8 && u8(bytes[2]) == 0xFF) {
      return Kind.JPEG;
    }
    if (bytes.length >= 8
        && u8(bytes[0]) == 0x89
        && u8(bytes[1]) == 0x50
        && u8(bytes[2]) == 0x4E
        && u8(bytes[3]) == 0x47
        && u8(bytes[4]) == 0x0D
        && u8(bytes[5]) == 0x0A
        && u8(bytes[6]) == 0x1A
        && u8(bytes[7]) == 0x0A) {
      return Kind.PNG;
    }
    if (bytes.length >= 12 && matchesAscii(bytes, 0, "RIFF") && matchesAscii(bytes, 8, "WEBP")) {
      return Kind.WEBP;
    }
    throw new ApiException(HttpStatus.BAD_REQUEST, "PHOTO_INVALID_TYPE", MSG_INVALID_TYPE);
  }

  private ParsedImage parseJpeg(byte[] bytes) {
    int i = 2; // Skip SOI (FFD8); the third byte was checked to be FF by sniff().
    Integer width = null;
    Integer height = null;
    int orientation = 1;
    boolean orientationSeen = false;
    List<byte[]> iccChunks = new ArrayList<>();
    while (i + 1 < bytes.length) {
      if (u8(bytes[i]) != 0xFF) {
        throw invalidImage();
      }
      int markerPos = i + 1;
      while (markerPos < bytes.length && u8(bytes[markerPos]) == 0xFF) {
        markerPos++;
      }
      if (markerPos >= bytes.length) {
        throw invalidImage();
      }
      int marker = u8(bytes[markerPos]);
      int afterMarker = markerPos + 1;
      // Standalone markers without a length payload: 0x00, 0x01, RST0..RST7 (D0..D7), SOI (D8).
      if (marker == 0x00 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xD8)) {
        i = afterMarker;
        continue;
      }
      // EOI or SOS: image data or end reached; all header segments were seen.
      if (marker == 0xD9 || marker == 0xDA) {
        break;
      }
      if (afterMarker + 1 >= bytes.length) {
        throw invalidImage();
      }
      int segmentLength = (u8(bytes[afterMarker]) << 8) | u8(bytes[afterMarker + 1]);
      if (segmentLength < 2 || afterMarker + segmentLength > bytes.length) {
        throw invalidImage();
      }
      int payloadStart = afterMarker + 2;
      int payloadLength = segmentLength - 2;
      if (marker == 0xE1 && !orientationSeen) {
        if (payloadLength >= 6 && matchesAscii(bytes, payloadStart, "Exif\u0000\u0000")) {
          orientation = parseTiffOrientation(bytes, payloadStart + 6, payloadLength - 6);
          orientationSeen = true;
        }
      } else if (marker == 0xE2) {
        if (payloadLength >= 14 && matchesAscii(bytes, payloadStart, "ICC_PROFILE\u0000")) {
          byte[] chunk = new byte[payloadLength];
          System.arraycopy(bytes, payloadStart, chunk, 0, payloadLength);
          iccChunks.add(chunk);
        }
      } else if (isSofMarker(marker)) {
        if (segmentLength < 8) {
          throw invalidImage();
        }
        int h = (u8(bytes[payloadStart + 1]) << 8) | u8(bytes[payloadStart + 2]);
        int w = (u8(bytes[payloadStart + 3]) << 8) | u8(bytes[payloadStart + 4]);
        if (width == null) {
          width = w;
          height = h;
        }
      }
      i = afterMarker + segmentLength;
    }
    if (width == null || height == null) {
      throw invalidImage();
    }
    return new ParsedImage(width, height, orientation, combineIccChunks(iccChunks));
  }

  private ParsedImage parsePng(byte[] bytes) {
    if (bytes.length < 24) {
      throw invalidImage();
    }
    int offset = 8;
    Integer width = null;
    Integer height = null;
    int orientation = 1;
    byte[] icc = null;
    while (offset + 12 <= bytes.length) {
      long chunkLength = readU32(bytes, offset, false);
      if (chunkLength < 0
          || chunkLength > bytes.length
          || offset + 12L + chunkLength > bytes.length) {
        throw invalidImage();
      }
      int len = (int) chunkLength;
      int typeOffset = offset + 4;
      int dataOffset = offset + 8;
      String type = new String(bytes, typeOffset, 4, StandardCharsets.US_ASCII);
      if ("IHDR".equals(type)) {
        if (len < 8) {
          throw invalidImage();
        }
        width = (int) readU32(bytes, dataOffset, false);
        height = (int) readU32(bytes, dataOffset + 4, false);
      } else if ("eXIf".equals(type)) {
        int start = dataOffset;
        int length = len;
        if (length >= 6 && matchesAscii(bytes, start, "Exif\u0000\u0000")) {
          start += 6;
          length -= 6;
        }
        int parsedOrientation = parseTiffOrientation(bytes, start, length);
        if (orientation == 1) {
          orientation = parsedOrientation;
        }
      } else if ("iCCP".equals(type)) {
        icc = parsePngIccp(bytes, dataOffset, len);
      } else if ("IEND".equals(type)) {
        offset += 12 + len;
        break;
      }
      offset += 12 + len;
    }
    if (width == null || height == null || width <= 0 || height <= 0) {
      throw invalidImage();
    }
    return new ParsedImage(width, height, orientation, icc);
  }

  private byte[] parsePngIccp(byte[] bytes, int offset, int length) {
    try {
      int i = offset;
      int end = offset + length;
      while (i < end && bytes[i] != 0) {
        i++;
      }
      if (i >= end || i - offset < 1 || i - offset > 79) {
        return null;
      }
      i++; // skip the null separator after the profile name
      if (i >= end || bytes[i] != 0) {
        return null; // only compression method 0 (deflate) is defined
      }
      i++;
      if (i >= end) {
        return null;
      }
      byte[] compressed = new byte[end - i];
      System.arraycopy(bytes, i, compressed, 0, compressed.length);
      return inflateBounded(compressed, MAX_ICC_BYTES);
    } catch (RuntimeException e) {
      return null;
    }
  }

  private ParsedImage parseWebp(byte[] bytes) {
    if (bytes.length < 16) {
      throw invalidImage();
    }
    int offset = 12;
    Integer width = null;
    Integer height = null;
    int orientation = 1;
    byte[] icc = null;
    while (offset + 8 <= bytes.length) {
      String fourcc = new String(bytes, offset, 4, StandardCharsets.US_ASCII);
      long sizeLong = readU32(bytes, offset + 4, true);
      if (sizeLong < 0 || sizeLong > bytes.length) {
        throw invalidImage();
      }
      int size = (int) sizeLong;
      int data = offset + 8;
      if (data + size > bytes.length) {
        throw invalidImage();
      }
      switch (fourcc) {
        case "VP8X" -> {
          if (size < 10) {
            throw invalidImage();
          }
          width = 1 + le24(bytes, data + 4);
          height = 1 + le24(bytes, data + 7);
        }
        case "VP8 " -> {
          if (width == null) {
            if (size < 10
                || u8(bytes[data + 3]) != 0x9D
                || u8(bytes[data + 4]) != 0x01
                || u8(bytes[data + 5]) != 0x2A) {
              throw invalidImage();
            }
            width = le16(bytes, data + 6) & 0x3FFF;
            height = le16(bytes, data + 8) & 0x3FFF;
          }
        }
        case "VP8L" -> {
          if (width == null) {
            if (size < 5 || u8(bytes[data]) != 0x2F) {
              throw invalidImage();
            }
            long bits = readU32(bytes, data + 1, true);
            width = (int) ((bits & 0x3FFFL) + 1);
            height = (int) (((bits >>> 14) & 0x3FFFL) + 1);
          }
        }
        case "EXIF" -> {
          int start = data;
          int length = size;
          if (length >= 6 && matchesAscii(bytes, start, "Exif\u0000\u0000")) {
            start += 6;
            length -= 6;
          }
          int parsedOrientation = parseTiffOrientation(bytes, start, length);
          if (orientation == 1) {
            orientation = parsedOrientation;
          }
        }
        case "ICCP" -> {
          if (size > 0 && size <= MAX_ICC_BYTES) {
            byte[] copy = new byte[size];
            System.arraycopy(bytes, data, copy, 0, size);
            icc = copy;
          }
        }
        default -> {
          // Unknown chunks (image data, alpha, animation, XMP, ...) are ignored: only the decoded
          // pixels and the parsed orientation/ICC are ever used.
        }
      }
      offset = data + size + (size & 1);
    }
    if (width == null || height == null || width <= 0 || height <= 0) {
      throw invalidImage();
    }
    return new ParsedImage(width, height, orientation, icc);
  }

  private void checkDimensions(int width, int height, boolean isPreview) {
    int minDimension = isPreview ? 1 : props.getMinDimension();
    if (width < minDimension
        || height < minDimension
        || width > props.getMaxDimension()
        || height > props.getMaxDimension()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "PHOTO_DIMENSION_INVALID", MSG_DIMENSIONS);
    }
  }

  private BufferedImage decode(byte[] input, ParsedImage parsed) {
    try (ImageInputStream iis = new MemoryCacheImageInputStream(new ByteArrayInputStream(input))) {
      Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
      if (!readers.hasNext()) {
        throw invalidImage();
      }
      ImageReader reader = readers.next();
      try {
        reader.setInput(iis, true, true);
        BufferedImage image = reader.read(0);
        if (image == null
            || image.getWidth() != parsed.width()
            || image.getHeight() != parsed.height()) {
          throw invalidImage();
        }
        return image;
      } finally {
        reader.dispose();
      }
    } catch (ApiException e) {
      throw e;
    } catch (IOException | RuntimeException e) {
      throw invalidImage();
    }
  }

  private static BufferedImage toRgb(BufferedImage image) {
    if (image.getType() == BufferedImage.TYPE_INT_RGB) {
      return image;
    }
    BufferedImage rgb =
        new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
    Graphics2D graphics = rgb.createGraphics();
    try {
      graphics.drawImage(image, 0, 0, null);
    } finally {
      graphics.dispose();
    }
    return rgb;
  }

  private static BufferedImage convertToSrgb(BufferedImage decoded, byte[] icc, Kind kind) {
    BufferedImage rgb = toRgb(decoded);
    // Only PNG needs conversion here: the JDK JPEG reader and the WebP reader already convert an
    // embedded ICC profile to sRGB during read(0), so converting again would double-convert. The
    // JDK PNG reader ignores iCCP for pixels, so a PNG with a non-sRGB profile must be converted
    // explicitly (with the Raster overload, which honours the source colour space).
    if (icc == null || icc.length == 0 || kind != Kind.PNG) {
      return rgb;
    }
    try {
      ICC_Profile profile = ICC_Profile.getInstance(icc);
      if (profile == null || profile.getColorSpaceType() != ColorSpace.TYPE_RGB) {
        return rgb;
      }
      ColorSpace source = new ICC_ColorSpace(profile);
      ColorSpace target = ColorSpace.getInstance(ColorSpace.CS_sRGB);
      BufferedImage converted =
          new BufferedImage(rgb.getWidth(), rgb.getHeight(), BufferedImage.TYPE_INT_RGB);
      ColorConvertOp op = new ColorConvertOp(source, target, null);
      op.filter(rgb.getRaster(), converted.getRaster());
      return converted;
    } catch (RuntimeException e) {
      // Broken or unsupported colour profile: never reject the photo, treat pixels as sRGB.
      return rgb;
    }
  }

  private static BufferedImage applyOrientation(BufferedImage source, int orientation) {
    if (orientation <= 1 || orientation > 8) {
      return source;
    }
    int w = source.getWidth();
    int h = source.getHeight();
    boolean swap = orientation >= 5;
    int outW = swap ? h : w;
    int outH = swap ? w : h;
    int[] in = rasterData(source);
    BufferedImage result = new BufferedImage(outW, outH, BufferedImage.TYPE_INT_RGB);
    int[] out = rasterData(result);
    for (int y = 0; y < h; y++) {
      for (int x = 0; x < w; x++) {
        int dx;
        int dy;
        switch (orientation) {
          case 2 -> {
            dx = w - 1 - x;
            dy = y;
          }
          case 3 -> {
            dx = w - 1 - x;
            dy = h - 1 - y;
          }
          case 4 -> {
            dx = x;
            dy = h - 1 - y;
          }
          case 5 -> {
            dx = y;
            dy = x;
          }
          case 6 -> {
            dx = h - 1 - y;
            dy = x;
          }
          case 7 -> {
            dx = h - 1 - y;
            dy = w - 1 - x;
          }
          case 8 -> {
            dx = y;
            dy = w - 1 - x;
          }
          default -> {
            dx = x;
            dy = y;
          }
        }
        out[dy * outW + dx] = in[y * w + x];
      }
    }
    return result;
  }

  private static int[] rasterData(BufferedImage image) {
    return ((DataBufferInt) image.getRaster().getDataBuffer()).getData();
  }

  private byte[] encodeJpeg(BufferedImage image, long maxBytes) {
    Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
    if (!writers.hasNext()) {
      throw invalidImage();
    }
    ImageWriter writer = writers.next();
    try {
      ImageWriteParam param = writer.getDefaultWriteParam();
      param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
      double quality = INITIAL_JPEG_QUALITY;
      while (true) {
        param.setCompressionQuality((float) quality);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ImageOutputStream ios = new MemoryCacheImageOutputStream(out)) {
          writer.setOutput(ios);
          // Null metadata and null thumbnail: only JFIF APP0 plus image segments are written.
          writer.write(null, new IIOImage(image, null, null), param);
        }
        byte[] encoded = out.toByteArray();
        if (encoded.length <= maxBytes) {
          return encoded;
        }
        if (quality <= MIN_JPEG_QUALITY + 1e-9) {
          throw new ApiException(HttpStatus.BAD_REQUEST, "PHOTO_TOO_LARGE", MSG_TOO_LARGE);
        }
        quality = Math.max(MIN_JPEG_QUALITY, quality - JPEG_QUALITY_STEP);
      }
    } catch (ApiException e) {
      throw e;
    } catch (IOException | RuntimeException e) {
      throw invalidImage();
    } finally {
      writer.dispose();
    }
  }

  private static byte[] combineIccChunks(List<byte[]> chunks) {
    if (chunks.isEmpty()) {
      return null;
    }
    try {
      int total = -1;
      byte[][] byIndex = null;
      for (byte[] chunk : chunks) {
        if (chunk.length < 14) {
          return null;
        }
        int seq = u8(chunk[12]);
        int count = u8(chunk[13]);
        if (count < 1 || seq < 1 || seq > count) {
          return null;
        }
        if (total == -1) {
          total = count;
          byIndex = new byte[total + 1][];
        }
        if (count != total) {
          return null;
        }
        byIndex[seq] = chunk;
      }
      if (total == -1 || byIndex == null) {
        return null;
      }
      long length = 0;
      for (int s = 1; s <= total; s++) {
        if (byIndex[s] == null) {
          return null;
        }
        length += byIndex[s].length - 14;
      }
      if (length <= 0 || length > MAX_ICC_BYTES) {
        return null;
      }
      byte[] icc = new byte[(int) length];
      int pos = 0;
      for (int s = 1; s <= total; s++) {
        int len = byIndex[s].length - 14;
        System.arraycopy(byIndex[s], 14, icc, pos, len);
        pos += len;
      }
      return icc;
    } catch (RuntimeException e) {
      return null;
    }
  }

  private static byte[] inflateBounded(byte[] compressed, int maxBytes) {
    Inflater inflater = new Inflater();
    try {
      inflater.setInput(compressed);
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buffer = new byte[8192];
      while (!inflater.finished()) {
        int written;
        try {
          written = inflater.inflate(buffer);
        } catch (Exception e) {
          return null;
        }
        if (written == 0) {
          if (inflater.needsInput() || inflater.needsDictionary()) {
            return null;
          }
          break;
        }
        if (out.size() + written > maxBytes) {
          return null;
        }
        out.write(buffer, 0, written);
      }
      byte[] result = out.toByteArray();
      return result.length == 0 ? null : result;
    } finally {
      inflater.end();
    }
  }

  /**
   * Parses the TIFF structure inside an EXIF block and returns the orientation tag value (1..8).
   * Any missing, broken or out-of-range value yields 1 (use the image as it is); never throws.
   */
  private static int parseTiffOrientation(byte[] bytes, int offset, int length) {
    try {
      if (length < 8 || offset < 0 || offset + length > bytes.length) {
        return 1;
      }
      boolean little;
      int b0 = u8(bytes[offset]);
      int b1 = u8(bytes[offset + 1]);
      if (b0 == 'I' && b1 == 'I') {
        little = true;
      } else if (b0 == 'M' && b1 == 'M') {
        little = false;
      } else {
        return 1;
      }
      if (readU16(bytes, offset + 2, little) != 42) {
        return 1;
      }
      long ifdOffset = readU32(bytes, offset + 4, little);
      if (ifdOffset < 8 || ifdOffset > length - 2) {
        return 1;
      }
      long ifd = offset + ifdOffset;
      int end = offset + length;
      if (ifd + 2 > end) {
        return 1;
      }
      int count = readU16(bytes, (int) ifd, little);
      for (int i = 0; i < count; i++) {
        long entry = ifd + 2L + (long) i * 12L;
        if (entry + 12 > end) {
          return 1;
        }
        int pos = (int) entry;
        int tag = readU16(bytes, pos, little);
        if (tag == 0x0112) {
          int type = readU16(bytes, pos + 2, little);
          long valueCount = readU32(bytes, pos + 4, little);
          if (type == 3 && valueCount == 1) {
            int value = readU16(bytes, pos + 8, little);
            return value >= 1 && value <= 8 ? value : 1;
          }
          return 1;
        }
      }
      return 1;
    } catch (RuntimeException e) {
      return 1;
    }
  }

  private static boolean isSofMarker(int marker) {
    return (marker >= 0xC0 && marker <= 0xC3)
        || (marker >= 0xC5 && marker <= 0xC7)
        || (marker >= 0xC9 && marker <= 0xCB)
        || (marker >= 0xCD && marker <= 0xCF);
  }

  private static boolean matchesAscii(byte[] bytes, int offset, String ascii) {
    if (offset < 0 || offset + ascii.length() > bytes.length) {
      return false;
    }
    for (int i = 0; i < ascii.length(); i++) {
      if (u8(bytes[offset + i]) != (ascii.charAt(i) & 0xFF)) {
        return false;
      }
    }
    return true;
  }

  private static int u8(byte value) {
    return value & 0xFF;
  }

  private static int readU16(byte[] bytes, int pos, boolean little) {
    int a = u8(bytes[pos]);
    int b = u8(bytes[pos + 1]);
    return little ? (b << 8) | a : (a << 8) | b;
  }

  private static long readU32(byte[] bytes, int pos, boolean little) {
    long a = u8(bytes[pos]);
    long b = u8(bytes[pos + 1]);
    long c = u8(bytes[pos + 2]);
    long d = u8(bytes[pos + 3]);
    return little ? (d << 24) | (c << 16) | (b << 8) | a : (a << 24) | (b << 16) | (c << 8) | d;
  }

  private static int le16(byte[] bytes, int pos) {
    return u8(bytes[pos]) | (u8(bytes[pos + 1]) << 8);
  }

  private static int le24(byte[] bytes, int pos) {
    return u8(bytes[pos]) | (u8(bytes[pos + 1]) << 8) | (u8(bytes[pos + 2]) << 16);
  }

  private static ApiException invalidImage() {
    return new ApiException(HttpStatus.BAD_REQUEST, "PHOTO_INVALID_IMAGE", MSG_INVALID_IMAGE);
  }
}
