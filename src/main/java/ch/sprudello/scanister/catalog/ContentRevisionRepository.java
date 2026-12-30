package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/** Revision history of catalogue content corrections (E3-S2). */
@Repository
public class ContentRevisionRepository {

  private final JdbcTemplate jdbcTemplate;

  public ContentRevisionRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** One recorded field correction, including the editor's display name. */
  public record RevisionRecord(
      String id,
      String entityType,
      String entityId,
      String fieldName,
      String oldValue,
      String newValue,
      String changedBy,
      String changedByName,
      Instant changedAt) {}

  private static final RowMapper<RevisionRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new RevisionRecord(
              rs.getString("id"),
              rs.getString("entity_type"),
              rs.getString("entity_id"),
              rs.getString("field_name"),
              rs.getString("old_value"),
              rs.getString("new_value"),
              rs.getString("changed_by"),
              rs.getString("changed_by_name"),
              Timestamps.parse(rs.getString("changed_at")));

  /** Records a correction and returns the generated revision id. */
  public String insert(
      String entityType,
      String entityId,
      String fieldName,
      String oldValue,
      String newValue,
      String changedBy,
      Instant now) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO content_revisions (id, entity_type, entity_id, field_name, old_value,"
            + " new_value, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        entityType,
        entityId,
        fieldName,
        oldValue,
        newValue,
        changedBy,
        Timestamps.format(now));
    return id;
  }

  /** Revisions of one entity, newest first (deterministic tie-break on rowid). */
  public List<RevisionRecord> findByEntity(String entityType, String entityId) {
    return jdbcTemplate.query(
        "SELECT cr.*, CASE WHEN u.deleted_at IS NOT NULL THEN 'Former member'"
            + " ELSE u.display_name END AS changed_by_name"
            + " FROM content_revisions cr JOIN users u ON u.id = cr.changed_by"
            + " WHERE cr.entity_type = ? AND cr.entity_id = ?"
            + " ORDER BY cr.changed_at DESC, cr.rowid DESC",
        ROW_MAPPER,
        entityType,
        entityId);
  }
}
