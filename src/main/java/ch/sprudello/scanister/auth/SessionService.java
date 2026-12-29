package ch.sprudello.scanister.auth;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Service;

@Service
public class SessionService {

  public static final String COOKIE_NAME = "scanister_session";

  private final AuthProperties props;
  private final SessionRepository sessionRepository;
  private final Clock clock;

  public SessionService(AuthProperties props, SessionRepository sessionRepository, Clock clock) {
    this.props = props;
    this.sessionRepository = sessionRepository;
    this.clock = clock;
  }

  public String createSession(String userId) {
    Instant now = clock.instant();
    String rawToken = Crypto.randomToken();
    String tokenHash = Crypto.hashToken(rawToken);
    String id = UUID.randomUUID().toString();
    Instant expiresAt = now.plusSeconds(props.getSessionTtlHours() * 3600L);
    sessionRepository.insert(id, userId, tokenHash, now, expiresAt);
    sessionRepository.deleteExpired(now);
    return rawToken;
  }

  public Optional<AuthUser> validate(String rawToken) {
    if (rawToken == null || rawToken.isBlank()) {
      return Optional.empty();
    }
    String tokenHash = Crypto.hashToken(rawToken);
    Optional<SessionRepository.SessionUser> sessionOpt =
        sessionRepository.findWithUserByTokenHash(tokenHash);
    if (sessionOpt.isEmpty()) {
      return Optional.empty();
    }
    SessionRepository.SessionUser session = sessionOpt.get();
    Instant now = clock.instant();
    UserRepository.UserRecord user = session.user();
    if (!session.expiresAt().isAfter(now)) {
      return Optional.empty();
    }
    if (user.disabledAt() != null || user.deletedAt() != null) {
      return Optional.empty();
    }
    return Optional.of(new AuthUser(user.id(), user.displayName(), user.role()));
  }

  public void revoke(String rawToken) {
    if (rawToken == null || rawToken.isBlank()) {
      return;
    }
    String tokenHash = Crypto.hashToken(rawToken);
    sessionRepository.deleteByTokenHash(tokenHash);
  }

  public String tokenFromRequest(HttpServletRequest request) {
    Cookie[] cookies = request.getCookies();
    if (cookies != null) {
      for (Cookie cookie : cookies) {
        if (COOKIE_NAME.equals(cookie.getName())) {
          String value = cookie.getValue();
          if (value != null && !value.isBlank()) {
            return value;
          }
        }
      }
    }
    String authHeader = request.getHeader("Authorization");
    if (authHeader != null && authHeader.toLowerCase().startsWith("bearer ")) {
      String token = authHeader.substring(7).trim();
      if (!token.isBlank()) {
        return token;
      }
    }
    return null;
  }

  public ResponseCookie buildSessionCookie(String rawToken, HttpServletRequest request) {
    return ResponseCookie.from(COOKIE_NAME, rawToken)
        .httpOnly(true)
        .sameSite("Lax")
        .path("/")
        .maxAge(Duration.ofHours(props.getSessionTtlHours()))
        .secure(isSecure(request))
        .build();
  }

  public ResponseCookie buildClearCookie(HttpServletRequest request) {
    return ResponseCookie.from(COOKIE_NAME, "")
        .httpOnly(true)
        .sameSite("Lax")
        .path("/")
        .maxAge(0)
        .secure(isSecure(request))
        .build();
  }

  private boolean isSecure(HttpServletRequest request) {
    if (props.isCookieSecure()) {
      return true;
    }
    if (request.isSecure()) {
      return true;
    }
    if (props.isCookieTrustForwardedHeaders()) {
      String forwardedProto = request.getHeader("X-Forwarded-Proto");
      if (forwardedProto != null) {
        String firstProto = forwardedProto.split(",")[0].trim();
        if ("https".equalsIgnoreCase(firstProto)) {
          return true;
        }
      }
    }
    if (props.getPublicOrigin() != null
        && props
            .getPublicOrigin()
            .trim()
            .toLowerCase(java.util.Locale.ROOT)
            .startsWith("https://")) {
      return true;
    }
    return false;
  }
}
