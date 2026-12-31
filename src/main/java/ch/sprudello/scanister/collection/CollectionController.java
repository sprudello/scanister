package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.AuthContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Collection endpoints (E1-S7). */
@RestController
@RequestMapping("/api/collections")
public class CollectionController {

  private final CollectionService collectionService;

  public CollectionController(CollectionService collectionService) {
    this.collectionService = collectionService;
  }

  @GetMapping("/me")
  public ResponseEntity<List<Map<String, Object>>> myCollection(HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(collectionService.myCollection(user.id()));
  }

  @GetMapping("/{userId}")
  public ResponseEntity<Map<String, Object>> userCollection(
      @PathVariable String userId, HttpServletRequest request) {
    AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(collectionService.userCollection(userId));
  }
}
