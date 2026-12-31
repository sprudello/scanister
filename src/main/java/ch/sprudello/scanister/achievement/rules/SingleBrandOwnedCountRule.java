package ch.sprudello.scanister.achievement.rules;

import java.util.HashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

@Component
public class SingleBrandOwnedCountRule implements AchievementRule {

  @Override
  public String type() {
    return "SINGLE_BRAND_OWNED_COUNT";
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
    Map<String, Integer> perBrand = new HashMap<>();
    for (var cluster : context.snapshot().clusters()) {
      if (cluster.ownerIds().contains(context.userId())) {
        perBrand.merge(cluster.brandId(), 1, Integer::sum);
      }
    }
    return perBrand.values().stream().mapToInt(Integer::intValue).max().orElse(0);
  }
}
