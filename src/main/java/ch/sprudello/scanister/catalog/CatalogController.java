package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/catalog")
public class CatalogController {

  private final CatalogService catalogService;

  public CatalogController(CatalogService catalogService) {
    this.catalogService = catalogService;
  }

  @GetMapping("/brands")
  public ResponseEntity<List<Map<String, Object>>> listBrands(HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    List<Map<String, Object>> brands = catalogService.listBrands(user.id());
    return ResponseEntity.ok(brands);
  }

  @GetMapping("/brands/{id}")
  public ResponseEntity<Map<String, Object>> getBrand(
      @PathVariable String id, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> brand = catalogService.getBrandDetail(id, user.id());
    return ResponseEntity.ok(brand);
  }

  @PostMapping("/brands")
  public ResponseEntity<Map<String, Object>> createBrand(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String name = JsonBody.strictString(body, "name");
    String source = JsonBody.strictString(body, "source");

    Map<String, Object> brand = catalogService.createBrand(name, source, user.id());
    return ResponseEntity.ok(brand);
  }

  @GetMapping("/flavours/{id}")
  public ResponseEntity<Map<String, Object>> getFlavour(
      @PathVariable String id, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> flavour = catalogService.getFlavourDetail(id, user.id());
    return ResponseEntity.ok(flavour);
  }

  @PostMapping("/flavours")
  public ResponseEntity<Map<String, Object>> createFlavour(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String brandId = JsonBody.strictString(body, "brandId");
    String name = JsonBody.strictString(body, "name");
    String source = JsonBody.strictString(body, "source");

    if (brandId == null || brandId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "brandId is required");
    }

    Map<String, Object> flavour = catalogService.createFlavour(brandId, name, source, user.id());
    return ResponseEntity.ok(flavour);
  }

  @GetMapping("/editions/{id}")
  public ResponseEntity<Map<String, Object>> getEdition(
      @PathVariable String id, HttpServletRequest request) {
    var user = AuthContext.require(request);
    Map<String, Object> edition = catalogService.getEdition(id, user.id());
    return ResponseEntity.ok(edition);
  }

  @PostMapping("/editions")
  public ResponseEntity<Map<String, Object>> createEdition(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = JsonBody.parse(rawBody);

    String flavourId = JsonBody.strictString(body, "flavourId");
    String editionType = JsonBody.strictString(body, "editionType");
    String name = JsonBody.strictString(body, "name");
    String source = JsonBody.strictString(body, "source");

    if (flavourId == null || flavourId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "flavourId is required");
    }

    // The name is optional: the service validates it per edition type (E11-S3).
    Map<String, Object> edition =
        catalogService.createEdition(flavourId, editionType, name, source, user.id());
    return ResponseEntity.ok(edition);
  }
}
