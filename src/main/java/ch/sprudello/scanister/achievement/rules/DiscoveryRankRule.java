package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class DiscoveryRankRule implements AchievementRule {

  @Override
  public String type() {
    return "DISCOVERY_RANK";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    Integer rank = context.snapshot().discoveryRankByUser().get(context.userId());
    if (rank == null || rank > config.intValue("rank")) {
      return false;
    }
    return context.snapshot().clusters().stream()
        .anyMatch(c -> context.userId().equals(c.discovererId()));
  }
}
