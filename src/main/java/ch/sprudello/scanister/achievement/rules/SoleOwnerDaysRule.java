package ch.sprudello.scanister.achievement.rules;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import org.springframework.stereotype.Component;

@Component
public class SoleOwnerDaysRule implements AchievementRule {

  @Override
  public String type() {
    return "SOLE_OWNER_DAYS";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    int days = config.intValue("days");
    return context.snapshot().clusters().stream()
        .filter(c -> c.ownerIds().contains(context.userId()))
        .filter(c -> c.ownerIds().size() == 1)
        .anyMatch(c -> isSoleOwnerLongEnough(context, c, days));
  }

  private boolean isSoleOwnerLongEnough(
      RuleContext context, GroupSnapshot.Cluster cluster, int days) {
    Instant soleStart =
        context.userFinds().stream()
            .filter(f -> cluster.canonicalId().equals(f.canonicalId()))
            .map(f -> f.effectiveFoundAt())
            .filter(java.util.Objects::nonNull)
            .min(Comparator.naturalOrder())
            .orElse(null);
    if (soleStart == null) {
      return false;
    }
    for (GroupSnapshot.FindRow other : context.snapshot().allFindsOnActiveClusters()) {
      if (!cluster.canonicalId().equals(other.canonicalId())
          || context.userId().equals(other.userId())) {
        continue;
      }
      Instant inactiveAt = context.snapshot().memberInactiveAt(other.userId());
      if (inactiveAt == null) {
        return false;
      }
      if (other.effectiveFoundAt() != null && other.effectiveFoundAt().isAfter(soleStart)) {
        soleStart = other.effectiveFoundAt();
      }
      if (inactiveAt.isAfter(soleStart)) {
        soleStart = inactiveAt;
      }
    }
    return !context.now().isBefore(soleStart.plus(days, ChronoUnit.DAYS));
  }
}
