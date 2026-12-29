package ch.sprudello.scanister.auth;

import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class PasskeyRepository {

  private final JdbcTemplate jdbcTemplate;

  public PasskeyRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record PasskeyRecord(
      String id,
      String userId,
      String credentialId,
      String publicKey,
      String algorithm,
      String label,
      long signCount,
      Instant createdAt,
      Instant lastUsedAt) {}

  private static final RowMapper<PasskeyRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new PasskeyRecord(
              rs.getString("id"),
              rs.getString("user_id"),
              rs.getString("credential_id"),
              rs.getString("public_key"),
              rs.getString("algorithm"),
              rs.getString("label"),
              rs.getLong("sign_count"),
              Timestamps.parse(rs.getString("created_at")),
              parseNullableInstant(rs.getString("last_used_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public void insert(PasskeyRecord record) {
    jdbcTemplate.update(
        "INSERT INTO passkeys (id, user_id, credential_id, public_key, algorithm, label, sign_count, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        record.id(),
        record.userId(),
        record.credentialId(),
        record.publicKey(),
        record.algorithm(),
        record.label(),
        record.signCount(),
        Timestamps.format(record.createdAt()),
        record.lastUsedAt() != null ? Timestamps.format(record.lastUsedAt()) : null);
  }

  public Optional<PasskeyRecord> findByCredentialId(String credentialId) {
    List<PasskeyRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM passkeys WHERE credential_id = ?", ROW_MAPPER, credentialId);
    return results.stream().findFirst();
  }

  public List<PasskeyRecord> findByUserId(String userId) {
    return jdbcTemplate.query(
        "SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at, id", ROW_MAPPER, userId);
  }

  public Optional<PasskeyRecord> findByIdAndUserId(String id, String userId) {
    List<PasskeyRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM passkeys WHERE id = ? AND user_id = ?", ROW_MAPPER, id, userId);
    return results.stream().findFirst();
  }

  public int updateLabel(String id, String userId, String label) {
    return jdbcTemplate.update(
        "UPDATE passkeys SET label = ? WHERE id = ? AND user_id = ?", label, id, userId);
  }

  public int updateUsage(String id, long signCount, Instant lastUsedAt) {
    return jdbcTemplate.update(
        "UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?",
        signCount,
        Timestamps.format(lastUsedAt),
        id);
  }

  public int deleteByIdAndUserId(String id, String userId) {
    return jdbcTemplate.update("DELETE FROM passkeys WHERE id = ? AND user_id = ?", id, userId);
  }

  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM passkeys WHERE user_id = ?", userId);
  }
}
