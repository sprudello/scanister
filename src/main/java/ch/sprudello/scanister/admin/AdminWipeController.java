package ch.sprudello.scanister.admin;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Admin wipe of all data except user data (E9-S3). The request body is never logged. */
@RestController
@RequestMapping("/api/admin")
public class AdminWipeController {

  public static final String CONFIRM_PHRASE = "WIPE ALL DATA";

  private static final int MAX_BODY_LENGTH = 100_000;

  private final AdminWipeService wipeService;

  public AdminWipeController(AdminWipeService wipeService) {
    this.wipeService = wipeService;
  }

  @PostMapping("/wipe")
  public ResponseEntity<Map<String, Object>> wipe(HttpServletRequest request) throws IOException {
    AuthUser admin = AuthContext.requireAdmin(request);
    String rawBody = readBoundedBody(request);
    if (rawBody == null || rawBody.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body is required");
    }
    Map<String, Object> body = JsonBody.parse(rawBody);
    Object confirmation = body.get("confirmPhrase");
    if (!(confirmation instanceof String confirmed) || !confirmed.equals(CONFIRM_PHRASE)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "CONFIRMATION_MISMATCH",
          "Confirmation must exactly match the wipe confirmation phrase");
    }
    wipeService.wipe(admin.id());

    Map<String, Object> response = new LinkedHashMap<>();
    response.put("ok", true);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(response);
  }

  /**
   * Reads the request body with a bounded stream to avoid unbounded buffering. Throws 400 if the
   * body exceeds {@link #MAX_BODY_LENGTH} bytes.
   */
  private String readBoundedBody(HttpServletRequest request) throws IOException {
    long contentLength = request.getContentLengthLong();
    if (contentLength > MAX_BODY_LENGTH) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
    }

    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int totalRead = 0;
    try (InputStream in = request.getInputStream()) {
      int read;
      while ((read = in.read(buffer)) != -1) {
        totalRead += read;
        if (totalRead > MAX_BODY_LENGTH) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
        }
        out.write(buffer, 0, read);
      }
    }

    return out.toString(StandardCharsets.UTF_8);
  }
}
