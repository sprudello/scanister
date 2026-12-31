package ch.sprudello.scanister.achievement.rules;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

@Component
public class FlavourCompleteRule implements AchievementRule {

  @Override
  public String type() {
    return "FLAVOUR_COMPLETE";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    int minEditions = config.intValue("minEditions");
    Map<String, List<GroupSnapshot.Cluster>> byFlavour =
        context.snapshot().clusters().stream()
            .collect(Collectors.groupingBy(GroupSnapshot.Cluster::flavourId));
    return byFlavour.values().stream()
        .anyMatch(clusters ->
            clusters.size() >= minEditions
                && clusters.stream().allMatch(c -> c.ownerIds().contains(context.userId())));
  }
}
