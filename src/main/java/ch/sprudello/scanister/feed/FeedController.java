package ch.sprudello.scanister.feed;

import ch.sprudello.scanister.auth.AuthContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/feed")
public class FeedController {

  private final FeedService feedService;

  public FeedController(FeedService feedService) {
    this.feedService = feedService;
  }

  @GetMapping(value = {"", "/"})
  public ResponseEntity<Map<String, Object>> list(
      @RequestParam(required = false) String before,
      @RequestParam(required = false) String limit,
      HttpServletRequest request) {
    var viewer = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(feedService.page(before, limit, viewer.id()));
  }
}
