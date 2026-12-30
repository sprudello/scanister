package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Reversible edition merge endpoints (E3-S3). Any member may merge. */
@RestController
@RequestMapping("/api/catalog")
public class MergeController {

  private final MergeService mergeService;

  public MergeController(MergeService mergeService) {
    this.mergeService = mergeService;
  }

  @PostMapping("/editions/{id}/merge")
  public ResponseEntity<Map<String, Object>> merge(
      @PathVariable String id,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String targetEditionId = JsonBody.strictString(body, "targetEditionId");

    return ResponseEntity.ok(mergeService.merge(id, targetEditionId, user.id()));
  }

  @GetMapping("/merges")
  public ResponseEntity<List<Map<String, Object>>> history(HttpServletRequest request) {
    AuthContext.require(request);
    return ResponseEntity.ok(mergeService.history());
  }
}
