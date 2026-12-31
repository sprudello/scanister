package ch.sprudello.scanister.feed;

import ch.sprudello.scanister.achievement.AchievementEarnedHook;
import ch.sprudello.scanister.achievement.EarnedAchievement;
import com.webauthn4j.converter.util.ObjectConverter;
import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Writes an ACHIEVEMENT feed event per newly earned achievement. Plain {@link JdbcTemplate} work
 * joining the caller's transaction; deliberately not {@code @Transactional} and no external I/O.
 */
@Component
public class FeedAchievementHook implements AchievementEarnedHook {

  private final JdbcTemplate jdbcTemplate;
  private final FeedRepository feedRepository;
  private final Clock clock;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public FeedAchievementHook(
      JdbcTemplate jdbcTemplate, FeedRepository feedRepository, Clock clock) {
    this.jdbcTemplate = jdbcTemplate;
    this.feedRepository = feedRepository;
    this.clock = clock;
  }

  @Override
  public void onAchievementsEarned(String userId, List<EarnedAchievement> newlyEarned) {
    String[] actor = loadActor(userId);
    String actorName = actor[0];
    String actorUserId = actor[1];
    for (EarnedAchievement earned : newlyEarned) {
      String[] definition = loadDefinition(earned.code());
      String name = definition != null ? definition[0] : earned.name();
      String tier = definition != null ? definition[1] : earned.tier();
      String icon = definition != null ? definition[2] : null;
      Map<String, Object> meta = new LinkedHashMap<>();
      meta.put("code", earned.code());
      meta.put("name", name);
      meta.put("tier", tier);
      meta.put("icon", icon);
      String eventId = UUID.randomUUID().toString();
      feedRepository.insert(
          new FeedEvent(
              eventId,
              "ACHIEVEMENT",
              actorUserId,
              actorName,
              null,
              null,
              objectConverter.getJsonMapper().writeValueAsString(meta),
              clock.instant()));
      feedRepository.updateTriggerEventId(userId, earned.code(), eventId);
    }
  }

  /**
   * Returns {@code [actorName, actorUserIdOrNull]}; deleted or missing users are former members.
   */
  private String[] loadActor(String userId) {
    String[] result =
        jdbcTemplate.query(
            "SELECT display_name, deleted_at FROM users WHERE id = ?",
            rs -> rs.next() ? new String[] {rs.getString(1), rs.getString(2)} : null,
            userId);
    if (result == null || result[1] != null) {
      return new String[] {"Former member", null};
    }
    return new String[] {result[0] != null ? result[0] : "Former member", userId};
  }

  /** Returns {@code [name, tier, icon]} or null when the achievement row is missing. */
  private String[] loadDefinition(String code) {
    return jdbcTemplate.query(
        "SELECT name, tier, icon FROM achievements WHERE code = ?",
        rs -> rs.next() ? new String[] {rs.getString(1), rs.getString(2), rs.getString(3)} : null,
        code);
  }
}
