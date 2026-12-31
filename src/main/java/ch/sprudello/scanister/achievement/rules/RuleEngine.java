package ch.sprudello.scanister.achievement.rules;

import ch.sprudello.scanister.achievement.AchievementDefinition;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

@Component
public class RuleEngine {

  private final Map<String, AchievementRule> rulesByType;

  public RuleEngine(List<AchievementRule> rules) {
    Map<String, AchievementRule> byType = new LinkedHashMap<>();
    for (AchievementRule rule : rules) {
      if (byType.putIfAbsent(rule.type(), rule) != null) {
        throw new IllegalStateException("Duplicate achievement rule type: " + rule.type());
      }
    }
    this.rulesByType = Map.copyOf(byType);
  }

  public boolean isEarned(AchievementDefinition def, RuleContext context) {
    RuleConfig config = new RuleConfig(def.ruleConfig());
    Integer minActiveMembers = config.optionalInt("minActiveMembers");
    if (minActiveMembers != null && context.snapshot().activeMemberCount() < minActiveMembers) {
      return false;
    }
    AchievementRule rule = rulesByType.get(def.ruleType());
    if (rule == null) {
      return false;
    }
    return rule.isEarned(context, config);
  }

  public RuleProgress progress(AchievementDefinition def, RuleContext context) {
    RuleConfig config = new RuleConfig(def.ruleConfig());
    Integer minActiveMembers = config.optionalInt("minActiveMembers");
    if (minActiveMembers != null && context.snapshot().activeMemberCount() < minActiveMembers) {
      return null;
    }
    AchievementRule rule = rulesByType.get(def.ruleType());
    if (rule == null) {
      return null;
    }
    RuleProgress result = rule.progress(context, config);
    if (result == null || result.target() <= 0) {
      return null;
    }
    return result;
  }

  public Set<String> supportedTypes() {
    return Set.copyOf(rulesByType.keySet());
  }
}
