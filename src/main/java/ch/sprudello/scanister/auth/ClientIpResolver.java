package ch.sprudello.scanister.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.net.InetAddress;
import org.springframework.stereotype.Component;

/**
 * Resolves the client IP used for rate limiting. By default the socket remote address is used and
 * forwarded headers are ignored. When {@code scanister.auth.trust-proxy-headers} is enabled, the
 * first {@code X-Forwarded-For} entry (or {@code X-Real-IP}) is trusted only if it is a real
 * IPv4/IPv6 literal, parsed with {@link InetAddress#ofLiteral(String)} (never a DNS lookup) and
 * returned in canonical form so equivalent spellings (e.g. IPv4-mapped IPv6) collapse to one key.
 * Bracketed addresses and zone ids ({@code %eth0}) are rejected. Enable that flag only behind a
 * reverse proxy that overwrites client-supplied forwarding headers.
 */
@Component
public class ClientIpResolver {

  private final AuthProperties authProperties;

  public ClientIpResolver(AuthProperties authProperties) {
    this.authProperties = authProperties;
  }

  public String resolve(HttpServletRequest request) {
    if (authProperties.isTrustProxyHeaders()) {
      String forwardedFor = request.getHeader("X-Forwarded-For");
      if (forwardedFor != null && !forwardedFor.isBlank()) {
        String canonical = canonicalizeIp(forwardedFor.split(",")[0].trim());
        if (canonical != null) {
          return canonical;
        }
      }
      String realIp = request.getHeader("X-Real-IP");
      if (realIp != null) {
        String canonical = canonicalizeIp(realIp.trim());
        if (canonical != null) {
          return canonical;
        }
      }
    }
    return request.getRemoteAddr();
  }

  /**
   * Returns the canonical form of an IP literal, or {@code null} when the value is not a valid
   * IPv4/IPv6 literal. IPv4 octets must be ASCII digits, 0-255, with no leading zeros (so {@code
   * 010.0.0.1} is rejected rather than read as octal); colon forms are parsed by {@link
   * InetAddress#ofLiteral(String)} only, which never performs DNS lookups and accepts both IPv6 and
   * IPv4-mapped forms.
   */
  private static String canonicalizeIp(String value) {
    if (value == null || value.isEmpty() || value.length() > 64) {
      return null;
    }
    if (value.contains("%") || value.contains("[") || value.contains("]")) {
      return null;
    }
    if (!value.contains(":")) {
      if (!isStrictIpv4(value)) {
        return null;
      }
    } else if (value.contains(".")) {
      // Colon forms embedding a dotted quad (e.g. ::ffff:192.0.2.1): the
      // suffix after the last colon must be a strict IPv4 literal too, so
      // leading-zero or out-of-range forms are rejected, not reinterpreted.
      String suffix = value.substring(value.lastIndexOf(':') + 1);
      if (!isStrictIpv4(suffix)) {
        return null;
      }
    }
    try {
      InetAddress address = InetAddress.ofLiteral(value);
      byte[] bytes = address.getAddress();
      if (bytes.length == 4) {
        return address.getHostAddress();
      }
      return formatIpv6(bytes);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  /** Canonical compressed IPv6 form (getHostAddress expands zero runs). */
  private static String formatIpv6(byte[] bytes) {
    // IPv4-mapped form: ::ffff:a.b.c.d
    boolean mapped = true;
    for (int i = 0; i < 10; i++) {
      mapped &= bytes[i] == 0;
    }
    mapped &= (bytes[10] & 0xFF) == 0xFF && (bytes[11] & 0xFF) == 0xFF;
    if (mapped) {
      return "::ffff:"
          + (bytes[12] & 0xFF)
          + "."
          + (bytes[13] & 0xFF)
          + "."
          + (bytes[14] & 0xFF)
          + "."
          + (bytes[15] & 0xFF);
    }
    int[] groups = new int[8];
    for (int i = 0; i < 8; i++) {
      groups[i] = ((bytes[i * 2] & 0xFF) << 8) | (bytes[i * 2 + 1] & 0xFF);
    }
    int bestStart = -1;
    int bestLen = 0;
    int curStart = -1;
    int curLen = 0;
    for (int i = 0; i < 8; i++) {
      if (groups[i] == 0) {
        if (curStart < 0) {
          curStart = i;
          curLen = 1;
        } else {
          curLen++;
        }
        if (curLen > bestLen) {
          bestStart = curStart;
          bestLen = curLen;
        }
      } else {
        curStart = -1;
        curLen = 0;
      }
    }
    if (bestLen < 2) {
      bestStart = -1;
    }
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < 8; i++) {
      if (i == bestStart) {
        out.append("::");
        i += bestLen - 1;
        continue;
      }
      if (out.length() > 0 && out.charAt(out.length() - 1) != ':') {
        out.append(':');
      }
      out.append(Integer.toHexString(groups[i]));
    }
    return out.toString();
  }

  private static boolean isStrictIpv4(String value) {
    String[] parts = value.split("\\.", -1);
    if (parts.length != 4) {
      return false;
    }
    for (String part : parts) {
      if (part.isEmpty() || part.length() > 3 || (part.length() > 1 && part.startsWith("0"))) {
        return false;
      }
      for (int i = 0; i < part.length(); i++) {
        char c = part.charAt(i);
        if (c < '0' || c > '9') {
          return false;
        }
      }
      if (Integer.parseInt(part) > 255) {
        return false;
      }
    }
    return true;
  }
}
