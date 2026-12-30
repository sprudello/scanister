package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Idempotent client mutation sync endpoint (E2-S3). */
@RestController
@RequestMapping("/api/sync")
public class MutationController {

  private final MutationService mutationService;

  public MutationController(MutationService mutationService) {
    this.mutationService = mutationService;
  }

  /** Applies one queued mutation or replays its stored result for a known clientMutationId. */
  @PostMapping("/mutations")
  public ResponseEntity<Map<String, Object>> apply(HttpServletRequest request) throws IOException {
    AuthUser user = AuthContext.require(request);
    String rawBody = readBoundedBody(request);
    Map<String, Object> body = JsonBody.parse(rawBody, JsonBody.MAX_MUTATION_BODY_LENGTH);
    Map<String, Object> response = mutationService.applyMutation(user, body);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(response);
  }

  /**
   * Reads the request body with a bounded stream to avoid unbounded buffering. Throws 400 if the
   * body exceeds {@link JsonBody#MAX_MUTATION_BODY_LENGTH} characters.
   */
  private String readBoundedBody(HttpServletRequest request) throws IOException {
    long contentLength = request.getContentLengthLong();
    if (contentLength > JsonBody.MAX_MUTATION_BODY_LENGTH) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
    }

    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int totalRead = 0;
    try (InputStream in = request.getInputStream()) {
      int read;
      while ((read = in.read(buffer)) != -1) {
        totalRead += read;
        if (totalRead > JsonBody.MAX_MUTATION_BODY_LENGTH) {
          throw new ApiException(
              HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body too large");
        }
        out.write(buffer, 0, read);
      }
    }

    return out.toString(StandardCharsets.UTF_8);
  }
}
