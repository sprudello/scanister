package ch.sprudello.scanister.auth;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;

public final class AuthContext {

  public static final String REQUEST_ATTRIBUTE = "scanister.auth.user";

  private AuthContext() {}

  public static AuthUser current(HttpServletRequest request) {
    return (AuthUser) request.getAttribute(REQUEST_ATTRIBUTE);
  }

  public static AuthUser require(HttpServletRequest request) {
    AuthUser user = current(request);
    if (user == null) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Authentication required");
    }
    return user;
  }

  public static AuthUser requireAdmin(HttpServletRequest request) {
    AuthUser user = require(request);
    if (!"ADMIN".equals(user.role())) {
      throw new ApiException(HttpStatus.FORBIDDEN, "ADMIN_REQUIRED", "Admin role required");
    }
    return user;
  }
}
