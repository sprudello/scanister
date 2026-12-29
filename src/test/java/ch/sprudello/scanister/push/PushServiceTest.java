package ch.sprudello.scanister.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Unit tests for PushService without Spring context. */
class PushServiceTest {

  private static final Instant NOW = Instant.parse("2026-01-01T10:00:00Z");
  private static final AuthUser ALICE = new AuthUser("alice-id", "Alice", "ADMIN");

  private PushProperties props;
  private PushSubscriptionRepository repository;
  private FakeTransport transport;
  private Clock clock;
  private PushService service;

  @BeforeEach
  void setUp() {
    props = new PushProperties();
    props.setVapidPublicKey("pub-key");
    props.setVapidPrivateKey("priv-key");
    props.setVapidSubject("mailto:test@example.com");
    repository = mock(PushSubscriptionRepository.class);
    transport = new FakeTransport();
    clock = new FixedClock(NOW);
    service = new PushService(props, repository, transport, clock);
  }

  @Test
  void isConfiguredReturnsTrueWhenBothKeysPresent() {
    assertThat(service.isConfigured()).isTrue();
  }

  @Test
  void isConfiguredReturnsFalseWhenPublicKeyBlank() {
    props.setVapidPublicKey("");
    assertThat(service.isConfigured()).isFalse();
  }

  @Test
  void isConfiguredReturnsFalseWhenPrivateKeyBlank() {
    props.setVapidPrivateKey("");
    assertThat(service.isConfigured()).isFalse();
  }

  @Test
  void isConfiguredReturnsFalseWhenBothKeysNull() {
    props.setVapidPublicKey(null);
    props.setVapidPrivateKey(null);
    assertThat(service.isConfigured()).isFalse();
  }

  @Test
  void subscribeRejectsHttpEndpoint() {
    assertThatThrownBy(() -> service.subscribe(ALICE, "http://insecure.example.com/x", "k", "a"))
        .isInstanceOf(ApiException.class)
        .hasMessageContaining("Invalid push subscription endpoint");

    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, "http://insecure.example.com/x", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeRejectsNonUrlEndpoint() {
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, "not-a-url", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeRejectsBlankEndpoint() {
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, "", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeRejectsBlankP256dhKey() {
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, "https://push.example.com/sub", "", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeRejectsBlankAuthKey() {
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, "https://push.example.com/sub", "k", ""));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeRejectsTooLongEndpoint() {
    String longEndpoint = "https://push.example.com/" + "x".repeat(2100);
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, longEndpoint, "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeRejectsTooLongKey() {
    String longKey = "x".repeat(600);
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, "https://push.example.com/sub", longKey, "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeCallsRepositoryUpsert() {
    service.subscribe(ALICE, "https://push.example.com/sub", "p256dh-key", "auth-secret");

    ArgumentCaptor<PushSubscriptionRepository.PushSubscription> captor =
        ArgumentCaptor.forClass(PushSubscriptionRepository.PushSubscription.class);
    verify(repository).upsert(captor.capture());

    PushSubscriptionRepository.PushSubscription saved = captor.getValue();
    assertThat(saved.userId()).isEqualTo(ALICE.id());
    assertThat(saved.endpoint()).isEqualTo("https://push.example.com/sub");
    assertThat(saved.p256dh()).isEqualTo("p256dh-key");
    assertThat(saved.auth()).isEqualTo("auth-secret");
    assertThat(saved.failureCount()).isEqualTo(0);
    assertThat(saved.disabledAt()).isNull();
    assertThat(saved.lastSuccessAt()).isNull();
    assertThat(saved.createdAt()).isEqualTo(NOW);
  }

  @Test
  void sendTestThrowsNotConfiguredWhenKeysBlank() {
    props.setVapidPublicKey("");
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(() -> service.sendTest(ALICE));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("PUSH_NOT_CONFIGURED");
  }

  @Test
  void sendTestThrowsNotFoundWhenNoSubscriptions() {
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of());

    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(() -> service.sendTest(ALICE));
    assertThat(ex.getStatus().value()).isEqualTo(404);
    assertThat(ex.getCode()).isEqualTo("NO_PUSH_SUBSCRIPTION");
  }

  @Test
  void sendTestUpdatesSuccessOnDelivery() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub));
    transport.result = new PushTransport.DeliveryResult(201);

