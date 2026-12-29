package ch.sprudello.scanister.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Optional;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(10)
public class AuthFilter extends OncePerRequestFilter {

  private final SessionService sessionService;

  public AuthFilter(SessionService sessionService) {
    this.sessionService = sessionService;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    String rawUri = request.getRequestURI();

    if (rawUri.contains(";")
        || rawUri.contains("//")
        || rawUri.contains("..")
        || rawUri.contains("\\")
        || rawUri.indexOf('%') >= 0
        || hasEmptySegment(rawUri)) {
      response.setStatus(HttpServletResponse.SC_BAD_REQUEST);
      response.setContentType("application/json");
      response
          .getWriter()
          .write("{\"error\":{\"code\":\"INVALID_REQUEST\",\"message\":\"Invalid request path\"}}");
      return;
    }

    String path = rawUri;
    if (!path.startsWith("/api/") || "OPTIONS".equalsIgnoreCase(request.getMethod())) {
      filterChain.doFilter(request, response);
      return;
    }

    String token = sessionService.tokenFromRequest(request);
    Optional<AuthUser> userOpt = sessionService.validate(token);
    if (userOpt.isPresent()) {
      request.setAttribute(AuthContext.REQUEST_ATTRIBUTE, userOpt.get());
    }

    if (isPublicEndpoint(request.getMethod(), path)) {
      filterChain.doFilter(request, response);
      return;
    }

    if (userOpt.isEmpty()) {
      response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
      response.setContentType("application/json");
      response
          .getWriter()
          .write(
              "{\"error\":{\"code\":\"UNAUTHENTICATED\",\"message\":\"Authentication required\"}}");
      return;
    }

    filterChain.doFilter(request, response);
  }

  private boolean hasEmptySegment(String path) {
    for (int i = 1; i < path.length(); i++) {
      if (path.charAt(i) == '/' && path.charAt(i - 1) == '/') {
        return true;
      }
    }
    return false;
  }

  private boolean isPublicEndpoint(String method, String path) {
    if ("GET".equals(method) && "/api/auth/status".equals(path)) {
      return true;
    }
    if ("POST".equals(method) && "/api/auth/setup".equals(path)) {
      return true;
    }
    if ("POST".equals(method) && "/api/auth/passkeys/options".equals(path)) {
      return true;
    }
    if ("POST".equals(method) && "/api/auth/passkeys/complete".equals(path)) {
      return true;
    }
    return false;
  }
}
