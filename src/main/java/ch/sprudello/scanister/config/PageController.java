package ch.sprudello.scanister.config;

import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/** Serves the SPA index page for client-side routes that have no API handler. */
@RestController
public class PageController {

  private final SpaPageService spaPageService;

  public PageController(SpaPageService spaPageService) {
    this.spaPageService = spaPageService;
  }

  @GetMapping({
    "/about",
    "/account/delete",
    "/admin",
    "/admin/recycle",
    "/admin/users",
    "/achievements",
    "/collection",
    "/create",
    "/device-check",
    "/device-check/scan",
    "/feed",
    "/settings",
    "/settings/device-check",
    "/settings/device-check/scan",
    "/settings/invite",
    "/settings/notifications",
    "/settings/passkeys",
    "/settings/sync",
    "/install-guide",
    "/leaderboard",
    "/outbox",
    "/pending-scans",
    "/points",
    "/scan",
    "/catalog",
    "/search",
    "/wishlist",
    "/wrapped"
  })
  public ResponseEntity<Resource> page() {
    return spaPageService.index();
  }

  @GetMapping("/editions/{id}")
  public ResponseEntity<Resource> editionPage(@PathVariable String id) {
    return spaPageService.index();
  }

  @GetMapping("/catalog/brands/{id}")
  public ResponseEntity<Resource> brandPage(@PathVariable String id) {
    return spaPageService.index();
  }

  @GetMapping("/catalog/flavours/{id}")
  public ResponseEntity<Resource> flavourPage(@PathVariable String id) {
    return spaPageService.index();
  }

  @GetMapping("/members/{userId}")
  public ResponseEntity<Resource> memberPage(@PathVariable String userId) {
    return spaPageService.index();
  }
}
