package ch.sprudello.scanister.push;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class PushService {

  private static final Logger log = LoggerFactory.getLogger(PushService.class);
  private static final int MAX_ENDPOINT_LENGTH = 2048;
  private static final int MAX_KEY_LENGTH = 512;

  private final PushProperties props;
  private final PushSubscriptionRepository subscriptionRepository;
  private final PushTransport transport;
  private final Clock clock;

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

  public void subscribe(AuthUser user, String endpoint, String p256dh, String auth) {
    validateEndpoint(endpoint);
    validateKey(p256dh, "p256dh");
    validateKey(auth, "auth");

    Instant now = clock.instant();
    subscriptionRepository.upsert(
        new PushSubscriptionRepository.PushSubscription(
            UUID.randomUUID().toString(),
            user.id(),
            endpoint.trim(),
            p256dh.trim(),
            auth.trim(),
            0,
            null,
            null,
            now));
  }

  public boolean unsubscribe(AuthUser user, String endpoint) {
    if (isBlank(endpoint)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Push subscription endpoint is required");
    }
    return subscriptionRepository.deleteByEndpointAndUserId(endpoint.trim(), user.id()) > 0;
  }

  public record TestSendResult(int delivered, int failed, boolean configured) {}

  public TestSendResult sendTest(AuthUser user) {
    if (!isConfigured()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PUSH_NOT_CONFIGURED", "Push notifications are not configured");
    }

    List<PushSubscriptionRepository.PushSubscription> subscriptions =
        subscriptionRepository.findActiveByUserId(user.id());
    if (subscriptions.isEmpty()) {
      throw new ApiException(
          HttpStatus.NOT_FOUND, "NO_PUSH_SUBSCRIPTION", "No active push subscription");
    }

    String payload = "{\"type\":\"test\",\"title\":\"Scanister\",\"body\":\"Test notification\"}";
    Instant now = clock.instant();
    int delivered = 0;
    int failed = 0;

    for (PushSubscriptionRepository.PushSubscription sub : subscriptions) {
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
      if (!"https".equals(uri.getScheme()) || uri.getHost() == null) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
      }
    } catch (IllegalArgumentException e) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
    }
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
