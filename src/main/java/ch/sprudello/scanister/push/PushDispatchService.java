package ch.sprudello.scanister.push;

import ch.sprudello.scanister.push.NotificationPreferencesRepository.Recipient;
import ch.sprudello.scanister.push.PushSubscriptionRepository.PushSubscription;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class PushDispatchService {

  private static final Logger log = LoggerFactory.getLogger(PushDispatchService.class);

  private final PushService pushService;
  private final PushProperties props;
  private final NotificationPreferencesRepository preferencesRepository;
  private final PushSubscriptionRepository subscriptionRepository;
  private final PushTransport transport;
  private final Clock clock;

  public PushDispatchService(
      PushService pushService,
      PushProperties props,
      NotificationPreferencesRepository preferencesRepository,
      PushSubscriptionRepository subscriptionRepository,
      PushTransport transport,
      Clock clock) {
    this.pushService = pushService;
    this.props = props;
    this.preferencesRepository = preferencesRepository;
    this.subscriptionRepository = subscriptionRepository;
    this.transport = transport;
    this.clock = clock;
  }

  /**
   * Bundled digest dispatch after a committed mutation. Never throws: any failure is logged by
   * exception class only and must never break the request that triggered it. Runs without any
   * transaction or held connection — each repository call autocommits and releases.
   */
  public void dispatchPendingNotificationsSafely() {
    try {
      dispatchPendingNotifications();
    } catch (Throwable e) {
      log.warn("Push dispatch failed: {}", e.getClass().getName());
    }
  }

  /** Overall dispatch budget: stop sending remaining recipients/subscriptions once exceeded. */
  private static final Duration DISPATCH_DEADLINE = Duration.ofSeconds(20);

  private void dispatchPendingNotifications() {
    if (!pushService.isConfigured()) {
      return;
    }
    Instant now = clock.instant();
    Instant deadline = now.plus(DISPATCH_DEADLINE);
    Duration cooldown = Duration.ofMinutes(props.getCooldownMinutes());
    // Rowid snapshot before any sends: events committed during sending have a higher rowid and
    // stay pending for the next dispatch, even when their created_at equals now.
    long cutoffRowId = preferencesRepository.maxFeedEventRowid();
    List<Recipient> recipients = preferencesRepository.findRecipients();
    if (recipients.isEmpty()) {
      return;
    }
    List<String> recipientIds = new ArrayList<>();
    for (Recipient recipient : recipients) {
      recipientIds.add(recipient.userId());
    }
    Map<String, List<PushSubscription>> subscriptionsByUser =
        preferencesRepository.findActiveSubscriptionsByUserIds(recipientIds);

    for (int i = 0; i < recipients.size(); i++) {
      if (clock.instant().isAfter(deadline)) {
        log.warn(
            "Push dispatch deadline exceeded; skipped {} remaining recipients",
            recipients.size() - i);
        break;
      }
      try {
        dispatchToRecipient(
            recipients.get(i), now, cooldown, cutoffRowId, deadline, subscriptionsByUser);
      } catch (RuntimeException e) {
        log.warn("Push dispatch failed for a recipient: {}", e.getClass().getName());
      }
    }
  }

  private void dispatchToRecipient(
      Recipient recipient,
      Instant now,
      Duration cooldown,
      long cutoffRowId,
      Instant deadline,
      Map<String, List<PushSubscription>> subscriptionsByUser) {
    Instant lastNotifiedAt = recipient.lastNotifiedAt();
    if (lastNotifiedAt != null && now.isBefore(lastNotifiedAt.plus(cooldown))) {
      return;
    }
    List<PushSubscription> subscriptions =
        subscriptionsByUser.getOrDefault(recipient.userId(), List.of());
    if (subscriptions.isEmpty()) {
      return;
    }
    Map<String, Integer> counts = preferencesRepository.countPendingByType(recipient, cutoffRowId);
    NotificationPreferences prefs = recipient.preferences();
    int discoveries = prefs.discoveries() ? count(counts, "DISCOVERY") : 0;
    int finds = prefs.finds() ? count(counts, "FIND") : 0;
    int achievements = prefs.achievements() ? count(counts, "ACHIEVEMENT") : 0;
    int ranking = prefs.ranking() ? count(counts, "FIRST_PLACE_TAKEOVER") : 0;
    if (discoveries == 0 && finds == 0 && achievements == 0 && ranking == 0) {
      return;
    }
    // Atomic claim before sending: only the first concurrent dispatch for this recipient
    // proceeds; the claim itself is the mark-on-attempt (even if every send then fails).
    if (preferencesRepository.claimDispatch(
            recipient.userId(), now, cutoffRowId, cooldown, recipient.lastNotifiedRowid())
        == 0) {
      return;
    }
    String payload =
        "{\"type\":\"digest\",\"title\":\"Scanister\",\"body\":\""
            + buildBody(discoveries, finds, achievements, ranking)
            + "\",\"tag\":\"scanister-digest\",\"url\":\"/feed\"}";
    for (int i = 0; i < subscriptions.size(); i++) {
      if (clock.instant().isAfter(deadline)) {
        log.warn(
            "Push dispatch deadline exceeded; skipped {} remaining subscriptions",
            subscriptions.size() - i);
        break;
      }
      PushSubscription subscription = subscriptions.get(i);
      try {
        PushTransport.DeliveryResult result =
            transport.send(
                subscription.endpoint(), subscription.p256dh(), subscription.auth(), payload);
        if (result.isSuccess()) {
          subscriptionRepository.updateSuccess(subscription.id(), now);
        } else if (result.isGone()) {
          subscriptionRepository.disable(subscription.id(), now);
        } else {
          subscriptionRepository.incrementFailure(subscription.id());
        }
      } catch (RuntimeException e) {
        log.warn("Push dispatch send failed: {}", e.getClass().getName());
        try {
          subscriptionRepository.incrementFailure(subscription.id());
        } catch (RuntimeException updateFailure) {
          log.warn(
              "Push dispatch failure bookkeeping failed: {}", updateFailure.getClass().getName());
        }
      }
    }
  }

  private static int count(Map<String, Integer> counts, String type) {
    Integer value = counts.get(type);
    return value == null ? 0 : value;
  }

  /**
   * Digest body in fixed category order, singular/plural labels, "A and B" / "A, B and C" joins.
   */
  static String buildBody(int discoveries, int finds, int achievements, int ranking) {
    List<String> parts = new ArrayList<>();
    if (discoveries > 0) {
      parts.add(discoveries == 1 ? "1 discovery" : discoveries + " discoveries");
    }
    if (finds > 0) {
      parts.add(finds == 1 ? "1 new find" : finds + " new finds");
    }
    if (achievements > 0) {
      parts.add(achievements == 1 ? "1 achievement" : achievements + " achievements");
    }
    if (ranking > 0) {
      parts.add(ranking == 1 ? "1 ranking change" : ranking + " ranking changes");
    }
    if (parts.size() <= 1) {
      return parts.isEmpty() ? "" : parts.get(0);
    }
    if (parts.size() == 2) {
      return parts.get(0) + " and " + parts.get(1);
    }
    StringBuilder joined = new StringBuilder();
    for (int i = 0; i < parts.size() - 1; i++) {
      if (i > 0) {
        joined.append(", ");
      }
      joined.append(parts.get(i));
    }
    joined.append(" and ").append(parts.get(parts.size() - 1));
    return joined.toString();
  }
}
