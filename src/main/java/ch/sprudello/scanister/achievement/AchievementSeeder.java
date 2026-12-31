package ch.sprudello.scanister.achievement;

import ch.sprudello.scanister.achievement.rules.RuleEngine;
import java.io.InputStream;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Component
public class AchievementSeeder implements ApplicationRunner {

  private static final Logger LOG = LoggerFactory.getLogger(AchievementSeeder.class);

  private static final Set<String> VALID_TIERS = Set.of("BRONZE", "SILVER", "GOLD");

  private final AchievementRepository repository;
  private final RuleEngine ruleEngine;
  private final ObjectMapper objectMapper = new ObjectMapper();

  public AchievementSeeder(AchievementRepository repository, RuleEngine ruleEngine) {
    this.repository = repository;
    this.ruleEngine = ruleEngine;
  }

  @Override
  public void run(ApplicationArguments args) {
    List<AchievementDefinition> defs;
    try (InputStream input = new ClassPathResource("achievements.json").getInputStream()) {
      defs = objectMapper.readValue(input, new TypeReference<List<AchievementDefinition>>() {});
    } catch (Exception e) {
      throw new IllegalStateException("Cannot load achievements.json", e);
    }
    validate(defs);
    repository.upsertAll(defs);
    LOG.info("Seeded {} achievement definitions", defs.size());
  }

  private void validate(List<AchievementDefinition> defs) {
    Set<String> seenCodes = new HashSet<>();
    for (int i = 0; i < defs.size(); i++) {
      AchievementDefinition def = defs.get(i);
      if (def == null) {
        throw invalid(i, null, "definition is null");
      }
      if (isBlank(def.code())) {
        throw invalid(i, def, "code must be non-blank");
      }
      if (!seenCodes.add(def.code())) {
        throw invalid(i, def, "duplicate code");
      }
      if (isBlank(def.name())) {
        throw invalid(i, def, "name must be non-blank");
      }
      if (isBlank(def.description())) {
        throw invalid(i, def, "description must be non-blank");
      }
      if (isBlank(def.icon())) {
        throw invalid(i, def, "icon must be non-blank");
      }
      if (def.tier() == null || !VALID_TIERS.contains(def.tier())) {
        throw invalid(i, def, "tier must be one of BRONZE, SILVER, GOLD");
      }
      if (isBlank(def.ruleType())) {
        throw invalid(i, def, "ruleType must be non-blank");
      }
      if (!ruleEngine.supportedTypes().contains(def.ruleType())) {
        throw invalid(i, def, "unsupported ruleType: " + def.ruleType());
      }
      if (def.ruleConfig() == null) {
        throw invalid(i, def, "ruleConfig must be non-null");
      }
      if (def.sortOrder() < 1) {
        throw invalid(i, def, "sortOrder must be >= 1");
      }
      // secret is a boolean in AchievementDefinition, so it is always a boolean value.
    }
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }

  private static IllegalStateException invalid(
      int index, AchievementDefinition def, String reason) {
    if (def != null && def.secret()) {
      return new IllegalStateException(
          "Invalid secret achievement definition at index " + index + ": " + reason);
    }
    String code = def == null || def.code() == null ? "null" : def.code();
    return new IllegalStateException(
        "Invalid achievement definition at index " + index + " (code=" + code + "): " + reason);
  }
}
