package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class BrandRepository {

  private final JdbcTemplate jdbcTemplate;

  public BrandRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record BrandRecord(
      String id,
      String name,
      String normalizedName,
      String source,
      String createdBy,
      Instant deletedAt,
      String deletedBy,
      Instant createdAt,
      Instant updatedAt) {}

  private static final RowMapper<BrandRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new BrandRecord(
              rs.getString("id"),
              rs.getString("name"),
              rs.getString("normalized_name"),
              rs.getString("source"),
              rs.getString("created_by"),
              parseNullableInstant(rs.getString("deleted_at")),
              rs.getString("deleted_by"),
              Timestamps.parse(rs.getString("created_at")),
              Timestamps.parse(rs.getString("updated_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public Optional<BrandRecord> findById(String id) {
    List<BrandRecord> results =
        jdbcTemplate.query("SELECT * FROM brands WHERE id = ?", ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  public List<BrandRecord> findAllActive() {
    return jdbcTemplate.query(
        "SELECT * FROM brands WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE, id",
        ROW_MAPPER);
  }

  /** All brands including soft-deleted ones (for sync delta). */
  public List<BrandRecord> findAll() {
    return jdbcTemplate.query("SELECT * FROM brands ORDER BY name COLLATE NOCASE, id", ROW_MAPPER);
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

  /** Brands with the given ids; empty list for empty ids. Ids are queried in chunks of 500. */
  public List<BrandRecord> findByIds(Collection<String> ids) {
    if (ids == null || ids.isEmpty()) {
      return List.of();
    }
    List<BrandRecord> result = new java.util.ArrayList<>();
    for (List<String> chunk : chunkIds(List.copyOf(ids))) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      result.addAll(
          jdbcTemplate.query(
              "SELECT * FROM brands WHERE id IN (" + placeholders + ")",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  public Optional<BrandRecord> findByNormalizedName(String normalizedName) {
    List<BrandRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM brands WHERE normalized_name = ? AND deleted_at IS NULL",
            ROW_MAPPER,
            normalizedName);
    return results.stream().findFirst();
  }

  public String insert(
      String name, String normalizedName, String source, String createdBy, Instant now) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        id,
        name,
        normalizedName,
        source,
        createdBy,
        Timestamps.format(now),
        Timestamps.format(now));
    return id;
  }

  public int updateName(String id, String name, String normalizedName, Instant now) {
    return jdbcTemplate.update(
        "UPDATE brands SET name = ?, normalized_name = ?, updated_at = ? WHERE id = ?",
        name,
        normalizedName,
        Timestamps.format(now),
        id);
  }

  public int countActiveFlavours(String brandId) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM flavours WHERE brand_id = ? AND deleted_at IS NULL",
            Integer.class,
            brandId);
    return count != null ? count : 0;
  }

  public int countActiveEditions(String brandId) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM editions e JOIN flavours f ON e.flavour_id = f.id WHERE f.brand_id = ? AND f.deleted_at IS NULL AND e.deleted_at IS NULL AND e.merged_into_id IS NULL",
            Integer.class,
            brandId);
    return count != null ? count : 0;
  }

  /**
   * Recursive CTE mapping every edition to its canonical root: base rows are the non-merged
   * editions, the recursive step follows {@code merged_into_id} chains. No hop cap is needed: merge
   * validation keeps chains acyclic and bounded, so the recursion terminates on its own.
   */
  private static final String CANON_CTE =
      "WITH RECURSIVE canon(id, root) AS ("
          + " SELECT id, id FROM editions WHERE merged_into_id IS NULL"
          + " UNION ALL"
          + " SELECT e.id, c.root FROM editions e JOIN canon c ON e.merged_into_id = c.id"
          + ")";

  /**
   * Distinct canonical active editions of the brand owned by an active user: a find on any
   * non-deleted edition of a canonical's cluster counts as ownership of the canonical edition
   * (E3-S3). The {@code canon} CTE has only {@code id, root}, so the deleted-source filter joins
   * the actual editions row.
   */
  public int countOwnedEditions(String brandId, String userId) {
    Integer count =
        jdbcTemplate.queryForObject(
            CANON_CTE
                + " SELECT COUNT(DISTINCT e.id) FROM editions e JOIN flavours f ON e.flavour_id ="
                + " f.id JOIN canon c ON c.id = e.id WHERE f.brand_id = ? AND f.deleted_at IS NULL"
                + " AND e.deleted_at IS NULL AND e.merged_into_id IS NULL AND EXISTS (SELECT 1"
                + " FROM finds fi JOIN users u ON u.id = fi.user_id JOIN canon src ON"
                + " src.id = fi.edition_id JOIN editions se ON se.id = src.id WHERE src.root ="
                + " c.id AND se.deleted_at IS NULL AND fi.user_id = ? AND u.disabled_at IS NULL"
                + " AND u.deleted_at IS NULL)",
            Integer.class,
            brandId,
            userId);
    return count != null ? count : 0;
  }

  /** Aggregated counts per active brand (single query, no N+1 for the brand list). */
  public record BrandStats(int flavourCount, int editionCount, int ownedEditionCount) {}

  /**
   * Counts for all active brands in ONE query: active flavours, active editions (not deleted, not
   * merged) and distinct canonical active editions owned by an active user's finds. Same semantics
   * as {@link #countActiveFlavours}, {@link #countActiveEditions} and {@link #countOwnedEditions};
   * ownership is cluster-aware (E3-S3), so a find on a merged alias counts toward the canonical
   * edition.
   */
  public Map<String, BrandStats> statsForActiveBrands(String userId) {
    List<Map<String, Object>> rows =
        jdbcTemplate.queryForList(
            CANON_CTE
                + " SELECT b.id AS id,"
                + " (SELECT COUNT(*) FROM flavours f WHERE f.brand_id = b.id AND f.deleted_at IS"
                + " NULL) AS flavour_count,"
                + " (SELECT COUNT(*) FROM editions e JOIN flavours f ON e.flavour_id = f.id"
                + " WHERE f.brand_id = b.id AND f.deleted_at IS NULL AND e.deleted_at IS NULL"
                + " AND e.merged_into_id IS NULL) AS edition_count,"
                + " (SELECT COUNT(DISTINCT e.id) FROM editions e JOIN flavours f ON e.flavour_id ="
                + " f.id JOIN canon c ON c.id = e.id WHERE f.brand_id = b.id AND f.deleted_at IS"
                + " NULL AND e.deleted_at IS NULL AND e.merged_into_id IS NULL"
                + " AND EXISTS (SELECT 1 FROM finds fi JOIN users u ON u.id = fi.user_id"
                + " JOIN canon src ON src.id = fi.edition_id JOIN editions se ON se.id = src.id"
                + " WHERE src.root = c.id AND se.deleted_at IS NULL AND fi.user_id = ?"
                + " AND u.disabled_at IS NULL AND u.deleted_at IS NULL))"
                + " AS owned_edition_count"
                + " FROM brands b WHERE b.deleted_at IS NULL",
            userId);
    Map<String, BrandStats> stats = new LinkedHashMap<>();
    for (Map<String, Object> row : rows) {
      stats.put(
          (String) row.get("id"),
          new BrandStats(
              ((Number) row.get("flavour_count")).intValue(),
              ((Number) row.get("edition_count")).intValue(),
              ((Number) row.get("owned_edition_count")).intValue()));
    }
    return stats;
  }
}
