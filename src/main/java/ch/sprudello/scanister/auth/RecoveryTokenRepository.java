package ch.sprudello.scanister.auth;

import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class RecoveryTokenRepository {

  private final JdbcTemplate jdbcTemplate;

  public RecoveryTokenRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record RecoveryTokenRecord(
      String id,
      String userId,
      String tokenHash,
      String createdBy,
      Instant createdAt,
      Instant expiresAt,
      Instant usedAt) {}

  private static final RowMapper<RecoveryTokenRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new RecoveryTokenRecord(
              rs.getString("id"),
              rs.getString("user_id"),
              rs.getString("token_hash"),
              rs.getString("created_by"),
              Timestamps.parse(rs.getString("created_at")),
              Timestamps.parse(rs.getString("expires_at")),
              parseNullableInstant(rs.getString("used_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public void insert(RecoveryTokenRecord record) {
    jdbcTemplate.update(
        "INSERT INTO recovery_tokens (id, user_id, token_hash, created_by, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        record.id(),
        record.userId(),
        record.tokenHash(),
        record.createdBy(),
        Timestamps.format(record.createdAt()),
        Timestamps.format(record.expiresAt()),
        record.usedAt() != null ? Timestamps.format(record.usedAt()) : null);
  }

  public Optional<RecoveryTokenRecord> findByTokenHash(String tokenHash) {
    List<RecoveryTokenRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM recovery_tokens WHERE token_hash = ?", ROW_MAPPER, tokenHash);
    return results.stream().findFirst();
  }

  public int markUsed(String id, Instant now) {
    return jdbcTemplate.update(
        "UPDATE recovery_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL",
        Timestamps.format(now),
        id);
  }

  /** Deletes all recovery tokens for a user (account deletion). */
  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM recovery_tokens WHERE user_id = ?", userId);
  }

  /** Marks all unused tokens for the user except {@code exceptId} as used. */
  public int invalidateOthers(String userId, String exceptId, Instant now) {
    return jdbcTemplate.update(
        "UPDATE recovery_tokens SET used_at = ? WHERE user_id = ? AND id <> ? AND used_at IS NULL",
        Timestamps.format(now),
        userId,
        exceptId);
  }

  /** Marks all unused tokens for the user as used. */
  public int invalidateAllUnused(String userId, Instant now) {
    return jdbcTemplate.update(
        "UPDATE recovery_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
        Timestamps.format(now),
        userId);
  }
}
