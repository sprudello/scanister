package ch.sprudello.scanister.push;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Runs bundled push dispatch after the controller and its transaction have completed (and the
 * single pooled connection has been released), synchronously in the request thread. Dispatch only
 * for {@code /api/*} requests; never alters the response. Every request clears any stale
 * thread-local signal first, so a signal left by an earlier request on a reused thread can never
 * trigger a dispatch for a non-{@code /api} request or leak into the next request.
 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE - 10)
public class PushDispatchFilter extends OncePerRequestFilter {

  private static final Logger log = LoggerFactory.getLogger(PushDispatchFilter.class);

  private final PushDispatchSignal signal;
  private final PushDispatchService dispatchService;

  public PushDispatchFilter(PushDispatchSignal signal, PushDispatchService dispatchService) {
    this.signal = signal;
    this.dispatchService = dispatchService;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    if (!request.getRequestURI().startsWith("/api/")) {
      signal.clear();
      filterChain.doFilter(request, response);
      return;
    }
    signal.clear();
    try {
      filterChain.doFilter(request, response);
    } finally {
      try {
        if (signal.consumeAndClear()) {
          dispatchService.dispatchPendingNotificationsSafely();
        }
      } catch (Throwable e) {
        // dispatchPendingNotificationsSafely already guards, but never let dispatch break a
        // request.
        log.warn("Push dispatch filter failed: {}", e.getClass().getName());
      }
    }
  }
}
