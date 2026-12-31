package ch.sprudello.scanister.wrapped;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Plain-SQL data access for Wrapped computation (E8-S1). Raw rows are loaded here and clustered /
 * computed in {@link WrappedService}; no other repository is touched for Wrapped reads.
 */
@Repository
public class WrappedRepository {

  private final JdbcTemplate jdbcTemplate;

  public WrappedRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record FindRow(
      String id,
      String editionId,
      String userId,
      String photoId,
      Instant effectiveFoundAt,
      Instant receivedAt,
      String placeText,
      String placeCountry) {}

  public record EditionRow(
      String id,
      String flavourId,
      String editionType,
      String name,
      String mergedIntoId,
      Instant deletedAt) {}

  public record FlavourRow(String id, String brandId, String name, Instant deletedAt) {}

  public record BrandRow(String id, String name, Instant deletedAt) {}

  public record UserRow(
      String id, String role, Instant createdAt, Instant disabledAt, Instant deletedAt) {}

  public record EarnedRow(String code, String name, String tier, String icon, Instant earnedAt) {}

  private static final RowMapper<FindRow> FIND_MAPPER =
      (ResultSet rs, int rowNum) ->
          new FindRow(
              rs.getString("id"),
              rs.getString("edition_id"),
              rs.getString("user_id"),
              rs.getString("photo_id"),
              Timestamps.parse(rs.getString("effective_found_at")),
              Timestamps.parse(rs.getString("received_at")),
              rs.getString("place_text"),
              rs.getString("place_country"));

  private static final RowMapper<EditionRow> EDITION_MAPPER =
      (ResultSet rs, int rowNum) ->
          new EditionRow(
              rs.getString("id"),
              rs.getString("flavour_id"),
              rs.getString("edition_type"),
              rs.getString("name"),
              rs.getString("merged_into_id"),
              parseNullable(rs.getString("deleted_at")));

  private static final RowMapper<FlavourRow> FLAVOUR_MAPPER =
      (ResultSet rs, int rowNum) ->
          new FlavourRow(
              rs.getString("id"),
              rs.getString("brand_id"),
              rs.getString("name"),
              parseNullable(rs.getString("deleted_at")));

  private static final RowMapper<BrandRow> BRAND_MAPPER =
      (ResultSet rs, int rowNum) ->
          new BrandRow(
              rs.getString("id"), rs.getString("name"), parseNullable(rs.getString("deleted_at")));

  private static final RowMapper<UserRow> USER_MAPPER =
      (ResultSet rs, int rowNum) ->
          new UserRow(
              rs.getString("id"),
              rs.getString("role"),
              Timestamps.parse(rs.getString("created_at")),
              parseNullable(rs.getString("disabled_at")),
              parseNullable(rs.getString("deleted_at")));

  private static Instant parseNullable(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  /** Stored snapshot payload for the user/year, if one was computed before. */
  public Optional<String> findSnapshot(String userId, int year) {
    List<String> results =
        jdbcTemplate.query(
            "SELECT payload_json FROM wrapped_snapshots WHERE user_id = ? AND year = ?",
            (rs, rowNum) -> rs.getString(1),
            userId,
            year);
    return results.stream().findFirst();
  }

  /** Inserts a snapshot only when absent; a concurrent first view wins and is re-read by caller. */
  public void insertIfAbsent(String userId, int year, String payloadJson, Instant createdAt) {
    jdbcTemplate.update(
        "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at)"
            + " VALUES (?, ?, ?, ?)"
            + " ON CONFLICT(user_id, year) DO NOTHING",
        userId,
        year,
        payloadJson,
        Timestamps.format(createdAt));
  }

  /** Deletes all Wrapped snapshots of a user (account deletion: snapshots are personal data). */
  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM wrapped_snapshots WHERE user_id = ?", userId);
  }

  /** Years with an existing snapshot row for the caller, descending. */
  public List<Integer> snapshotYears(String userId) {
    return jdbcTemplate.queryForList(
        "SELECT year FROM wrapped_snapshots WHERE user_id = ? ORDER BY year DESC",
        Integer.class,
        userId);
  }

  /** Earliest effective find instant of the caller, if any (remaining find rows only). */
  public Optional<Instant> earliestFindEffective(String userId) {
    String value =
        jdbcTemplate.query(
            "SELECT MIN(effective_found_at) FROM finds WHERE user_id = ?",
            rs -> rs.next() ? rs.getString(1) : null,
            userId);
    return value == null ? Optional.empty() : Optional.of(Timestamps.parse(value));
  }

  /** Earliest earned_at instant of the caller, if any. */
  public Optional<Instant> earliestAchievementEarned(String userId) {
    String value =
        jdbcTemplate.query(
            "SELECT MIN(earned_at) FROM user_achievements WHERE user_id = ?",
            rs -> rs.next() ? rs.getString(1) : null,
            userId);
    return value == null ? Optional.empty() : Optional.of(Timestamps.parse(value));
  }

  public List<FindRow> allFinds() {
    return jdbcTemplate.query("SELECT * FROM finds", FIND_MAPPER);
  }

  public List<EditionRow> allEditions() {
    return jdbcTemplate.query("SELECT * FROM editions", EDITION_MAPPER);
  }

  public List<FlavourRow> allFlavours() {
    return jdbcTemplate.query("SELECT * FROM flavours", FLAVOUR_MAPPER);
  }

  public List<BrandRow> allBrands() {
    return jdbcTemplate.query("SELECT * FROM brands", BRAND_MAPPER);
  }

  public List<UserRow> allUsers() {
    return jdbcTemplate.query("SELECT * FROM users", USER_MAPPER);
  }

  /**
   * Caller's achievements earned in [start, end) joined to their definitions, ordered by earned_at
   * then code. Earned rows without a definition are skipped by the join; secret achievements are
   * included fully.
   */
  public List<EarnedRow> achievementsEarnedInRange(String userId, Instant start, Instant end) {
    return jdbcTemplate.query(
        "SELECT a.code AS code, a.name AS name, a.tier AS tier, a.icon AS icon,"
            + " ua.earned_at AS earned_at"
            + " FROM user_achievements ua JOIN achievements a ON a.code = ua.achievement_code"
            + " WHERE ua.user_id = ? AND ua.earned_at >= ? AND ua.earned_at < ?"
            + " ORDER BY ua.earned_at ASC, ua.achievement_code ASC",
        (ResultSet rs, int rowNum) ->
            new EarnedRow(
                rs.getString("code"),
                rs.getString("name"),
                rs.getString("tier"),
                rs.getString("icon"),
                Timestamps.parse(rs.getString("earned_at"))),
        userId,
        Timestamps.format(start),
        Timestamps.format(end));
  }
}
