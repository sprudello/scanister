package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class EanContainsRule implements AchievementRule {

  @Override
  public String type() {
    return "EAN_CONTAINS";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    String digits = config.string("digits");
    return context.userFinds().stream()
        .anyMatch(f ->
            context.snapshot().clusterEanCodes(f.canonicalId()).stream()
                .anyMatch(code -> code.contains(digits)));
  }
}
