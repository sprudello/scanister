package ch.sprudello.scanister.points;

import ch.sprudello.scanister.auth.AuthContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Points endpoint (E4-S1). */
@RestController
@RequestMapping("/api/points")
public class PointsController {

  private final PointsService pointsService;

  public PointsController(PointsService pointsService) {
    this.pointsService = pointsService;
  }

  @GetMapping("/me")
  public ResponseEntity<Map<String, Object>> me(HttpServletRequest request) {
    var user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(pointsService.getMe(user.id()));
  }
}
