package ch.sprudello.scanister.push;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PushService {

  private static final Logger log = LoggerFactory.getLogger(PushService.class);
  private static final int MAX_ENDPOINT_LENGTH = 2048;
  private static final int MAX_KEY_LENGTH = 512;
  private static final int MAX_SUBSCRIPTIONS_PER_USER = 20;
  private static final int TEST_RATE_LIMIT_MAX = 5;
  private static final Duration TEST_RATE_LIMIT_WINDOW = Duration.ofSeconds(60);
  private static final Duration TEST_SEND_DEADLINE = Duration.ofSeconds(20);

  private final PushProperties props;
  private final PushSubscriptionRepository subscriptionRepository;
  private final PushTransport transport;
  private final Clock clock;
  private final ConcurrentHashMap<String, TestRateWindow> testRateWindows =
      new ConcurrentHashMap<>();

  private static final class TestRateWindow {
    private Instant windowStart;
    private int count;

    TestRateWindow(Instant windowStart, int count) {
      this.windowStart = windowStart;
      this.count = count;
    }
  }

  public PushService(
      PushProperties props,
      PushSubscriptionRepository subscriptionRepository,
      PushTransport transport,
      Clock clock) {
    this.props = props;
    this.subscriptionRepository = subscriptionRepository;
    this.transport = transport;
    this.clock = clock;
  }

  public boolean isConfigured() {
    return notBlank(props.getVapidPublicKey()) && notBlank(props.getVapidPrivateKey());
  }

  @Transactional
  public void subscribe(AuthUser user, String endpoint, String p256dh, String auth) {
    if (!isConfigured()) {
      throw new ApiException(
          HttpStatus.SERVICE_UNAVAILABLE,
          "PUSH_NOT_CONFIGURED",
          "Push notifications are not configured");
    }
    validateEndpoint(endpoint);
    validateKey(p256dh, "p256dh");
    validateKey(auth, "auth");

    String trimmedEndpoint = endpoint.trim();
    String trimmedP256dh = p256dh.trim();
    String trimmedAuth = auth.trim();
    var existing = subscriptionRepository.findByEndpoint(trimmedEndpoint);
    boolean newForUser = existing.isEmpty() || !user.id().equals(existing.get().userId());
    if (existing.isPresent() && !user.id().equals(existing.get().userId())) {
      // Cross-user takeover defense: only a shared-browser resubscribe with
      // identical keys may reassign the row; otherwise leave it untouched.
      if (!existing.get().p256dh().equals(trimmedP256dh)
          || !existing.get().auth().equals(trimmedAuth)) {
        throw new ApiException(
            HttpStatus.CONFLICT,
            "PUSH_SUBSCRIPTION_CONFLICT",
            "Push subscription endpoint is already registered");
      }
    }
    if (newForUser
        && subscriptionRepository.countByUserId(user.id()) >= MAX_SUBSCRIPTIONS_PER_USER) {
      throw new ApiException(
          HttpStatus.CONFLICT,
          "PUSH_SUBSCRIPTION_LIMIT_REACHED",
          "Push subscription limit reached");
    }

    Instant now = clock.instant();
    int updated =
        subscriptionRepository.upsertIfAllowed(
            new PushSubscriptionRepository.PushSubscription(
                UUID.randomUUID().toString(),
                user.id(),
                trimmedEndpoint,
                trimmedP256dh,
                trimmedAuth,
                0,
                null,
                null,
                now));
    if (updated == 0) {
      // Authoritative guard: the row changed between the pre-check above and the
      // conditional upsert (e.g. another user with different keys now owns it).
      throw new ApiException(
          HttpStatus.CONFLICT,
          "PUSH_SUBSCRIPTION_CONFLICT",
          "Push subscription endpoint is already registered");
    }
  }

  /** Test-only hook to clear per-user test-send rate-limit windows. */
  void clearTestRateLimits() {
    testRateWindows.clear();
  }

  private void checkTestRateLimit(String userId) {
    Instant now = clock.instant();
    synchronized (testRateWindows) {
      TestRateWindow window = testRateWindows.get(userId);
      if (window == null
          || now.isBefore(window.windowStart)
          || !now.isBefore(window.windowStart.plus(TEST_RATE_LIMIT_WINDOW))) {
        testRateWindows.put(userId, new TestRateWindow(now, 1));
        return;
      }
      if (window.count >= TEST_RATE_LIMIT_MAX) {
        throw new ApiException(
            HttpStatus.TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "Too many test push requests; please try again later");
      }
      window.count++;
    }
  }

  public boolean unsubscribe(AuthUser user, String endpoint) {
    if (isBlank(endpoint)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Push subscription endpoint is required");
    }
    return subscriptionRepository.deleteByEndpointAndUserId(endpoint.trim(), user.id()) > 0;
  }

  /**
   * Delete one subscription by its id, scoped to the owning user. A missing id or an id belonging
   * to another user both surface as the same 404 so other users' subscriptions are not revealed.
   */
  public void unsubscribeById(AuthUser user, String id) {
    if (isBlank(id)) {
      throw new ApiException(
          HttpStatus.NOT_FOUND, "PUSH_SUBSCRIPTION_NOT_FOUND", "Push subscription not found");
    }
    var existing = subscriptionRepository.findById(id.trim());
    if (existing.isEmpty() || !user.id().equals(existing.get().userId())) {
      throw new ApiException(
          HttpStatus.NOT_FOUND, "PUSH_SUBSCRIPTION_NOT_FOUND", "Push subscription not found");
    }
    if (subscriptionRepository.deleteByIdAndUserId(id.trim(), user.id()) == 0) {
      throw new ApiException(
          HttpStatus.NOT_FOUND, "PUSH_SUBSCRIPTION_NOT_FOUND", "Push subscription not found");
    }
  }

  public record TestSendResult(int delivered, int failed, boolean configured) {}

  public TestSendResult sendTest(AuthUser user) {
    if (!isConfigured()) {
      throw new ApiException(
          HttpStatus.SERVICE_UNAVAILABLE,
          "PUSH_NOT_CONFIGURED",
          "Push notifications are not configured");
    }

    List<PushSubscriptionRepository.PushSubscription> subscriptions =
        subscriptionRepository.findActiveByUserId(user.id());
    if (subscriptions.isEmpty()) {
      throw new ApiException(
          HttpStatus.NOT_FOUND, "NO_PUSH_SUBSCRIPTION", "No active push subscription");
    }

    checkTestRateLimit(user.id());

    String payload =
        "{\"type\":\"test\",\"title\":\"Scanister\",\"body\":\"Test notification\","
            + "\"tag\":\"scanister-test\",\"url\":\"/\"}";
    Instant now = clock.instant();
    Instant start = now;
    int delivered = 0;
    int failed = 0;

    for (PushSubscriptionRepository.PushSubscription sub : subscriptions) {
      // Overall deadline: once exceeded, skip remaining subscriptions
      // without changing their failure_count and without counting them.
      if (Duration.between(start, clock.instant()).compareTo(TEST_SEND_DEADLINE) > 0) {
        break;
      }
      try {
        PushTransport.DeliveryResult result =
            transport.send(sub.endpoint(), sub.p256dh(), sub.auth(), payload);
        if (result.isSuccess()) {
          subscriptionRepository.updateSuccess(sub.id(), now);
          delivered++;
        } else if (result.isGone()) {
          subscriptionRepository.disable(sub.id(), now);
          failed++;
        } else {
          subscriptionRepository.incrementFailure(sub.id());
          failed++;
        }
      } catch (RuntimeException e) {
        // Isolate the whole per-subscription handling (transport and bookkeeping): a failure
        // for one subscription must never stop the remaining ones.
        log.warn("Push test send failed: {}", e.getClass().getName());
        try {
          subscriptionRepository.incrementFailure(sub.id());
        } catch (RuntimeException updateFailure) {
          log.warn("Push test failure bookkeeping failed: {}", updateFailure.getClass().getName());
        }
        failed++;
      }
    }

    log.info("push test sent delivered={} failed={}", delivered, failed);
    return new TestSendResult(delivered, failed, true);
  }

  private void validateEndpoint(String endpoint) {
    if (isBlank(endpoint)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
    }
    String trimmed = endpoint.trim();
    if (trimmed.length() > MAX_ENDPOINT_LENGTH) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
    }
    try {
      URI uri = URI.create(trimmed);
      String host = uri.getHost();
      int port = uri.getPort();
      if (!"https".equalsIgnoreCase(uri.getScheme())
          || host == null
          || host.isBlank()
          || uri.getUserInfo() != null
          || (uri.getRawAuthority() != null && uri.getRawAuthority().contains("@"))
          || (port != -1 && port != 443)
          || isLocalOrPrivateHost(host)) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
      }
    } catch (IllegalArgumentException e) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
    }
  }

  private static boolean isLocalOrPrivateHost(String host) {
    // Normalize: lower-case and strip trailing dots so "localhost." and
    // "127.0.0.1." are classified the same as their dotless forms.
    String lower = host.toLowerCase(java.util.Locale.ROOT);
    while (lower.endsWith(".")) {
      lower = lower.substring(0, lower.length() - 1);
    }
    if (lower.isEmpty()) {
      return true;
    }
    if (lower.equals("localhost") || lower.endsWith(".localhost")) {
      return true;
    }
    if (lower.contains(":")) {
      // IPv6 literal: parse only the literal (no DNS lookup for literals).
      // URI.getHost() returns IPv6 literals bracketed, e.g. "[2606:...]".
      String literal =
          lower.startsWith("[") && lower.endsWith("]")
              ? lower.substring(1, lower.length() - 1)
              : lower;
      try {
        InetAddress address = InetAddress.getByName(literal);
        byte[] bytes = address.getAddress();
        if (bytes.length == 4) {
          // IPv4-mapped IPv6 such as [::ffff:10.0.0.1] is returned by Java as
          // an Inet4Address; classify by the complete IPv4 rules.
          return isNonPublicIpv4(
              bytes[0] & 0xff, bytes[1] & 0xff, bytes[2] & 0xff, bytes[3] & 0xff);
        }
        if (bytes.length == 16) {
          // IPv4-mapped IPv6 (::ffff:a.b.c.d): classify by the embedded IPv4.
          boolean mapped =
              bytes[10] == (byte) 0xff && bytes[11] == (byte) 0xff && isZero(bytes, 0, 10);
          if (mapped) {
            return isNonPublicIpv4(
                bytes[12] & 0xff, bytes[13] & 0xff, bytes[14] & 0xff, bytes[15] & 0xff);
          }
          // IPv4-compatible ::a.b.c.d (::/96): reject the whole embedding prefix.
          if (isZero(bytes, 0, 12)) {
            return true;
          }
          // NAT64 well-known / local-use prefixes 64:ff9b::/32.
          if ((bytes[0] & 0xff) == 0x00
              && (bytes[1] & 0xff) == 0x64
              && (bytes[2] & 0xff) == 0xff
              && (bytes[3] & 0xff) == 0x9b) {
            return true;
          }
          // 6to4 2002::/16.
          if ((bytes[0] & 0xff) == 0x20 && (bytes[1] & 0xff) == 0x02) {
            return true;
          }
          // Teredo 2001:0000::/32.
          if ((bytes[0] & 0xff) == 0x20
              && (bytes[1] & 0xff) == 0x01
              && bytes[2] == 0
              && bytes[3] == 0) {
            return true;
          }
          // Unique-local fc00::/7 (Java's isSiteLocalAddress only covers fec0::/10).
          if ((bytes[0] & 0xfe) == 0xfc) {
            return true;
          }
          // Documentation range 2001:db8::/32 is reserved.
          if ((bytes[0] & 0xff) == 0x20
              && (bytes[1] & 0xff) == 0x01
              && (bytes[2] & 0xff) == 0x0d
              && (bytes[3] & 0xff) == 0xb8) {
            return true;
          }
          // Fail closed: only global unicast 2000::/3 may pass; this rejects
          // link-local, multicast, unspecified, discard and other special-use
          // ranges not covered above.
          if ((bytes[0] & 0xe0) != 0x20) {
            return true;
          }
        }
        return address.isLoopbackAddress()
            || address.isLinkLocalAddress()
            || address.isSiteLocalAddress()
            || address.isMulticastAddress()
            || address.isAnyLocalAddress();
      } catch (UnknownHostException e) {
        return true;
      }
    }
    if (lower.matches("\\d+(\\.\\d+){0,3}")) {
      // IPv4 literal in dotted-quad or integer/short form: parse manually, no DNS.
      String[] parts = lower.split("\\.");
      try {
        int[] octets = new int[4];
        if (parts.length == 1) {
          long value = Long.parseLong(parts[0]);
          if (value < 0 || value > 0xffffffffL) return true;
          octets[0] = (int) (value >>> 24);
          octets[1] = (int) ((value >>> 16) & 0xff);
          octets[2] = (int) ((value >>> 8) & 0xff);
          octets[3] = (int) (value & 0xff);
        } else {
          for (int i = 0; i < parts.length; i++) {
            int v = Integer.parseInt(parts[i]);
            if (v < 0 || v > 255) return true;
            octets[i] = v;
          }
          // Short forms (e.g. 127.1) are treated as loopback/private by
          // many resolvers; reject any numeric host whose first octet is
          // non-public, and reject short forms outright to be safe.
          if (parts.length < 4) return true;
        }
        return isNonPublicIpv4(octets[0], octets[1], octets[2], octets[3]);
      } catch (NumberFormatException e) {
        return true;
      }
    }
    return false;
  }

  private static boolean isZero(byte[] bytes, int from, int to) {
    for (int i = from; i < to; i++) {
      if (bytes[i] != 0) return false;
    }
    return true;
  }

  private static boolean isNonPublicIpv4(int a, int b, int c, int d) {
    if (a == 0) return true; // unspecified / 0.0.0.0/8
    if (a == 10) return true; // private 10/8
    if (a == 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
    if (a == 127) return true; // loopback 127/8
    if (a == 169 && b == 254) return true; // link-local 169.254/16
    if (a == 172 && b >= 16 && b <= 31) return true; // private 172.16/12
    if (a == 192 && b == 0 && c == 0) return true; // IETF protocol assignments 192.0.0/24
    if (a == 192 && b == 0 && c == 2) return true; // documentation 192.0.2/24
    if (a == 192 && b == 88 && c == 99) return true; // deprecated 6to4 relay 192.88.99/24
    if (a == 192 && b == 168) return true; // private 192.168/16
    if (a == 198 && b >= 18 && b <= 19) return true; // benchmarking 198.18/15
    if (a == 198 && b == 51 && c == 100) return true; // documentation 198.51.100/24
    if (a == 203 && b == 0 && c == 113) return true; // documentation 203.0.113/24
    if (a >= 224 && a <= 239) return true; // multicast 224/4
    if (a >= 240) return true; // reserved 240/4
    return false;
  }

  private void validateKey(String key, String name) {
    if (isBlank(key)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push key: " + name);
    }
    if (key.trim().length() > MAX_KEY_LENGTH) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push key: " + name);
    }
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }

  private static boolean notBlank(String value) {
    return value != null && !value.isBlank();
  }
}
