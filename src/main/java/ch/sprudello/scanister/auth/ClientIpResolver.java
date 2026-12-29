package ch.sprudello.scanister.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * Resolves the client IP used for rate limiting. By default the socket remote address is used and
 * forwarded headers are ignored. When {@code scanister.auth.trust-proxy-headers} is enabled, the
 * first {@code X-Forwarded-For} entry (or {@code X-Real-IP}) is trusted only if it looks like a
 * plain IPv4/IPv6 address; enable that flag only behind a reverse proxy that overwrites
 * client-supplied forwarding headers.
 */
@Component
public class ClientIpResolver {

  private static final Pattern VALID_IP = Pattern.compile("[A-Za-z0-9:._-]{1,64}");

  private final AuthProperties authProperties;

  public ClientIpResolver(AuthProperties authProperties) {
    this.authProperties = authProperties;
  }

  public String resolve(HttpServletRequest request) {
    if (authProperties.isTrustProxyHeaders()) {
      String forwardedFor = request.getHeader("X-Forwarded-For");
      if (forwardedFor != null && !forwardedFor.isBlank()) {
        String first = forwardedFor.split(",")[0].trim();
        if (isValidIp(first)) {
          return first;
        }
      }
      String realIp = request.getHeader("X-Real-IP");
      if (realIp != null) {
        String trimmed = realIp.trim();
        if (isValidIp(trimmed)) {
          return trimmed;
        }
      }
    }
    return request.getRemoteAddr();
  }

  private static boolean isValidIp(String value) {
    return !value.isEmpty() && VALID_IP.matcher(value).matches();
  }
}
