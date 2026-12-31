package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class DistinctOwnedBrandsRule implements AchievementRule {

  @Override
  public String type() {
    return "DISTINCT_OWNED_BRANDS";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    return count(context) >= config.intValue("target");
  }

  @Override
  public RuleProgress progress(RuleContext context, RuleConfig config) {
    return new RuleProgress(count(context), config.intValue("target"));
  }

  private int count(RuleContext context) {
    return (int)
        context.snapshot().clusters().stream()
            .filter(c -> c.ownerIds().contains(context.userId()))
            .map(c -> c.brandId())
            .distinct()
            .count();
  }
}
