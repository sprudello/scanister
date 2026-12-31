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

  /** Maximum distinct keys tracked per map; oldest entries are evicted beyond this. */
  private static final int MAX_KEYS = 10000;

  /** Timestamps for one key, pruned with the window that was in force when they were recorded. */
  private static final class Entry {
    final int windowSeconds;
    final Instant createdAt;
    final List<Instant> timestamps = new ArrayList<>();

    Entry(int windowSeconds, Instant createdAt) {
      this.windowSeconds = windowSeconds;
      this.createdAt = createdAt;
    }
  }

  private final ConcurrentHashMap<String, Entry> failures = new ConcurrentHashMap<>();
  private final ConcurrentHashMap<String, Entry> hits = new ConcurrentHashMap<>();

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

      Entry entry = failures.get(key);
      if (entry == null) {
        return false;
      }

      prune(entry, now);
      if (entry.timestamps.isEmpty()) {
        failures.remove(key, entry);
        return false;
      }

      return entry.timestamps.size() >= maxFailures;
    }
  }

  public long retryAfterSeconds(String key) {
    synchronized (this) {
      Instant now = clock.instant();
      int windowSeconds = authProperties.getRateLimitWindowSeconds();
      int maxFailures = authProperties.getRateLimitMaxFailures();

      Entry entry = failures.get(key);
      if (entry == null) {
        return 0;
      }

      prune(entry, now);
      if (entry.timestamps.isEmpty()) {
        failures.remove(key, entry);
        return 0;
      }

      if (entry.timestamps.size() < maxFailures) {
        return 0;
      }

      Instant oldest = entry.timestamps.get(0);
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

      if (!failures.containsKey(key)) {
        enforceCap(failures, now);
      }
      Entry entry = failures.computeIfAbsent(key, k -> new Entry(windowSeconds, now));
      prune(entry, now);
      entry.timestamps.add(now);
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
    return tryAcquire(key, maxRequests, windowSeconds, 1);
  }

  /**
   * As {@link #tryAcquire(String, int, int)} but charges {@code cost} units against the budget
   * (e.g. one contribution POST may cause up to three outbound OFF requests). The whole cost is
   * charged atomically or not at all.
   */
  public boolean tryAcquire(String key, int maxRequests, int windowSeconds, int cost) {
    if (maxRequests <= 0 || windowSeconds <= 0 || cost <= 0) {
      return true;
    }
    synchronized (this) {
      Instant now = clock.instant();
      if (!hits.containsKey(key)) {
        enforceCap(hits, now);
      }
      Entry entry = hits.computeIfAbsent(key, k -> new Entry(windowSeconds, now));
      prune(entry, now);
      if (entry.timestamps.size() + cost > maxRequests) {
        return false;
      }
      for (int i = 0; i < cost; i++) {
        entry.timestamps.add(now);
      }
      return true;
    }
  }

  /**
   * Bounds map growth: first drops entries whose timestamps have all expired (each pruned with its
   * own recorded window), then evicts the oldest-created entries until there is room for one more
   * key. The hard cap holds even when every entry is still live.
   */
  private void enforceCap(ConcurrentHashMap<String, Entry> map, Instant now) {
    for (var entry : map.entrySet()) {
      prune(entry.getValue(), now);
      if (entry.getValue().timestamps.isEmpty()) {
        map.remove(entry.getKey(), entry.getValue());
      }
    }
    while (map.size() >= MAX_KEYS) {
      String oldestKey = null;
      Instant oldestCreated = null;
      for (var entry : map.entrySet()) {
        if (oldestCreated == null || entry.getValue().createdAt.isBefore(oldestCreated)) {
          oldestCreated = entry.getValue().createdAt;
          oldestKey = entry.getKey();
        }
      }
      if (oldestKey == null) {
        return;
      }
      map.remove(oldestKey);
    }
  }

  /** Seconds until the request-based limit for {@code key} frees up; 0 when not limited. */
  public long retryAfterSeconds(String key, int maxRequests, int windowSeconds) {
    return retryAfterSeconds(key, maxRequests, windowSeconds, 1);
  }

  /**
   * Cost-aware variant: seconds until {@code cost} more units fit in the window. Returns 0 when the
   * cost already fits; when {@code cost} exceeds {@code maxRequests} it can never fit, so the full
   * window is returned as a best-effort wait.
   */
  public long retryAfterSeconds(String key, int maxRequests, int windowSeconds, int cost) {
    if (maxRequests <= 0 || windowSeconds <= 0 || cost <= 0) {
      return 0;
    }
    if (cost > maxRequests) {
      return windowSeconds;
    }
    synchronized (this) {
      Instant now = clock.instant();
      Entry entry = hits.get(key);
      if (entry == null) {
        return 0;
      }
      prune(entry, now);
      if (entry.timestamps.isEmpty()) {
        hits.remove(key, entry);
        return 0;
      }
      if (entry.timestamps.size() + cost <= maxRequests) {
        return 0;
      }
      // Enough capacity once (size + cost - maxRequests) oldest entries expire.
      int expiringIndex = entry.timestamps.size() + cost - maxRequests - 1;
      Instant retryAt = entry.timestamps.get(expiringIndex).plusSeconds(entry.windowSeconds);
      long millisRemaining = Duration.between(now, retryAt).toMillis();
      return Math.max(1, (long) Math.ceil(millisRemaining / 1000.0));
    }
  }

  private void prune(Entry entry, Instant now) {
    Iterator<Instant> iterator = entry.timestamps.iterator();
    while (iterator.hasNext()) {
      Instant timestamp = iterator.next();
      if (!timestamp.plusSeconds(entry.windowSeconds).isAfter(now)) {
        iterator.remove();
      }
    }
  }
}
