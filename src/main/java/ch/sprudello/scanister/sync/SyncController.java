package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Catalogue snapshot/delta sync endpoint (E2-S1). */
@RestController
@RequestMapping("/api/sync")
public class SyncController {

  private final SyncService syncService;

  public SyncController(SyncService syncService) {
    this.syncService = syncService;
  }

  /** Full snapshot when {@code cursor} is absent/blank, otherwise changes after the cursor. */
  @GetMapping("/catalog")
  public ResponseEntity<Map<String, Object>> catalog(
      @RequestParam(required = false) String cursor, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(syncService.syncCatalog(user, cursor));
  }
}
