package ch.sprudello.scanister.achievement.rules;

import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Component;

@Component
public class OfflineDiscoveryWaitDaysRule implements AchievementRule {

  @Override
  public String type() {
    return "OFFLINE_DISCOVERY_WAIT_DAYS";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    int days = config.intValue("days");
    return context.snapshot().clusters().stream()
        .filter(c -> context.userId().equals(c.discovererId()))
        .filter(c -> c.discoveredAt() != null && c.discovererReceivedAt() != null)
        .anyMatch(
            c -> !c.discovererReceivedAt().isBefore(c.discoveredAt().plus(days, ChronoUnit.DAYS)));
  }
}
