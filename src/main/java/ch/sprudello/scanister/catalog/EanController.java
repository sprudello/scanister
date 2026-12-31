package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/eans")
public class EanController {

  private final CatalogService catalogService;

  public EanController(CatalogService catalogService) {
    this.catalogService = catalogService;
  }

  @GetMapping("/{code}")
  public ResponseEntity<Map<String, Object>> lookupEan(
      @PathVariable String code, HttpServletRequest request) {
    AuthContext.require(request);
    Map<String, Object> ean = catalogService.lookupEan(code);
    return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store").body(ean);
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> createEan(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String code = JsonBody.strictString(body, "code");
    String flavourId = JsonBody.strictString(body, "flavourId");
    String editionId = JsonBody.strictString(body, "editionId");
    String source = JsonBody.strictString(body, "source");

    if (code == null || code.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "code is required");
    }

    Map<String, Object> ean =
        catalogService.createEan(code, flavourId, editionId, source, user.id());
    return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store").body(ean);
  }

  @PostMapping("/{code}/reassign")
  public ResponseEntity<Map<String, Object>> reassignEan(
      @PathVariable String code,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String flavourId = JsonBody.strictString(body, "flavourId");
    String editionId = JsonBody.strictString(body, "editionId");
    String source = JsonBody.strictString(body, "source");

    Map<String, Object> ean =
        catalogService.reassignEan(code, flavourId, editionId, source, user.id());
    return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "private, no-store").body(ean);
  }
}
