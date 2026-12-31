package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class FlavourMultiEanOwnedRule implements AchievementRule {

  @Override
  public String type() {
    return "FLAVOUR_MULTI_EAN_OWNED";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    int minEans = config.intValue("minEans");
    return context.snapshot().clusters().stream()
        .filter(c -> c.ownerIds().contains(context.userId()))
        .anyMatch(c -> c.flavourEanCodes().size() >= minEans);
  }
}
