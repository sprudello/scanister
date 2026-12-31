package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class CorrectionsMadeRule implements AchievementRule {

  @Override
  public String type() {
    return "CORRECTIONS_MADE";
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
    return context.snapshot().correctionsMadeByUser().getOrDefault(context.userId(), 0);
  }
}
