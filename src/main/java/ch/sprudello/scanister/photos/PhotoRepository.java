package ch.sprudello.scanister.photos;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class PhotoRepository {

  private final JdbcTemplate jdbcTemplate;

  public PhotoRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record PhotoRecord(
      String id,
      String editionId,
      String userId,
      String fileKey,
      String previewKey,
      long bytes,
      long previewBytes,
      int width,
      int height,
      boolean isTitle,
      Instant createdAt,
      Instant deletedAt) {}

  private static final RowMapper<PhotoRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new PhotoRecord(
              rs.getString("id"),
              rs.getString("edition_id"),
              rs.getString("user_id"),
              rs.getString("file_key"),
              rs.getString("preview_key"),
              rs.getLong("bytes"),
              rs.getLong("preview_bytes"),
              rs.getInt("width"),
              rs.getInt("height"),
              rs.getInt("is_title") == 1,
              Timestamps.parse(rs.getString("created_at")),
              parseNullableInstant(rs.getString("deleted_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public void insert(PhotoRecord record) {
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes, preview_bytes, width, height, is_title, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        record.id(),
        record.editionId(),
        record.userId(),
        record.fileKey(),
        record.previewKey(),
        record.bytes(),
        record.previewBytes(),
        record.width(),
        record.height(),
        record.isTitle() ? 1 : 0,
        Timestamps.format(record.createdAt()),
        record.deletedAt() != null ? Timestamps.format(record.deletedAt()) : null);
  }

  public Optional<PhotoRecord> findById(String id) {
    List<PhotoRecord> results =
        jdbcTemplate.query("SELECT * FROM photos WHERE id = ?", ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  /** All photo rows, including soft-deleted ones. */
  public List<PhotoRecord> findAll() {
    return jdbcTemplate.query("SELECT * FROM photos ORDER BY created_at, id", ROW_MAPPER);
  }

  /** All photo rows uploaded by a user, including soft-deleted ones. */
  public List<PhotoRecord> findByUserId(String userId) {
    return jdbcTemplate.query(
        "SELECT * FROM photos WHERE user_id = ? ORDER BY created_at, id", ROW_MAPPER, userId);
  }

  /** Clears the find link on photos pointing at a find (must precede hard-deleting the find). */
  public void clearFindLink(String findId) {
    jdbcTemplate.update("UPDATE photos SET find_id = NULL WHERE find_id = ?", findId);
  }

  /** Hard-deletes one photo row (account deletion removes extra photos). */
  public void deleteById(String id) {
    jdbcTemplate.update("DELETE FROM photos WHERE id = ?", id);
  }

  public List<PhotoRecord> findActiveByEditionId(String editionId) {
    return jdbcTemplate.query(
        "SELECT * FROM photos WHERE edition_id = ? AND deleted_at IS NULL ORDER BY created_at, id",
        ROW_MAPPER,
        editionId);
  }
}
