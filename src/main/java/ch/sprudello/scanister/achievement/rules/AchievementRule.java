package ch.sprudello.scanister.achievement.rules;

public interface AchievementRule {
  String type();

  boolean isEarned(RuleContext context, RuleConfig config);

  default RuleProgress progress(RuleContext context, RuleConfig config) {
    return null;
  }
}
