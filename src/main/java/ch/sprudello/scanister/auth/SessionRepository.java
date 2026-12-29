package ch.sprudello.scanister.auth;

import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class SessionRepository {

  private final JdbcTemplate jdbcTemplate;

  public SessionRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record SessionRecord(
      String id, String userId, String tokenHash, Instant createdAt, Instant expiresAt) {}

  public record SessionUser(String sessionId, Instant expiresAt, UserRepository.UserRecord user) {}

  private static final RowMapper<SessionUser> SESSION_USER_MAPPER =
      (ResultSet rs, int rowNum) -> {
        String sessionId = rs.getString("session_id");
        Instant sessionExpiresAt = Timestamps.parse(rs.getString("session_expires_at"));
        UserRepository.UserRecord user =
            new UserRepository.UserRecord(
                rs.getString("id"),
                rs.getString("display_name"),
                rs.getString("role"),
                Timestamps.parse(rs.getString("created_at")),
                parseNullableInstant(rs.getString("disabled_at")),
                parseNullableInstant(rs.getString("deleted_at")));
        return new SessionUser(sessionId, sessionExpiresAt, user);
      };

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public void insert(
      String id, String userId, String tokenHash, Instant createdAt, Instant expiresAt) {
    jdbcTemplate.update(
        "INSERT INTO user_sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
        id,
        userId,
        tokenHash,
        Timestamps.format(createdAt),
        Timestamps.format(expiresAt));
  }

  public Optional<SessionUser> findWithUserByTokenHash(String tokenHash) {
    List<SessionUser> results =
        jdbcTemplate.query(
            "SELECT s.id AS session_id, s.expires_at AS session_expires_at, u.* FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
            SESSION_USER_MAPPER,
            tokenHash);
    return results.stream().findFirst();
  }

  public void deleteByTokenHash(String tokenHash) {
    jdbcTemplate.update("DELETE FROM user_sessions WHERE token_hash = ?", tokenHash);
  }

  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM user_sessions WHERE user_id = ?", userId);
  }

  public int deleteExpired(Instant now) {
    return jdbcTemplate.update(
        "DELETE FROM user_sessions WHERE expires_at <= ?", Timestamps.format(now));
  }
}