    PushService.TestSendResult result = service.sendTest(ALICE);

    assertThat(result.delivered()).isEqualTo(1);
    assertThat(result.failed()).isEqualTo(0);
    assertThat(result.configured()).isTrue();
    verify(repository).updateSuccess(eq("sub-id"), eq(NOW));
  }

  @Test
  void sendTestDisablesOnGone() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub));
    transport.result = new PushTransport.DeliveryResult(410);

    PushService.TestSendResult result = service.sendTest(ALICE);

    assertThat(result.delivered()).isEqualTo(0);
    assertThat(result.failed()).isEqualTo(1);
    verify(repository).disable(eq("sub-id"), eq(NOW));
  }

  @Test
  void sendTestIncrementsFailureOnServerError() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub));
    transport.result = new PushTransport.DeliveryResult(500);

    PushService.TestSendResult result = service.sendTest(ALICE);

    assertThat(result.delivered()).isEqualTo(0);
    assertThat(result.failed()).isEqualTo(1);
    verify(repository).incrementFailure(eq("sub-id"));
  }

  @Test
  void sendTestHandles404AsGone() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub));
    transport.result = new PushTransport.DeliveryResult(404);

    PushService.TestSendResult result = service.sendTest(ALICE);

    assertThat(result.failed()).isEqualTo(1);
    verify(repository).disable(eq("sub-id"), eq(NOW));
  }

  @Test
  void sendTestPassesCorrectPayloadToTransport() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub));
    transport.result = new PushTransport.DeliveryResult(201);

    service.sendTest(ALICE);

    assertThat(transport.lastEndpoint).isEqualTo("https://push.example.com/sub");
    assertThat(transport.lastP256dh).isEqualTo("k");
    assertThat(transport.lastAuth).isEqualTo("a");
    assertThat(transport.lastPayload).contains("\"type\":\"test\"");
  }

  @Test
  void unsubscribeRejectsBlankEndpoint() {
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(() -> service.unsubscribe(ALICE, ""));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void unsubscribeCallsRepositoryDelete() {
    when(repository.deleteByEndpointAndUserId("https://push.example.com/sub", ALICE.id()))
        .thenReturn(1);

    boolean result = service.unsubscribe(ALICE, "https://push.example.com/sub");

    assertThat(result).isTrue();
    verify(repository).deleteByEndpointAndUserId("https://push.example.com/sub", ALICE.id());
  }

  @Test
  void unsubscribeReturnsFalseWhenNoRowDeleted() {
    when(repository.deleteByEndpointAndUserId(anyString(), anyString())).thenReturn(0);

    boolean result = service.unsubscribe(ALICE, "https://push.example.com/sub");

    assertThat(result).isFalse();
  }

  // --- Fakes ---

  private static class FakeTransport implements PushTransport {
    DeliveryResult result = new DeliveryResult(201);
    String lastEndpoint;
    String lastP256dh;
    String lastAuth;
    String lastPayload;

    @Override
    public DeliveryResult send(String endpoint, String p256dh, String auth, String payload) {
      this.lastEndpoint = endpoint;
      this.lastP256dh = p256dh;
      this.lastAuth = auth;
      this.lastPayload = payload;
      return result;
    }
  }

  private static class FixedClock extends Clock {
    private final Instant instant;

    FixedClock(Instant instant) {
      this.instant = instant;
    }

    @Override
    public Instant instant() {
      return instant;
    }

    @Override
    public ZoneId getZone() {
      return ZoneId.of("UTC");
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }
  }
}
