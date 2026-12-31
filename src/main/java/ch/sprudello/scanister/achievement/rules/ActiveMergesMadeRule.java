package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class ActiveMergesMadeRule implements AchievementRule {

  @Override
  public String type() {
    return "ACTIVE_MERGES_MADE";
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
    return context.snapshot().activeMergesByUser().getOrDefault(context.userId(), 0);
  }
}
