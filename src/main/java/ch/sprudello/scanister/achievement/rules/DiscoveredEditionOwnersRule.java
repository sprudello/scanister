package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class DiscoveredEditionOwnersRule implements AchievementRule {

  @Override
  public String type() {
    return "DISCOVERED_EDITION_OWNERS";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    return current(context) >= config.intValue("target");
  }

  @Override
  public RuleProgress progress(RuleContext context, RuleConfig config) {
    return new RuleProgress(current(context), config.intValue("target"));
  }

  private int current(RuleContext context) {
    return context.snapshot().clusters().stream()
        .filter(c -> context.userId().equals(c.discovererId()))
        .mapToInt(c -> c.ownerIds().size())
        .max()
        .orElse(0);
  }
}
