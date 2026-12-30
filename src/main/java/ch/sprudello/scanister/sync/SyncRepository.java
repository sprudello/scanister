package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Read access to the catalogue change log ({@code sync_changes}); writes go through the recorder.
 */
@Repository
public class SyncRepository {

  private final JdbcTemplate jdbcTemplate;

  public SyncRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** One change-log row. */
  public record ChangeRow(long seq, String entityType, String entityId, Instant changedAt) {}

  private static final RowMapper<ChangeRow> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new ChangeRow(
              rs.getLong("seq"),
              rs.getString("entity_type"),
              rs.getString("entity_id"),
              Timestamps.parse(rs.getString("changed_at")));

  /** Highest seq currently in the log; 0 when empty. */
  public long maxSeq() {
    Long value =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(seq),0) FROM sync_changes", Long.class);
    return value != null ? value : 0L;
  }

  /** Lowest seq currently in the log; null when empty. */
  public Long minSeq() {
    return jdbcTemplate.queryForObject("SELECT MIN(seq) FROM sync_changes", Long.class);
  }

  /** Changes with seq greater than the cursor, oldest first, at most {@code limit} rows. */
  public List<ChangeRow> findChangesAfter(long cursor, int limit) {
    return jdbcTemplate.query(
        "SELECT * FROM sync_changes WHERE seq > ? ORDER BY seq ASC LIMIT ?",
        ROW_MAPPER,
        cursor,
        limit);
  }
}
