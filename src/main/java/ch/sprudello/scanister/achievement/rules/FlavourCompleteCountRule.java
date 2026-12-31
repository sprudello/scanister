package ch.sprudello.scanister.achievement.rules;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

@Component
public class FlavourCompleteCountRule implements AchievementRule {

  @Override
  public String type() {
    return "FLAVOUR_COMPLETE_COUNT";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    return count(context, config.intValue("minEditions")) >= config.intValue("target");
  }

  @Override
  public RuleProgress progress(RuleContext context, RuleConfig config) {
    return new RuleProgress(
        count(context, config.intValue("minEditions")), config.intValue("target"));
  }

  private int count(RuleContext context, int minEditions) {
    Map<String, List<GroupSnapshot.Cluster>> byFlavour =
        context.snapshot().clusters().stream()
            .collect(Collectors.groupingBy(GroupSnapshot.Cluster::flavourId));
    int completed = 0;
    for (List<GroupSnapshot.Cluster> clusters : byFlavour.values()) {
      if (clusters.size() >= minEditions
          && clusters.stream().allMatch(c -> c.ownerIds().contains(context.userId()))) {
        completed++;
      }
    }
    return completed;
  }
}
