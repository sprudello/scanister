package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.HttpHeaders;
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
    String rawBody = JsonBody.readBounded(request, JsonBody.MAX_MUTATION_BODY_BYTES);
    Map<String, Object> body = JsonBody.parse(rawBody, JsonBody.MAX_MUTATION_BODY_LENGTH);
    Map<String, Object> response = mutationService.applyMutation(user, body);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(response);
  }
}
