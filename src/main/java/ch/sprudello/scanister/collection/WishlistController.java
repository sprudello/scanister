package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.AuthContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Private wish list endpoints (E5-S3): own list only, no userId parameter. */
@RestController
@RequestMapping("/api/wishlist")
public class WishlistController {

  private final WishlistService wishlistService;

  public WishlistController(WishlistService wishlistService) {
    this.wishlistService = wishlistService;
  }

  @GetMapping
  public ResponseEntity<List<Map<String, Object>>> list(HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(wishlistService.listWishlist(user.id()));
  }

  @PutMapping("/{editionId}")
  public ResponseEntity<Map<String, Object>> add(
      @PathVariable String editionId, HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(wishlistService.addWish(user.id(), editionId));
  }

  @DeleteMapping("/{editionId}")
  public ResponseEntity<Map<String, Object>> remove(
      @PathVariable String editionId, HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(wishlistService.removeWish(user.id(), editionId));
  }
}
