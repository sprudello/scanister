package ch.sprudello.scanister.wrapped;

import ch.sprudello.scanister.auth.AuthContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/wrapped")
public class WrappedController {

  private final WrappedService wrappedService;

  public WrappedController(WrappedService wrappedService) {
    this.wrappedService = wrappedService;
  }

  @GetMapping("/years")
  public ResponseEntity<List<Integer>> years(HttpServletRequest request) {
    var viewer = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(wrappedService.availableYears(viewer.id()));
  }

  @GetMapping("/{year}")
  public ResponseEntity<String> getWrapped(@PathVariable String year, HttpServletRequest request) {
    var viewer = AuthContext.require(request);
    int parsedYear = wrappedService.parseCompletedYear(year);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .contentType(MediaType.APPLICATION_JSON)
        .body(wrappedService.getWrapped(viewer.id(), parsedYear));
  }
}
