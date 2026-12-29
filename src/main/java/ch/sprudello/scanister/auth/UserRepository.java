package ch.sprudello.scanister.auth;

import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class UserRepository {

  private final JdbcTemplate jdbcTemplate;

  public UserRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record UserRecord(
      String id,
      String displayName,
      String role,
      Instant createdAt,
      Instant disabledAt,
      Instant deletedAt) {}

  private static final RowMapper<UserRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new UserRecord(
              rs.getString("id"),
              rs.getString("display_name"),
              rs.getString("role"),
              parseInstant(rs.getString("created_at")),
              parseInstant(rs.getString("disabled_at")),
              parseInstant(rs.getString("deleted_at")));

  private static Instant parseInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public int countAll() {
    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM users", Integer.class);
    return count != null ? count : 0;
  }

  public Optional<UserRecord> findById(String id) {
    List<UserRecord> results =
        jdbcTemplate.query("SELECT * FROM users WHERE id = ?", ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  public Optional<UserRecord> findByDisplayNameIgnoreCase(String displayName) {
    List<UserRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM users WHERE display_name = ? COLLATE NOCASE", ROW_MAPPER, displayName);
    return results.stream().findFirst();
  }

  public List<UserRecord> findAll() {
    return jdbcTemplate.query("SELECT * FROM users ORDER BY created_at, id", ROW_MAPPER);
  }

  public String insert(String displayName, String role, Instant createdAt) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO users (id, display_name, role, created_at) VALUES (?, ?, ?, ?)",
        id,
        displayName,
        role,
        Timestamps.format(createdAt));
    return id;
  }

  public void updateRole(String id, String role) {
    jdbcTemplate.update("UPDATE users SET role = ? WHERE id = ?", role, id);
  }

  public void setDisabledAt(String id, Instant disabledAtOrNull) {
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?",
        disabledAtOrNull != null ? Timestamps.format(disabledAtOrNull) : null,
        id);
  }

  public void setDeletedAt(String id, Instant deletedAtOrNull) {
    jdbcTemplate.update(
        "UPDATE users SET deleted_at = ? WHERE id = ?",
        deletedAtOrNull != null ? Timestamps.format(deletedAtOrNull) : null,
        id);
  }

  public int countActiveAdmins() {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL AND deleted_at IS NULL",
            Integer.class);
    return count != null ? count : 0;
  }
}
