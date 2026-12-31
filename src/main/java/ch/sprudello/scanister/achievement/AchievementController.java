package ch.sprudello.scanister.achievement;

import ch.sprudello.scanister.auth.AuthContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/achievements")
public class AchievementController {

  private final AchievementService achievementService;

  public AchievementController(AchievementService achievementService) {
    this.achievementService = achievementService;
  }

  @GetMapping
  public ResponseEntity<List<Map<String, Object>>> listAll(HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(achievementService.listAll(user.id()));
  }

  @GetMapping("/me")
  public ResponseEntity<Map<String, Object>> me(HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(achievementService.me(user.id()));
  }
}
