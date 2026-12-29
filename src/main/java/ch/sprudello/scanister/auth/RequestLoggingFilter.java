package ch.sprudello.scanister.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestLoggingFilter extends OncePerRequestFilter {

  private static final Logger log = LoggerFactory.getLogger("ch.sprudello.scanister.request");

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    String correlationId = extractOrGenerateCorrelationId(request);
    MDC.put("correlation_id", correlationId);
    response.setHeader("X-Correlation-ID", correlationId);

    long start = System.nanoTime();
    try {
      filterChain.doFilter(request, response);
    } finally {
      long durationMs = (System.nanoTime() - start) / 1_000_000;
      String path = request.getRequestURI();
      log.info(
          "request method={} path={} status={} duration_ms={} correlation_id={}",
          request.getMethod(),
          redactForLog(path),
          response.getStatus(),
          durationMs,
          correlationId);
      MDC.remove("correlation_id");
    }
  }

  private String extractOrGenerateCorrelationId(HttpServletRequest request) {
    String header = request.getHeader("X-Correlation-ID");
    if (header != null && header.matches("[A-Za-z0-9._-]{1,64}")) {
      return header;
    }
    return UUID.randomUUID().toString();
  }

  /**
   * Returns the path to log. Structural redaction collapses everything from an invite/recover
   * segment onward so no trailing token can leak, even with empty or extra segments.
   * Percent-encoded forms are decoded and redacted too, so an encoded invite/recover segment plus
   * token is fully redacted instead of logged raw.
   */
  private String redactForLog(String path) {
    String redacted = redact(path);
    if (path.indexOf('%') < 0) {
      return redacted;
    }
    String decoded = percentDecode(path);
    String redactedDecoded = redact(decoded);
    if (!decoded.equals(path) && !redactedDecoded.equals(decoded)) {
      return redactedDecoded;
    }
    return redacted;
  }

  /**
   * Collapses the remainder of the path from an invite/recover segment onward to {@code
   * /{segment}/{token}} (case-insensitive match on the segment). Never logs any trailing segment.
   */
  private String redact(String path) {
    if (path == null || path.isEmpty()) {
      return path;
    }
    String[] segments = path.split("/", -1);
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < segments.length; i++) {
      String segment = segments[i];
      if (i > 0 && ("invite".equalsIgnoreCase(segment) || "recover".equalsIgnoreCase(segment))) {
        out.append('/').append(segment.toLowerCase(Locale.ROOT)).append("/{token}");
        return out.toString();
      }
      out.append(i == 0 ? "" : "/").append(segment);
    }
    return out.toString();
  }

  /**
   * Percent-decodes {@code %XX} bytes as UTF-8, leaving {@code +} as a literal plus character (so
   * it is not turned into a space). Invalid or truncated escapes are kept verbatim.
   */
  private String percentDecode(String path) {
    if (path == null || path.indexOf('%') < 0) {
      return path;
    }
    ByteArrayOutputStream buffer = new ByteArrayOutputStream(path.length());
    int i = 0;
    while (i < path.length()) {
      char c = path.charAt(i);
      if (c == '%' && i + 2 < path.length()) {
        int hi = Character.digit(path.charAt(i + 1), 16);
        int lo = Character.digit(path.charAt(i + 2), 16);
        if (hi >= 0 && lo >= 0) {
          buffer.write((hi << 4) | lo);
          i += 3;
          continue;
        }
      }
      buffer.writeBytes(String.valueOf(c).getBytes(StandardCharsets.UTF_8));
      i++;
    }
    return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
  }
}
