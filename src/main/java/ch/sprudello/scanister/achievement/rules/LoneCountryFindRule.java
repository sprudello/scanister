package ch.sprudello.scanister.achievement.rules;

import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

@Component
public class LoneCountryFindRule implements AchievementRule {

  @Override
  public String type() {
    return "LONE_COUNTRY_FIND";
  }

  @Override
  public boolean isEarned(RuleContext context, RuleConfig config) {
    if (context.snapshot().activeMemberCount() < config.intValue("minMembers")) {
      return false;
    }
    if (context.snapshot().distinctCountriesCount() < config.intValue("minCountries")) {
      return false;
    }
    Set<String> userCountries =
        context.userFinds().stream()
            .map(f -> f.placeCountry())
            .filter(c -> c != null && !c.isBlank())
            .collect(Collectors.toSet());
    for (String country : userCountries) {
      boolean otherMemberHasCountry =
          context.snapshot().activeFinds().stream()
              .filter(f -> !context.userId().equals(f.userId()))
              .anyMatch(f -> country.equals(f.placeCountry()));
      if (!otherMemberHasCountry) {
        return true;
      }
    }
    return false;
  }
}
