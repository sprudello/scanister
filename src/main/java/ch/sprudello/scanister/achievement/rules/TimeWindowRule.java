package ch.sprudello.scanister.achievement.rules;

import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import org.springframework.stereotype.Component;

@Component
public class TimeWindowRule implements AchievementRule {

  @Override
  public String type() {
    return "TIME_WINDOW";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    boolean hasDate = config.has("month");
    boolean hasTime = config.has("startTime");
    if (!hasDate && !hasTime) {
      return false;
    }
    return context.userFinds().stream()
        .filter(f -> f.effectiveFoundAt() != null)
        .anyMatch(
            f -> matches(f.effectiveFoundAt().atZone(context.zone()), config, hasDate, hasTime));
  }

  private boolean matches(
      java.time.ZonedDateTime local, RuleConfig config, boolean hasDate, boolean hasTime) {
    if (hasDate) {
      if (local.getMonthValue() != config.intValue("month")
          || local.getDayOfMonth() != config.intValue("day")) {
        return false;
      }
    }
    if (hasTime) {
      java.time.LocalTime findMinute = local.toLocalTime().truncatedTo(ChronoUnit.MINUTES);
      LocalTime start = LocalTime.parse(config.string("startTime"));
      LocalTime end = LocalTime.parse(config.string("endTime"));
      if (findMinute.isBefore(start) || findMinute.isAfter(end)) {
        return false;
      }
    }
    return true;
  }
}
