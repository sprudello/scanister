package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class FindsWithPlaceCountRule implements AchievementRule {

  @Override
  public String type() {
    return "FINDS_WITH_PLACE_COUNT";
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
        context.userFinds().stream()
            .filter(f -> f.placeText() != null && !f.placeText().isBlank())
            .count();
  }
}
