package ch.sprudello.scanister.config;

import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Serves the SPA index page for client-side routes that have no API handler. */
@RestController
public class PageController {

  private final SpaPageService spaPageService;

  public PageController(SpaPageService spaPageService) {
    this.spaPageService = spaPageService;
  }

  @GetMapping({
    "/admin",
    "/admin/users",
    "/device-check",
    "/device-check/scan",
    "/settings/device-check",
    "/settings/device-check/scan",
    "/install-guide"
  })
  public ResponseEntity<Resource> page() {
    return spaPageService.index();
  }
}
