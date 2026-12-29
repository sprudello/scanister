package ch.sprudello.scanister.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

@Component
public class RateLimiter {

  private final AuthProperties authProperties;
  private final Clock clock;
  private final ConcurrentHashMap<String, List<Instant>> failures = new ConcurrentHashMap<>();
  private final ConcurrentHashMap<String, List<Instant>> hits = new ConcurrentHashMap<>();

  public RateLimiter(AuthProperties authProperties, Clock clock) {
    if (authProperties.getRateLimitMaxFailures() <= 0
        || authProperties.getRateLimitWindowSeconds() <= 0) {
      throw new IllegalStateException("Invalid auth rate limit configuration");
    }
    this.authProperties = authProperties;
    this.clock = clock;
  }

  public boolean isLimited(String key) {
    synchronized (this) {
      Instant now = clock.instant();
      int windowSeconds = authProperties.getRateLimitWindowSeconds();
      int maxFailures = authProperties.getRateLimitMaxFailures();

      List<Instant> timestamps = failures.get(key);
      if (timestamps == null) {
        return false;
      }

      prune(timestamps, now, windowSeconds);
      if (timestamps.isEmpty()) {
        failures.remove(key);
        return false;
      }

      return timestamps.size() >= maxFailures;
    }
  }

  public long retryAfterSeconds(String key) {
    synchronized (this) {
      Instant now = clock.instant();
      int windowSeconds = authProperties.getRateLimitWindowSeconds();
      int maxFailures = authProperties.getRateLimitMaxFailures();

      List<Instant> timestamps = failures.get(key);
      if (timestamps == null) {
        return 0;
      }

      prune(timestamps, now, windowSeconds);
      if (timestamps.isEmpty()) {
        failures.remove(key);
        return 0;
      }

      if (timestamps.size() < maxFailures) {
        return 0;
      }

      Instant oldest = timestamps.get(0);
      Instant retryAt = oldest.plusSeconds(windowSeconds);
      long millisRemaining = Duration.between(now, retryAt).toMillis();
      long seconds = Math.max(1, (long) Math.ceil(millisRemaining / 1000.0));
      return seconds;
    }
  }

  public void recordFailure(String key) {
    synchronized (this) {
      Instant now = clock.instant();
      int windowSeconds = authProperties.getRateLimitWindowSeconds();

      List<Instant> timestamps = failures.computeIfAbsent(key, k -> new ArrayList<>());
      prune(timestamps, now, windowSeconds);
      timestamps.add(now);
    }
  }

  public void reset(String key) {
    synchronized (this) {
      failures.remove(key);
      hits.remove(key);
    }
  }

  /**
   * Request-based limiting for high-volume public endpoints (challenge issuance). Allows up to
   * {@code maxRequests} requests per {@code windowSeconds} sliding window; returns false when the
   * limit is reached. Non-positive limits are treated as unlimited.
   */
  public boolean tryAcquire(String key, int maxRequests, int windowSeconds) {
    if (maxRequests <= 0 || windowSeconds <= 0) {
      return true;
    }
    synchronized (this) {
      Instant now = clock.instant();
      List<Instant> timestamps = hits.computeIfAbsent(key, k -> new ArrayList<>());
      prune(timestamps, now, windowSeconds);
      if (timestamps.size() >= maxRequests) {
        return false;
      }
      timestamps.add(now);
      return true;
    }
  }

  /** Seconds until the request-based limit for {@code key} frees up; 0 when not limited. */
  public long retryAfterSeconds(String key, int maxRequests, int windowSeconds) {
    if (maxRequests <= 0 || windowSeconds <= 0) {
      return 0;
    }
    synchronized (this) {
      Instant now = clock.instant();
      List<Instant> timestamps = hits.get(key);
      if (timestamps == null) {
        return 0;
      }

      prune(timestamps, now, windowSeconds);
      if (timestamps.isEmpty()) {
        hits.remove(key);
        return 0;
      }

      if (timestamps.size() < maxRequests) {
        return 0;
      }

      Instant oldest = timestamps.get(0);
      Instant retryAt = oldest.plusSeconds(windowSeconds);
      long millisRemaining = Duration.between(now, retryAt).toMillis();
      return Math.max(1, (long) Math.ceil(millisRemaining / 1000.0));
    }
  }

  private void prune(List<Instant> timestamps, Instant now, int windowSeconds) {
    Iterator<Instant> iterator = timestamps.iterator();
    while (iterator.hasNext()) {
      Instant timestamp = iterator.next();
      if (!timestamp.plusSeconds(windowSeconds).isAfter(now)) {
        iterator.remove();
      }
    }
  }
}
