package ch.sprudello.scanister.achievement.rules;

import java.util.Map;
import org.springframework.stereotype.Component;

@Component
public class CreatedEditionCountRule implements AchievementRule {

  @Override
  public String type() {
    return "CREATED_EDITION_COUNT";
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
    Map<String, Integer> byUser = context.snapshot().createdEditionCountByUser();
    if (byUser.containsKey(context.userId())) {
      return byUser.get(context.userId());
    }
    return (int)
        context.snapshot().clusters().stream()
            .filter(c -> c.createdByUserIds().contains(context.userId()))
            .count();
  }
}
