package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class EanMappingsAddedRule implements AchievementRule {

  @Override
  public String type() {
    return "EAN_MAPPINGS_ADDED";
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
    return context.snapshot().eanMappingsAddedByUser().getOrDefault(context.userId(), 0);
  }
}
