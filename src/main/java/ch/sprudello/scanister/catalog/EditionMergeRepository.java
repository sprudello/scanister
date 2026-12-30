package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/** Repository for edition merge records (E3-S3): one row per performed merge. */
@Repository
public class EditionMergeRepository {

  private final JdbcTemplate jdbcTemplate;

  public EditionMergeRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** Merge record joined with edition names and the merger display name. */
  public record MergeRecord(
      String id,
      String sourceEditionId,
      String sourceEditionName,
      String targetEditionId,
      String targetEditionName,
      String mergedBy,
      String mergedByName,
      Instant mergedAt,
      Instant undoneAt) {}

  private static final RowMapper<MergeRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new MergeRecord(
              rs.getString("id"),
              rs.getString("source_edition_id"),
              rs.getString("source_name"),
              rs.getString("target_edition_id"),
              rs.getString("target_name"),
              rs.getString("merged_by"),
              rs.getString("merged_by_name"),
              Timestamps.parse(rs.getString("merged_at")),
              parseNullableInstant(rs.getString("undone_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  /** Inserts a merge record and returns its generated id. */
  public String insert(
      String sourceEditionId, String targetEditionId, String mergedBy, Instant now) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by,"
            + " merged_at) VALUES (?, ?, ?, ?, ?)",
        id,
        sourceEditionId,
        targetEditionId,
        mergedBy,
        Timestamps.format(now));
    return id;
  }

  /** The active (not undone) merge of a source edition, if any. */
  public Optional<MergeRecord> findActiveBySource(String sourceEditionId) {
    List<MergeRecord> results =
        jdbcTemplate.query(SELECT_ACTIVE_BY_SOURCE, ROW_MAPPER, sourceEditionId);
    return results.stream().findFirst();
  }

  /** The merge record with the given id, joined with edition and user names. */
  public Optional<MergeRecord> findById(String id) {
    List<MergeRecord> results = jdbcTemplate.query(SELECT_BY_ID, ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  /** All merge records (active and undone), newest first. */
  public List<MergeRecord> findAllHistory() {
    return jdbcTemplate.query(SELECT_ALL_HISTORY, ROW_MAPPER);
  }

  /**
   * Marks a merge record as undone (E3-S4): sets {@code undone_by} and {@code undone_at}. Returns
   * the number of affected rows; 0 when the record is already undone or missing (race).
   */
  public int markUndone(String id, String undoneBy, Instant now) {
    return jdbcTemplate.update(
        "UPDATE edition_merges SET undone_by = ?, undone_at = ? WHERE id = ? AND undone_at IS NULL",
        undoneBy,
        Timestamps.format(now),
        id);
  }

  private static final String SELECT_ACTIVE_BY_SOURCE =
      "SELECT m.id, m.source_edition_id, s.name AS source_name,"
          + " m.target_edition_id, t.name AS target_name,"
          + " m.merged_by,"
          + " CASE WHEN u.deleted_at IS NOT NULL THEN 'Former member' ELSE u.display_name END"
          + " AS merged_by_name,"
          + " m.merged_at, m.undone_at"
          + " FROM edition_merges m"
          + " JOIN editions s ON s.id = m.source_edition_id"
          + " JOIN editions t ON t.id = m.target_edition_id"
          + " JOIN users u ON u.id = m.merged_by"
          + " WHERE m.source_edition_id = ? AND m.undone_at IS NULL"
          + " ORDER BY m.merged_at DESC, m.id";

  private static final String SELECT_ALL_HISTORY =
      "SELECT m.id, m.source_edition_id, s.name AS source_name,"
          + " m.target_edition_id, t.name AS target_name,"
          + " m.merged_by,"
          + " CASE WHEN u.deleted_at IS NOT NULL THEN 'Former member' ELSE u.display_name END"
          + " AS merged_by_name,"
          + " m.merged_at, m.undone_at"
          + " FROM edition_merges m"
          + " JOIN editions s ON s.id = m.source_edition_id"
          + " JOIN editions t ON t.id = m.target_edition_id"
          + " JOIN users u ON u.id = m.merged_by"
          + " ORDER BY m.merged_at DESC, m.id";

  private static final String SELECT_BY_ID =
      "SELECT m.id, m.source_edition_id, s.name AS source_name,"
          + " m.target_edition_id, t.name AS target_name,"
          + " m.merged_by,"
          + " CASE WHEN u.deleted_at IS NOT NULL THEN 'Former member' ELSE u.display_name END"
          + " AS merged_by_name,"
          + " m.merged_at, m.undone_at"
          + " FROM edition_merges m"
          + " JOIN editions s ON s.id = m.source_edition_id"
          + " JOIN editions t ON t.id = m.target_edition_id"
          + " JOIN users u ON u.id = m.merged_by"
          + " WHERE m.id = ?";
}
