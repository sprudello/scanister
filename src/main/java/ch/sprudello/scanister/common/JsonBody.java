package ch.sprudello.scanister.common;

import ch.sprudello.scanister.auth.ApiException;
import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** Parses raw JSON request bodies into maps with consistent error handling. */
public final class JsonBody {

  private static final ObjectConverter OBJECT_CONVERTER = new ObjectConverter();
  private static final int MAX_BODY_LENGTH = 100_000;

  /**
   * Larger cap for mutation sync bodies that embed base64 photos (full photo up to 300 KiB plus a
   * preview: ~750k characters covers both with JSON overhead).
   */
  public static final int MAX_MUTATION_BODY_LENGTH = 750_000;

  /** Request intake bytes cap for standard JSON bodies. */
  public static final int MAX_BODY_BYTES = 100_000;

  /** Request intake bytes cap for {@code /api/sync/mutations}. */
  public static final int MAX_MUTATION_BODY_BYTES = 750_000;

  private JsonBody() {}

  /**
   * Reads the request body with a bounded stream to avoid unbounded buffering. Throws 400 if the
   * declared length or the streamed bytes exceed {@code maxBytes}.
   */
  public static String readBounded(HttpServletRequest request, int maxBytes) throws IOException {
    if (request.getContentLengthLong() > maxBytes) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
    }

    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int totalRead = 0;
    try (InputStream in = request.getInputStream()) {
      int read;
      while ((read = in.read(buffer)) != -1) {
        totalRead += read;
        if (totalRead > maxBytes) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
        }
        out.write(buffer, 0, read);
      }
    }

    return out.toString(StandardCharsets.UTF_8);
  }

  /** Reads a bounded JSON body and parses it with the standard body limits. */
  public static Map<String, Object> read(HttpServletRequest request) throws IOException {
    return parse(readBounded(request, MAX_BODY_BYTES), MAX_BODY_LENGTH);
  }

  /**
   * Parses a raw JSON body string. Blank/null input yields an empty map; malformed, non-object, or
   * oversized JSON throws {@link ApiException} with status 400 and code {@code INVALID_REQUEST}.
   */
  public static Map<String, Object> parse(String raw) {
    return parse(raw, MAX_BODY_LENGTH);
  }

  /** Same as {@link #parse(String)} but with an explicit maximum body length in characters. */
  @SuppressWarnings("unchecked")
  public static Map<String, Object> parse(String raw, int maxLength) {
    if (raw == null || raw.isBlank()) {
      return Map.of();
    }
    if (raw.length() > maxLength) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
    }
    try (tools.jackson.core.JsonParser parser =
        OBJECT_CONVERTER.getJsonMapper().createParser(raw)) {
      Object parsed = OBJECT_CONVERTER.getJsonMapper().readValue(parser, Object.class);
      if (parser.nextToken() != null) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid JSON body");
      }
      if (parsed instanceof Map<?, ?> map) {
        return (Map<String, Object>) map;
      }
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body must be a JSON object");
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid JSON body");
    }
  }

  /** Returns the value of {@code key} as a String, or null if absent or not a string. */
  public static String string(Map<String, Object> body, String key) {
    Object value = body.get(key);
    return value instanceof String s ? s : null;
  }

  /**
   * Returns the value of {@code key} as a String, or null if absent/null. Throws {@link
   * ApiException} with status 400 and code {@code VALIDATION_ERROR} when present but not a string.
   */
  public static String strictString(Map<String, Object> body, String key) {
    Object value = body.get(key);
    if (value == null) {
      return null;
    }
    if (!(value instanceof String s)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Field " + key + " must be a string");
    }
    return s;
  }

  /** Returns the value of {@code key} as a Boolean, or null if absent or not a boolean. */
  public static Boolean bool(Map<String, Object> body, String key) {
    Object value = body.get(key);
    return value instanceof Boolean b ? b : null;
  }

  /**
   * Returns the value of {@code key} as a List, or null if absent/null. Throws {@link ApiException}
   * with status 400 and code {@code VALIDATION_ERROR} when present but not a list.
   */
  @SuppressWarnings("unchecked")
  public static List<Object> list(Map<String, Object> body, String key) {
    Object value = body.get(key);
    if (value == null) {
      return null;
    }
    if (!(value instanceof List<?> l)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Field " + key + " must be a list");
    }
    return (List<Object>) l;
  }
}
