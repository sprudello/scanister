package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/** Repository for the private wish list (E5-S3): one row per (user, edition) pair. */
@Repository
public class WishlistRepository {

  private final JdbcTemplate jdbcTemplate;

  public WishlistRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** One wish list row. */
  public record WishlistRow(String userId, String editionId, Instant createdAt) {}

  private static final RowMapper<WishlistRow> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new WishlistRow(
              rs.getString("user_id"),
              rs.getString("edition_id"),
              Timestamps.parse(rs.getString("created_at")));

  /** All wishes of a user, newest first; equal times ordered by edition id. */
  public List<WishlistRow> findByUserId(String userId) {
    return jdbcTemplate.query(
        "SELECT * FROM wishlist_items WHERE user_id = ?"
            + " ORDER BY created_at DESC, edition_id ASC",
        ROW_MAPPER,
        userId);
  }

  /** One wish of a user for an edition, if present. */
  public Optional<WishlistRow> findByUserAndEdition(String userId, String editionId) {
    List<WishlistRow> results =
        jdbcTemplate.query(
            "SELECT * FROM wishlist_items WHERE user_id = ? AND edition_id = ?",
            ROW_MAPPER,
            userId,
            editionId);
    return results.stream().findFirst();
  }

  /**
   * Inserts a wish, ignoring an existing (user, edition) row; returns affected rows (0/1). The
   * conflict target is explicit so other constraint violations are not silently ignored.
   */
  public int insertIgnore(String userId, String editionId, Instant createdAt) {
    return jdbcTemplate.update(
        "INSERT INTO wishlist_items (user_id, edition_id, created_at) VALUES (?, ?, ?)"
            + " ON CONFLICT(user_id, edition_id) DO NOTHING",
        userId,
        editionId,
        Timestamps.format(createdAt));
  }

  /** Deletes all wishes of a user; returns affected rows. */
  public int deleteByUserId(String userId) {
    return jdbcTemplate.update("DELETE FROM wishlist_items WHERE user_id = ?", userId);
  }

  /** Deletes the user's wishes for the given editions; returns affected rows. */
  public int deleteByUserIdAndEditionIds(String userId, List<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return 0;
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    Object[] args = new Object[editionIds.size() + 1];
    args[0] = userId;
    System.arraycopy(editionIds.toArray(), 0, args, 1, editionIds.size());
    return jdbcTemplate.update(
        "DELETE FROM wishlist_items WHERE user_id = ? AND edition_id IN (" + placeholders + ")",
        args);
  }
}
