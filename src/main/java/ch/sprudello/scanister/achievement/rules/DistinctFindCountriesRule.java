package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class DistinctFindCountriesRule implements AchievementRule {

  @Override
  public String type() {
    return "DISTINCT_FIND_COUNTRIES";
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
            .map(f -> f.placeCountry())
            .filter(c -> c != null && !c.isBlank())
            .distinct()
            .count();
  }
}
