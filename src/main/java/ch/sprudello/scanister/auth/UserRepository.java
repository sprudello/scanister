package ch.sprudello.scanister.auth;

import ch.sprudello.scanister.sync.SyncChangeRecorder;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class UserRepository {

  private final JdbcTemplate jdbcTemplate;
  private final SyncChangeRecorder changeRecorder;

  public UserRepository(JdbcTemplate jdbcTemplate, SyncChangeRecorder changeRecorder) {
    this.jdbcTemplate = jdbcTemplate;
    this.changeRecorder = changeRecorder;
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

  /**
   * Active users only (deleted_at IS NULL): deleted rows are anonymised and must not block reuse.
   */
  public Optional<UserRecord> findByDisplayNameIgnoreCase(String displayName) {
    List<UserRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM users WHERE display_name = ? COLLATE NOCASE AND deleted_at IS NULL",
            ROW_MAPPER,
            displayName);
    return results.stream().findFirst();
  }

  public List<UserRecord> findAll() {
    return jdbcTemplate.query("SELECT * FROM users ORDER BY created_at, id", ROW_MAPPER);
  }

  /** Maximum number of bind variables in one {@code IN (...)} query. */
  private static final int MAX_IN_BINDINGS = 500;

  /** Splits ids into chunks of at most {@link #MAX_IN_BINDINGS} for batched queries. */
  private static List<List<String>> chunkIds(List<String> ids) {
    List<List<String>> chunks = new java.util.ArrayList<>();
    for (int start = 0; start < ids.size(); start += MAX_IN_BINDINGS) {
      chunks.add(ids.subList(start, Math.min(start + MAX_IN_BINDINGS, ids.size())));
    }
    return chunks;
  }

  /**
   * Users with the given ids ordered by created_at, id; empty list for empty ids. Ids are queried
   * in chunks of 500.
   */
  public List<UserRecord> findByIds(Collection<String> ids) {
    if (ids == null || ids.isEmpty()) {
      return List.of();
    }
    List<UserRecord> result = new java.util.ArrayList<>();
    for (List<String> chunk : chunkIds(List.copyOf(ids))) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      result.addAll(
          jdbcTemplate.query(
              "SELECT * FROM users WHERE id IN (" + placeholders + ") ORDER BY created_at, id",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  public String insert(String displayName, String role, Instant createdAt) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO users (id, display_name, role, created_at) VALUES (?, ?, ?, ?)",
        id,
        displayName,
        role,
        Timestamps.format(createdAt));
    changeRecorder.recordUser(id);
    return id;
  }

  public void updateRole(String id, String role) {
    jdbcTemplate.update("UPDATE users SET role = ? WHERE id = ?", role, id);
    changeRecorder.recordUser(id);
  }

  /** Renames a user; records the user and every edition they have a find on. */
  public void updateDisplayName(String id, String displayName) {
    jdbcTemplate.update("UPDATE users SET display_name = ? WHERE id = ?", displayName, id);
    changeRecorder.recordUser(id);
    recordAffectedEditionChanges(id);
  }

  public void setDisabledAt(String id, Instant disabledAtOrNull) {
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ? WHERE id = ?",
        disabledAtOrNull != null ? Timestamps.format(disabledAtOrNull) : null,
        id);
    changeRecorder.recordUser(id);
    recordAffectedEditionChanges(id);
  }

  public void setDeletedAt(String id, Instant deletedAtOrNull) {
    jdbcTemplate.update(
        "UPDATE users SET deleted_at = ? WHERE id = ?",
        deletedAtOrNull != null ? Timestamps.format(deletedAtOrNull) : null,
        id);
    changeRecorder.recordUser(id);
    recordAffectedEditionChanges(id);
  }

  /**
   * Disables and deletes a user in one statement; records the user once and every affected edition
   * once (one USER and one EDITION change per affected edition).
   */
  public void markDeleted(String id, Instant deletedAt) {
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ?, deleted_at = ? WHERE id = ?",
        Timestamps.format(deletedAt),
        Timestamps.format(deletedAt),
        id);
    changeRecorder.recordUser(id);
    recordAffectedEditionChanges(id);
  }

  /**
   * Anonymises a deleted user (E9-S1): display name becomes "Former member" and the row is disabled
   * and deleted. Records the user and every edition the user still has a find on (kept discoverer
   * finds); callers record editions for finds they removed before calling this.
   */
  public void anonymizeDeleted(String id, Instant deletedAt) {
    jdbcTemplate.update(
        "UPDATE users SET display_name = 'Former member', disabled_at = ?, deleted_at = ? WHERE id = ?",
        Timestamps.format(deletedAt),
        Timestamps.format(deletedAt),
        id);
    changeRecorder.recordUser(id);
    recordAffectedEditionChanges(id);
  }

  /** Records an edition change for every distinct edition the user has a find on. */
  private void recordAffectedEditionChanges(String userId) {
    List<String> editionIds =
        jdbcTemplate.queryForList(
            "SELECT DISTINCT edition_id FROM finds WHERE user_id = ?", String.class, userId);
    for (String editionId : editionIds) {
      changeRecorder.recordEdition(editionId);
    }
  }

  public int countActiveAdmins() {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL AND deleted_at IS NULL",
            Integer.class);
    return count != null ? count : 0;
  }

  public int countActiveMembers() {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM users WHERE disabled_at IS NULL AND deleted_at IS NULL AND role IN ('ADMIN', 'MEMBER')",
            Integer.class);
    return count != null ? count : 0;
  }
}
