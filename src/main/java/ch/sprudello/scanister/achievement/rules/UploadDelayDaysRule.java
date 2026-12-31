package ch.sprudello.scanister.achievement.rules;

import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Component;

@Component
public class UploadDelayDaysRule implements AchievementRule {

  @Override
  public String type() {
    return "UPLOAD_DELAY_DAYS";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    int days = config.intValue("days");
    return context.userFinds().stream()
        .filter(f -> f.effectiveFoundAt() != null && f.receivedAt() != null)
        .anyMatch(f -> !f.receivedAt().isBefore(f.effectiveFoundAt().plus(days, ChronoUnit.DAYS)));
  }
}
