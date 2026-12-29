package ch.sprudello.scanister.auth;

import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class InviteRepository {

  private final JdbcTemplate jdbcTemplate;

  public InviteRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record InviteRecord(
      String id,
      String tokenHash,
      String createdBy,
      Instant createdAt,
      Instant expiresAt,
      Instant usedAt,
      Instant revokedAt) {}

  private static final RowMapper<InviteRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new InviteRecord(
              rs.getString("id"),
              rs.getString("token_hash"),
              rs.getString("created_by"),
              Timestamps.parse(rs.getString("created_at")),
              Timestamps.parse(rs.getString("expires_at")),
              parseNullableInstant(rs.getString("used_at")),
              parseNullableInstant(rs.getString("revoked_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public void insert(InviteRecord record) {
    jdbcTemplate.update(
        "INSERT INTO user_invites (id, token_hash, created_by, created_at, expires_at, used_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        record.id(),
        record.tokenHash(),
        record.createdBy(),
        Timestamps.format(record.createdAt()),
        Timestamps.format(record.expiresAt()),
        record.usedAt() != null ? Timestamps.format(record.usedAt()) : null,
        record.revokedAt() != null ? Timestamps.format(record.revokedAt()) : null);
  }

  public Optional<InviteRecord> findByTokenHash(String tokenHash) {
    List<InviteRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM user_invites WHERE token_hash = ?", ROW_MAPPER, tokenHash);
    return results.stream().findFirst();
  }

  public Optional<InviteRecord> findById(String id) {
    List<InviteRecord> results =
        jdbcTemplate.query("SELECT * FROM user_invites WHERE id = ?", ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  public List<InviteRecord> findAll() {
    return jdbcTemplate.query("SELECT * FROM user_invites ORDER BY created_at DESC", ROW_MAPPER);
  }

  public int revoke(String id, Instant now) {
    return jdbcTemplate.update(
        "UPDATE user_invites SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL AND used_at IS NULL",
        Timestamps.format(now),
        id);
  }

  public int markUsed(String id, Instant now) {
    return jdbcTemplate.update(
        "UPDATE user_invites SET used_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL",
        Timestamps.format(now),
        id);
  }
}
