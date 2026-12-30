package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Typo correction endpoints for catalogue names with revision history (E3-S2). */
@RestController
@RequestMapping("/api/catalog")
public class CorrectionController {

  private final CorrectionService correctionService;

  public CorrectionController(CorrectionService correctionService) {
    this.correctionService = correctionService;
  }

  @PatchMapping("/brands/{id}")
  public ResponseEntity<Map<String, Object>> correctBrand(
      @PathVariable String id,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String name = JsonBody.strictString(body, "name");

    return ResponseEntity.ok(correctionService.correctBrand(id, name, user.id()));
  }

  @PatchMapping("/flavours/{id}")
  public ResponseEntity<Map<String, Object>> correctFlavour(
      @PathVariable String id,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String name = JsonBody.strictString(body, "name");

    return ResponseEntity.ok(correctionService.correctFlavour(id, name, user.id()));
  }

  @PatchMapping("/editions/{id}")
  public ResponseEntity<Map<String, Object>> correctEdition(
      @PathVariable String id,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String name = JsonBody.strictString(body, "name");

    return ResponseEntity.ok(correctionService.correctEdition(id, name, user.id()));
  }

  @GetMapping("/brands/{id}/revisions")
  public ResponseEntity<List<Map<String, Object>>> brandRevisions(
      @PathVariable String id, HttpServletRequest request) {
    AuthContext.require(request);
    return ResponseEntity.ok(correctionService.brandRevisions(id));
  }

  @GetMapping("/flavours/{id}/revisions")
  public ResponseEntity<List<Map<String, Object>>> flavourRevisions(
      @PathVariable String id, HttpServletRequest request) {
    AuthContext.require(request);
    return ResponseEntity.ok(correctionService.flavourRevisions(id));
  }

  @GetMapping("/editions/{id}/revisions")
  public ResponseEntity<List<Map<String, Object>>> editionRevisions(
      @PathVariable String id, HttpServletRequest request) {
    AuthContext.require(request);
    return ResponseEntity.ok(correctionService.editionRevisions(id));
  }
}
