package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class PointsRankRule implements AchievementRule {

  @Override
  public String type() {
    return "POINTS_RANK";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    Integer rank = context.snapshot().pointsRankByUser().get(context.userId());
    if (rank == null || rank > config.intValue("rank")) {
      return false;
    }
    return context.snapshot().clusters().stream()
        .anyMatch(c -> c.ownerIds().contains(context.userId()));
  }
}
