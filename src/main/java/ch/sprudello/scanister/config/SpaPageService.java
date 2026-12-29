package ch.sprudello.scanister.config;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;

/** Serves the SPA index page for HTML navigation requests. */
@Service
public class SpaPageService {

  /** Returns true if the request looks like a browser navigation (Accept contains text/html). */
  public boolean isHtmlNavigation(HttpServletRequest request) {
    String accept = request.getHeader("Accept");
    return accept != null && accept.toLowerCase().contains("text/html");
  }

  /** Returns the SPA index.html with no caching so navigations always get fresh markup. */
  public ResponseEntity<Resource> index() {
    return ResponseEntity.ok()
        .contentType(MediaType.TEXT_HTML)
        .cacheControl(CacheControl.noCache())
        .body(new ClassPathResource("static/index.html"));
  }
}
