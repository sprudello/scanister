package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class RateLimiterTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");

  private MutableClock clock;
  private AuthProperties properties;
  private RateLimiter rateLimiter;

  @BeforeEach
  void setUp() {
    clock = new MutableClock(START);
    properties = new AuthProperties();
    properties.setRateLimitMaxFailures(2);
    properties.setRateLimitWindowSeconds(60);
    rateLimiter = new RateLimiter(properties, clock);
  }

  @Test
  void notLimitedInitially() {
    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isFalse();
    assertThat(rateLimiter.retryAfterSeconds("auth:127.0.0.1")).isZero();
  }

  @Test
  void limitedAfterMaxFailures() {
    rateLimiter.recordFailure("auth:127.0.0.1");
    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isFalse();

    rateLimiter.recordFailure("auth:127.0.0.1");
    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isTrue();

    long retryAfter = rateLimiter.retryAfterSeconds("auth:127.0.0.1");
    assertThat(retryAfter).isGreaterThanOrEqualTo(1);
    assertThat(retryAfter).isLessThanOrEqualTo(60);
  }

  @Test
  void windowExpiresAndLimitResets() {
    rateLimiter.recordFailure("auth:127.0.0.1");
    rateLimiter.recordFailure("auth:127.0.0.1");
    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isTrue();

    clock.advance(Duration.ofSeconds(61));

    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isFalse();
    assertThat(rateLimiter.retryAfterSeconds("auth:127.0.0.1")).isZero();
  }

  @Test
  void resetClearsFailures() {
    rateLimiter.recordFailure("auth:127.0.0.1");
    rateLimiter.recordFailure("auth:127.0.0.1");
    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isTrue();

    rateLimiter.reset("auth:127.0.0.1");

    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isFalse();
    assertThat(rateLimiter.retryAfterSeconds("auth:127.0.0.1")).isZero();
  }

  @Test
  void keysAreIsolated() {
    rateLimiter.recordFailure("auth:127.0.0.1");
    rateLimiter.recordFailure("auth:127.0.0.1");
    assertThat(rateLimiter.isLimited("auth:127.0.0.1")).isTrue();
    assertThat(rateLimiter.isLimited("auth:10.0.0.1")).isFalse();
  }

  @Test
  void tryAcquireAllowsUpToMaxThenRejects() {
    for (int i = 0; i < 3; i++) {
      assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isTrue();
    }

    assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isFalse();
  }

  @Test
  void tryAcquireResetsAfterWindow() {
    for (int i = 0; i < 3; i++) {
      assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isTrue();
    }
    assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isFalse();

    clock.advance(Duration.ofSeconds(61));

    assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isTrue();
  }

  @Test
  void tryAcquireKeysAreIsolated() {
    for (int i = 0; i < 3; i++) {
      assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isTrue();
    }
    assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isFalse();
    assertThat(rateLimiter.tryAcquire("auth-options:10.0.0.1", 3, 60)).isTrue();
  }

  @Test
  void tryAcquireWithNonPositiveLimitsIsUnlimited() {
    for (int i = 0; i < 10; i++) {
      assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 0, 60)).isTrue();
      assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 0)).isTrue();
    }
  }

  @Test
  void retryAfterSecondsForRequests() {
    assertThat(rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 3, 60)).isZero();

    for (int i = 0; i < 3; i++) {
      rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60);
    }

    long retryAfter = rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 3, 60);
    assertThat(retryAfter).isGreaterThanOrEqualTo(1);
    assertThat(retryAfter).isLessThanOrEqualTo(60);

    clock.advance(Duration.ofSeconds(61));
    assertThat(rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 3, 60)).isZero();
  }

  @Test
  void retryAfterSecondsForRequestsUnderLimitIsZero() {
    rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60);
    assertThat(rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 3, 60)).isZero();
  }

  @Test
  void retryAfterSecondsForRequestsNonPositiveLimitsIsZero() {
    for (int i = 0; i < 5; i++) {
      rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60);
    }
    assertThat(rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 0, 60)).isZero();
    assertThat(rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 3, 0)).isZero();
  }

  @Test
  void resetClearsRequestHits() {
    for (int i = 0; i < 3; i++) {
      rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60);
    }
    assertThat(rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 3, 60))
        .isGreaterThanOrEqualTo(1);

    rateLimiter.reset("auth-options:127.0.0.1");

    assertThat(rateLimiter.tryAcquire("auth-options:127.0.0.1", 3, 60)).isTrue();
    assertThat(rateLimiter.retryAfterSeconds("auth-options:127.0.0.1", 3, 60)).isZero();
  }
}
