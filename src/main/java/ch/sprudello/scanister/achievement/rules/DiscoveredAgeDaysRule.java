package ch.sprudello.scanister.achievement.rules;

import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Component;

@Component
public class DiscoveredAgeDaysRule implements AchievementRule {

  @Override
  public String type() {
    return "DISCOVERED_AGE_DAYS";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    int days = config.intValue("days");
    return context.userFinds().stream()
        .filter(f -> f.effectiveFoundAt() != null)
        .anyMatch(f -> {
          GroupSnapshot.Cluster cluster = context.snapshot().clustersById().get(f.canonicalId());
          return cluster != null
              && cluster.discoveredAt() != null
              && !f.effectiveFoundAt().isBefore(cluster.discoveredAt().plus(days, ChronoUnit.DAYS));
        });
  }
}
