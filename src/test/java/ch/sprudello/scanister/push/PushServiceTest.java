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
import ch.sprudello.scanister.auth.MutableClock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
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
  private MutableClock clock;
  private PushService service;

  @BeforeEach
  void setUp() {
    props = new PushProperties();
    props.setVapidPublicKey("pub-key");
    props.setVapidPrivateKey("priv-key");
    props.setVapidSubject("mailto:test@example.com");
    repository = mock(PushSubscriptionRepository.class);
    when(repository.upsertIfAllowed(org.mockito.ArgumentMatchers.any())).thenReturn(1);
    transport = new FakeTransport();
    clock = new MutableClock(NOW);
    service = new PushService(props, repository, transport, clock);
  }

  private static ApiException catchApi(
      org.assertj.core.api.ThrowableAssert.ThrowingCallable action) {
    return (ApiException) org.assertj.core.api.Assertions.catchThrowable(action);
  }

  private PushSubscriptionRepository.PushSubscription existingSub(
      String userId, String endpoint, String p256dh, String auth) {
    return new PushSubscriptionRepository.PushSubscription(
        "existing-id", userId, endpoint, p256dh, auth, 0, null, null, NOW);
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
  void isConfiguredReturnsFalseWhenPublicKeyWhitespaceOnly() {
    props.setVapidPublicKey("   ");
    assertThat(service.isConfigured()).isFalse();
  }

  @Test
  void subscribeRejectsUserinfoEndpoint() {
    ApiException ex =
        catchApi(
            () -> service.subscribe(ALICE, "https://user:pass@push.example.com/sub", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeRejectsLocalhostEndpoints() {
    for (String endpoint : List.of("https://localhost/sub", "https://foo.localhost/sub")) {
      ApiException ex = catchApi(() -> service.subscribe(ALICE, endpoint, "k", "a"));
      assertThat(ex.getStatus().value()).isEqualTo(400);
      assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
    }
  }

  @Test
  void subscribeRejectsPrivateIpLiteralEndpoints() {
    for (String endpoint :
        List.of(
            "https://127.0.0.1/sub",
            "https://10.0.0.1/sub",
            "https://192.168.1.1/sub",
            "https://169.254.1.1/sub",
            "https://172.16.0.1/sub",
            "https://[::1]/sub",
            "https://[fe80::1]/sub",
            "https://[fc00::1]/sub",
            "https://0.0.0.0/sub",
            "https://100.64.0.1/sub",
            "https://192.0.2.1/sub",
            "https://198.18.0.1/sub",
            "https://203.0.113.1/sub",
            "https://240.0.0.1/sub",
            "https://192.0.0.1/sub",
            "https://192.88.99.1/sub",
            "https://198.51.100.1/sub",
            "https://224.0.0.1/sub",
            "https://[::ffff:10.0.0.1]/sub",
            "https://[::ffff:100.64.0.1]/sub",
            "https://[::127.0.0.1]/sub",
            "https://[64:ff9b::127.0.0.1]/sub",
            "https://[2002:7f00:1::]/sub",
            "https://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/sub",
            "https://[2001:db8::1]/sub")) {
      ApiException ex = catchApi(() -> service.subscribe(ALICE, endpoint, "k", "a"));
      assertThat(ex.getStatus().value()).isEqualTo(400);
      assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
    }
  }

  @Test
  void subscribeRejectsTrailingDotLocalhostAndNumericLiterals() {
    for (String endpoint :
        List.of(
            "https://localhost./sub",
            "https://foo.localhost./sub",
            "https://127.0.0.1./sub",
            "https://10.0.0.1./sub")) {
      ApiException ex = catchApi(() -> service.subscribe(ALICE, endpoint, "k", "a"));
      assertThat(ex.getStatus().value()).isEqualTo(400);
      assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
    }
  }

  @Test
  void subscribeAcceptsPublicIpv6Literal() {
    service.subscribe(ALICE, "https://[2606:4700:4700::1111]/sub", "k", "a");
    verify(repository).upsertIfAllowed(org.mockito.ArgumentMatchers.any());
  }

  @Test
  void subscribeRejectsNonDefaultPort() {
    ApiException ex =
        catchApi(() -> service.subscribe(ALICE, "https://push.example.com:8443/sub", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(400);
    assertThat(ex.getCode()).isEqualTo("VALIDATION_ERROR");
  }

  @Test
  void subscribeAcceptsExplicit443PortAndPublicHostname() {
    service.subscribe(ALICE, "https://push.example.com:443/sub/1", "k", "a");
    verify(repository).upsertIfAllowed(org.mockito.ArgumentMatchers.any());
  }

  @Test
  void subscribeRejectsWhenCapReachedForNewEndpoint() {
    when(repository.countByUserId(ALICE.id())).thenReturn(20);
    ApiException ex =
        catchApi(() -> service.subscribe(ALICE, "https://push.example.com/new", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(409);
    assertThat(ex.getCode()).isEqualTo("PUSH_SUBSCRIPTION_LIMIT_REACHED");
    org.mockito.Mockito.verify(repository, org.mockito.Mockito.never())
        .upsertIfAllowed(org.mockito.ArgumentMatchers.any());
  }

  @Test
  void subscribeSameUserUpdateAllowedAtCap() {
    when(repository.findByEndpoint("https://push.example.com/sub"))
        .thenReturn(
            Optional.of(existingSub(ALICE.id(), "https://push.example.com/sub", "old-k", "old-a")));
    when(repository.countByUserId(ALICE.id())).thenReturn(20);
    service.subscribe(ALICE, "https://push.example.com/sub", "new-k", "new-a");
    verify(repository).upsertIfAllowed(org.mockito.ArgumentMatchers.any());
  }

  @Test
  void subscribeCrossUserDifferentKeysConflictsAndLeavesRowUntouched() {
    when(repository.findByEndpoint("https://push.example.com/sub"))
        .thenReturn(
            Optional.of(existingSub("bob-id", "https://push.example.com/sub", "bob-k", "bob-a")));
    ApiException ex =
        catchApi(
            () -> service.subscribe(ALICE, "https://push.example.com/sub", "alice-k", "alice-a"));
    assertThat(ex.getStatus().value()).isEqualTo(409);
    assertThat(ex.getCode()).isEqualTo("PUSH_SUBSCRIPTION_CONFLICT");
    org.mockito.Mockito.verify(repository, org.mockito.Mockito.never())
        .upsertIfAllowed(org.mockito.ArgumentMatchers.any());
  }

  @Test
  void subscribeCrossUserSameKeysReassigns() {
    when(repository.findByEndpoint("https://push.example.com/sub"))
        .thenReturn(
            Optional.of(
                existingSub("bob-id", "https://push.example.com/sub", "shared-k", "shared-a")));
    service.subscribe(ALICE, "https://push.example.com/sub", "shared-k", "shared-a");
    verify(repository).upsertIfAllowed(org.mockito.ArgumentMatchers.any());
  }

  @Test
  void subscribeConflictsWhenConditionalUpsertAffectsZeroRows() {
    // Pre-check sees no existing row, but the conditional upsert is the
    // authoritative guard: 0 rows means another user with different keys
    // now owns the endpoint, so the row must be left untouched.
    when(repository.upsertIfAllowed(org.mockito.ArgumentMatchers.any())).thenReturn(0);
    ApiException ex =
        catchApi(() -> service.subscribe(ALICE, "https://push.example.com/sub", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(409);
    assertThat(ex.getCode()).isEqualTo("PUSH_SUBSCRIPTION_CONFLICT");
  }

  @Test
  void sendTestRateLimitsAfterFiveAttemptsAndResetsAfterWindow() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub));
    transport.result = new PushTransport.DeliveryResult(201);
    for (int i = 0; i < 5; i++) {
      assertThat(service.sendTest(ALICE).delivered()).isEqualTo(1);
    }
    ApiException ex = catchApi(() -> service.sendTest(ALICE));
    assertThat(ex.getStatus().value()).isEqualTo(429);
    assertThat(ex.getCode()).isEqualTo("RATE_LIMITED");
    clock.advance(Duration.ofSeconds(60));
    assertThat(service.sendTest(ALICE).delivered()).isEqualTo(1);
  }

  @Test
  void sendTestRateLimitResetsWhenClockMovesBackwards() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub));
    transport.result = new PushTransport.DeliveryResult(201);
    for (int i = 0; i < 5; i++) {
      assertThat(service.sendTest(ALICE).delivered()).isEqualTo(1);
    }
    ApiException ex = catchApi(() -> service.sendTest(ALICE));
    assertThat(ex.getStatus().value()).isEqualTo(429);
    // Clock moves backwards before the window start: the window resets.
    clock.set(NOW.minusSeconds(30));
    assertThat(service.sendTest(ALICE).delivered()).isEqualTo(1);
  }

  @Test
  void sendTestRateLimitIsPerUser() {
    AuthUser bob = new AuthUser("bob-id", "Bob", "MEMBER");
    PushSubscriptionRepository.PushSubscription aliceSub =
        new PushSubscriptionRepository.PushSubscription(
            "alice-sub",
            ALICE.id(),
            "https://push.example.com/alice",
            "k",
            "a",
            0,
            null,
            null,
            NOW);
    PushSubscriptionRepository.PushSubscription bobSub =
        new PushSubscriptionRepository.PushSubscription(
            "bob-sub", bob.id(), "https://push.example.com/bob", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(aliceSub));
    when(repository.findActiveByUserId(bob.id())).thenReturn(List.of(bobSub));
    transport.result = new PushTransport.DeliveryResult(201);
    for (int i = 0; i < 5; i++) {
      assertThat(service.sendTest(ALICE).delivered()).isEqualTo(1);
    }
    ApiException ex = catchApi(() -> service.sendTest(ALICE));
    assertThat(ex.getStatus().value()).isEqualTo(429);
    assertThat(service.sendTest(bob).delivered()).isEqualTo(1);
  }

  @Test
  void sendTestIsolatesThrowingTransportPerSubscription() {
    var sub1 =
        new PushSubscriptionRepository.PushSubscription(
            "sub-1", ALICE.id(), "https://push.example.com/1", "k", "a", 0, null, null, NOW);
    var sub2 =
        new PushSubscriptionRepository.PushSubscription(
            "sub-2", ALICE.id(), "https://push.example.com/2", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub1, sub2));
    transport.throwForEndpoints = Set.of("https://push.example.com/1");
    transport.result = new PushTransport.DeliveryResult(201);
    PushService.TestSendResult result = service.sendTest(ALICE);
    assertThat(result.delivered()).isEqualTo(1);
    assertThat(result.failed()).isEqualTo(1);
    verify(repository).incrementFailure("sub-1");
    verify(repository).updateSuccess(eq("sub-2"), eq(NOW));
  }

  @Test
  void sendTestIsolatesBookkeepingFailurePerSubscription() {
    var sub1 =
        new PushSubscriptionRepository.PushSubscription(
            "sub-1", ALICE.id(), "https://push.example.com/1", "k", "a", 0, null, null, NOW);
    var sub2 =
        new PushSubscriptionRepository.PushSubscription(
            "sub-2", ALICE.id(), "https://push.example.com/2", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub1, sub2));
    transport.result = new PushTransport.DeliveryResult(201);
    // Bookkeeping for the first subscription throws, including the fallback failure increment.
    org.mockito.Mockito.doThrow(new IllegalStateException("bookkeeping boom"))
        .when(repository)
        .updateSuccess(eq("sub-1"), eq(NOW));
    org.mockito.Mockito.doThrow(new IllegalStateException("fallback boom"))
        .when(repository)
        .incrementFailure("sub-1");
    PushService.TestSendResult result = service.sendTest(ALICE);
    assertThat(result.delivered()).isEqualTo(1);
    assertThat(result.failed()).isEqualTo(1);
    verify(repository).updateSuccess(eq("sub-2"), eq(NOW));
  }

  @Test
  void sendTestStopsAfterDeadlineWithoutTouchingRemaining() {
    var sub1 =
        new PushSubscriptionRepository.PushSubscription(
            "sub-1", ALICE.id(), "https://push.example.com/1", "k", "a", 0, null, null, NOW);
    var sub2 =
        new PushSubscriptionRepository.PushSubscription(
            "sub-2", ALICE.id(), "https://push.example.com/2", "k", "a", 0, null, null, NOW);
    when(repository.findActiveByUserId(ALICE.id())).thenReturn(List.of(sub1, sub2));
    transport.result = new PushTransport.DeliveryResult(201);
    transport.onSend = () -> clock.advance(Duration.ofSeconds(21));
    PushService.TestSendResult result = service.sendTest(ALICE);
    assertThat(result.delivered()).isEqualTo(1);
    assertThat(result.failed()).isEqualTo(0);
    org.mockito.Mockito.verify(repository, org.mockito.Mockito.never()).incrementFailure("sub-2");
    org.mockito.Mockito.verify(repository, org.mockito.Mockito.never())
        .updateSuccess(eq("sub-2"), org.mockito.ArgumentMatchers.any());
  }

  @Test
  void subscribeCallsRepositoryUpsert() {
    service.subscribe(ALICE, "https://push.example.com/sub", "p256dh-key", "auth-secret");

    ArgumentCaptor<PushSubscriptionRepository.PushSubscription> captor =
        ArgumentCaptor.forClass(PushSubscriptionRepository.PushSubscription.class);
    verify(repository).upsertIfAllowed(captor.capture());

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
  void subscribeThrowsNotConfiguredWhenKeysBlank() {
    props.setVapidPrivateKey("");
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.subscribe(ALICE, "https://push.example.com/sub", "k", "a"));
    assertThat(ex.getStatus().value()).isEqualTo(503);
    assertThat(ex.getCode()).isEqualTo("PUSH_NOT_CONFIGURED");
  }

  @Test
  void sendTestThrowsNotConfiguredWhenKeysBlank() {
    props.setVapidPublicKey("");
    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(() -> service.sendTest(ALICE));
    assertThat(ex.getStatus().value()).isEqualTo(503);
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
    assertThat(transport.lastPayload)
        .isEqualTo(
            "{\"type\":\"test\",\"title\":\"Scanister\",\"body\":\"Test notification\","
                + "\"tag\":\"scanister-test\",\"url\":\"/\"}");
  }

  @Test
  void unsubscribeByIdDeletesOwnSubscription() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", ALICE.id(), "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findById("sub-id")).thenReturn(java.util.Optional.of(sub));
    when(repository.deleteByIdAndUserId("sub-id", ALICE.id())).thenReturn(1);

    service.unsubscribeById(ALICE, "sub-id");

    verify(repository).deleteByIdAndUserId("sub-id", ALICE.id());
  }

  @Test
  void unsubscribeByIdThrowsNotFoundWhenMissing() {
    when(repository.findById("missing")).thenReturn(java.util.Optional.empty());

    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.unsubscribeById(ALICE, "missing"));
    assertThat(ex.getStatus().value()).isEqualTo(404);
    assertThat(ex.getCode()).isEqualTo("PUSH_SUBSCRIPTION_NOT_FOUND");
  }

  @Test
  void unsubscribeByIdThrowsNotFoundForAnotherUsersSubscription() {
    PushSubscriptionRepository.PushSubscription sub =
        new PushSubscriptionRepository.PushSubscription(
            "sub-id", "bob-id", "https://push.example.com/sub", "k", "a", 0, null, null, NOW);
    when(repository.findById("sub-id")).thenReturn(java.util.Optional.of(sub));

    ApiException ex =
        (ApiException)
            org.assertj.core.api.Assertions.catchThrowable(
                () -> service.unsubscribeById(ALICE, "sub-id"));
    assertThat(ex.getStatus().value()).isEqualTo(404);
    assertThat(ex.getCode()).isEqualTo("PUSH_SUBSCRIPTION_NOT_FOUND");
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
    Set<String> throwForEndpoints = Set.of();
    Runnable onSend;

    @Override
    public DeliveryResult send(String endpoint, String p256dh, String auth, String payload) {
      this.lastEndpoint = endpoint;
      this.lastP256dh = p256dh;
      this.lastAuth = auth;
      this.lastPayload = payload;
      if (throwForEndpoints.contains(endpoint)) {
        throw new RuntimeException("transport boom");
      }
      if (onSend != null) {
        onSend.run();
      }
      return result;
    }
  }
}
