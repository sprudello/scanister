package ch.sprudello.scanister.points;

import ch.sprudello.scanister.auth.AuthContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Group ranking endpoint (E4-S2). */
@RestController
@RequestMapping("/api/ranking")
public class RankingController {

  private final RankingService rankingService;

  public RankingController(RankingService rankingService) {
    this.rankingService = rankingService;
  }

  @GetMapping
  public ResponseEntity<List<Map<String, Object>>> ranking(HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(rankingService.ranking(user.id()));
  }
}
