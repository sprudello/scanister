package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class FirstGroupFindRule implements AchievementRule {

  @Override
  public String type() {
    return "FIRST_GROUP_FIND";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    return context.userId().equals(context.snapshot().firstFindUserId());
  }
}
