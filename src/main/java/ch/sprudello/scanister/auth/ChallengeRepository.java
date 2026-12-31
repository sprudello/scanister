package ch.sprudello.scanister.auth;

import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class ChallengeRepository {

  private final JdbcTemplate jdbcTemplate;

  public ChallengeRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record ChallengeRecord(
      String id,
      String userId,
      String inviteId,
      String recoveryId,
      String challengeHash,
      String kind,
      Instant consumedAt,
      int attempts,
      Instant createdAt,
      Instant expiresAt) {}

  private static final RowMapper<ChallengeRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new ChallengeRecord(
              rs.getString("id"),
              rs.getString("user_id"),
              rs.getString("invite_id"),
              rs.getString("recovery_id"),
              rs.getString("challenge_hash"),
              rs.getString("kind"),
              parseNullableInstant(rs.getString("consumed_at")),
              rs.getInt("attempts"),
              Timestamps.parse(rs.getString("created_at")),
              Timestamps.parse(rs.getString("expires_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public void insert(ChallengeRecord record) {
    // Opportunistic cleanup of expired/consumed challenges; no background job.
    jdbcTemplate.update(
        "DELETE FROM webauthn_challenges WHERE expires_at <= ? OR consumed_at IS NOT NULL",
        Timestamps.format(record.createdAt()));
    jdbcTemplate.update(
        "INSERT INTO webauthn_challenges (id, user_id, invite_id, recovery_id, challenge_hash, kind, consumed_at, attempts, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        record.id(),
        record.userId(),
        record.inviteId(),
        record.recoveryId(),
        record.challengeHash(),
        record.kind(),
        record.consumedAt() != null ? Timestamps.format(record.consumedAt()) : null,
        record.attempts(),
        Timestamps.format(record.createdAt()),
        Timestamps.format(record.expiresAt()));
  }

  public Optional<ChallengeRecord> findValidByHash(String challengeHash, Instant now) {
    List<ChallengeRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM webauthn_challenges WHERE challenge_hash = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1",
            ROW_MAPPER,
            challengeHash,
            Timestamps.format(now));
    return results.stream().findFirst();
  }

  public int consume(String id, Instant now) {
    return jdbcTemplate.update(
        "UPDATE webauthn_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL",
        Timestamps.format(now),
        id);
  }

  /** Deletes all outstanding challenges for a user (account deletion). */
  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM webauthn_challenges WHERE user_id = ?", userId);
  }

  public void incrementAttempts(String id) {
    jdbcTemplate.update("UPDATE webauthn_challenges SET attempts = attempts + 1 WHERE id = ?", id);
  }
}
