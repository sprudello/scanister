package ch.sprudello.scanister.achievement.rules;

import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Component;

@Component
public class ExactTimeRule implements AchievementRule {

  @Override
  public String type() {
    return "EXACT_TIME";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    LocalTime target = LocalTime.parse(config.string("time"));
    return context.userFinds().stream()
        .filter(f -> f.effectiveFoundAt() != null)
        .anyMatch(f ->
            f.effectiveFoundAt()
                .atZone(context.zone())
                .toLocalTime()
                .truncatedTo(ChronoUnit.MINUTES)
                .equals(target));
  }
}
