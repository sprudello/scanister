package ch.sprudello.scanister.achievement.rules;

import org.springframework.stereotype.Component;

@Component
public class ExtraPhotoOnOtherDiscoveryCountRule implements AchievementRule {

  @Override
  public String type() {
    return "EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    return count(context) >= config.intValue("target");
  }

  @Override
  public RuleProgress progress(RuleContext context, RuleConfig config) {
    return new RuleProgress(count(context), config.intValue("target"));
  }

  private int count(RuleContext context) {
    return (int)
        context.snapshot().activePhotos().stream()
            .filter(p -> context.userId().equals(p.userId()))
            .filter(p -> {
              GroupSnapshot.Cluster cluster =
                  context.snapshot().clustersById().get(p.canonicalId());
              return cluster != null
                  && cluster.discovererId() != null
                  && !cluster.discovererId().equals(context.userId());
            })
            .map(p -> p.canonicalId())
            .distinct()
            .count();
  }
}
