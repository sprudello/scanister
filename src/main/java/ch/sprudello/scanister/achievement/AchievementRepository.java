package ch.sprudello.scanister.achievement;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Repository
public class AchievementRepository {

  private static final TypeReference<Map<String, Object>> RULE_CONFIG_TYPE =
      new TypeReference<>() {};

  private final JdbcTemplate jdbcTemplate;
  private final ObjectMapper objectMapper = new ObjectMapper();

  public AchievementRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public void upsert(AchievementDefinition def) {
    jdbcTemplate.update(
        "INSERT INTO achievements"
            + " (code, name, description, icon, tier, secret, rule_type, rule_config, active,"
            + " sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            + " ON CONFLICT(code) DO UPDATE SET name = excluded.name,"
            + " description = excluded.description, icon = excluded.icon, tier = excluded.tier,"
            + " secret = excluded.secret, rule_type = excluded.rule_type,"
            + " rule_config = excluded.rule_config, active = excluded.active,"
            + " sort_order = excluded.sort_order",
        def.code(),
        def.name(),
        def.description(),
        def.icon(),
        def.tier(),
        def.secret() ? 1 : 0,
        def.ruleType(),
        toJson(def.ruleConfig()),
        def.active() ? 1 : 0,
        def.sortOrder());
  }

  @Transactional
  public void upsertAll(List<AchievementDefinition> defs) {
    for (AchievementDefinition def : defs) {
      upsert(def);
    }
  }

  public List<AchievementDefinition> findActive() {
    return jdbcTemplate.query(
        "SELECT code, name, description, icon, tier, secret, rule_type, rule_config, active,"
            + " sort_order FROM achievements WHERE active = 1 ORDER BY sort_order ASC, code ASC",
        new RowMapper<>() {
          @Override
          public AchievementDefinition mapRow(ResultSet rs, int rowNum) throws SQLException {
            return new AchievementDefinition(
                rs.getString("code"),
                rs.getString("name"),
                rs.getString("description"),
                rs.getString("icon"),
                rs.getString("tier"),
                rs.getInt("secret") == 1,
                rs.getString("rule_type"),
                fromJson(rs.getString("rule_config")),
                rs.getInt("active") == 1,
                rs.getInt("sort_order"));
          }
        });
  }

  public Map<String, Instant> findEarnedByUser(String userId) {
    Map<String, Instant> earned = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT achievement_code, earned_at FROM user_achievements WHERE user_id = ?",
        (ResultSet rs, int rowNum) -> {
          earned.put(rs.getString("achievement_code"), Instant.parse(rs.getString("earned_at")));
          return null;
        },
        userId);
    return earned;
  }

  public Map<String, java.util.Set<String>> findEarnedCodesByAllUsers() {
    Map<String, java.util.Set<String>> earnedByUser = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT user_id, achievement_code FROM user_achievements",
        (ResultSet rs, int rowNum) -> {
          earnedByUser
              .computeIfAbsent(rs.getString("user_id"), k -> new java.util.LinkedHashSet<>())
              .add(rs.getString("achievement_code"));
          return null;
        });
    return earnedByUser;
  }

  public boolean insertEarnedIfAbsent(String userId, String code, Instant earnedAt) {
    return jdbcTemplate.update(
            "INSERT INTO user_achievements"
                + " (user_id, achievement_code, earned_at, trigger_event_id) VALUES (?, ?, ?, NULL)"
                + " ON CONFLICT(user_id, achievement_code) DO NOTHING",
            userId,
            code,
            Timestamps.format(earnedAt))
        == 1;
  }

  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM user_achievements WHERE user_id = ?", userId);
  }

  private String toJson(Map<String, Object> ruleConfig) {
    try {
      return objectMapper.writeValueAsString(ruleConfig);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot serialize achievement rule_config", e);
    }
  }

  private Map<String, Object> fromJson(String json) {
    try {
      return objectMapper.readValue(json, RULE_CONFIG_TYPE);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot parse achievement rule_config", e);
    }
  }
}
