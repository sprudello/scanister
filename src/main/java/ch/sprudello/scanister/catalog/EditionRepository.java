package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class EditionRepository {

  /** Built-in standard edition type (E11-S3): the flavour's default first edition. */
  public static final String TYPE_STANDARD = "STANDARD";

  /** Special edition type (E11-S3): named editions such as "Summer Edition". */
  public static final String TYPE_SPECIAL = "SPECIAL";

  private final JdbcTemplate jdbcTemplate;

  public EditionRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record EditionRecord(
      String id,
      String flavourId,
      String editionType,
      String name,
      String normalizedName,
      String mergedIntoId,
      String source,
      String createdBy,
      Instant deletedAt,
      String deletedBy,
      Instant createdAt,
      Instant updatedAt) {}

  private static final RowMapper<EditionRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new EditionRecord(
              rs.getString("id"),
              rs.getString("flavour_id"),
              rs.getString("edition_type"),
              rs.getString("name"),
              rs.getString("normalized_name"),
              rs.getString("merged_into_id"),
              rs.getString("source"),
              rs.getString("created_by"),
              parseNullableInstant(rs.getString("deleted_at")),
              rs.getString("deleted_by"),
              Timestamps.parse(rs.getString("created_at")),
              Timestamps.parse(rs.getString("updated_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  public Optional<EditionRecord> findById(String id) {
    List<EditionRecord> results =
        jdbcTemplate.query("SELECT * FROM editions WHERE id = ?", ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  public List<EditionRecord> findByFlavourIdActive(String flavourId) {
    return jdbcTemplate.query(
        "SELECT * FROM editions WHERE flavour_id = ? AND deleted_at IS NULL AND merged_into_id IS NULL ORDER BY name COLLATE NOCASE, id",
        ROW_MAPPER,
        flavourId);
  }

  /**
   * Active editions under the given brand (all active flavours of the brand), ordered by flavour
   * id, then name case-insensitively, then id — the same per-flavour ordering as {@link
   * #findByFlavourIdActive(String)}. Deleted and merged-away editions are excluded, as are editions
   * under a soft-deleted flavour.
   */
  public List<EditionRecord> findByBrandIdActive(String brandId) {
    return jdbcTemplate.query(
        "SELECT e.* FROM editions e JOIN flavours f ON f.id = e.flavour_id"
            + " WHERE f.brand_id = ? AND f.deleted_at IS NULL AND e.deleted_at IS NULL"
            + " AND e.merged_into_id IS NULL ORDER BY e.flavour_id, e.name COLLATE NOCASE, e.id",
        ROW_MAPPER,
        brandId);
  }

  /** All editions including soft-deleted and merged ones (for sync delta). */
  public List<EditionRecord> findAll() {
    return jdbcTemplate.query(
        "SELECT * FROM editions ORDER BY flavour_id, name COLLATE NOCASE, id", ROW_MAPPER);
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

  /** Editions with the given ids; empty list for empty ids. Ids are queried in chunks of 500. */
  public List<EditionRecord> findByIds(Collection<String> ids) {
    if (ids == null || ids.isEmpty()) {
      return List.of();
    }
    List<EditionRecord> result = new java.util.ArrayList<>();
    for (List<String> chunk : chunkIds(List.copyOf(ids))) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      result.addAll(
          jdbcTemplate.query(
              "SELECT * FROM editions WHERE id IN (" + placeholders + ")",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  public Optional<EditionRecord> findByFlavourAndNormalizedName(
      String flavourId, String normalizedName) {
    List<EditionRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM editions WHERE flavour_id = ? AND normalized_name = ? AND deleted_at IS NULL",
            ROW_MAPPER,
            flavourId,
            normalizedName);
    return results.stream().findFirst();
  }

  /**
   * The flavour's active standard edition (E11-S3), oldest first. Merged aliases count: an alias
   * that is still active and standard resolves to the same built-in standard edition of the
   * flavour, so it is a valid answer for "does this flavour have a standard edition".
   */
  public Optional<EditionRecord> findActiveStandardByFlavour(String flavourId) {
    List<EditionRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM editions WHERE flavour_id = ? AND edition_type = ?"
                + " AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1",
            ROW_MAPPER,
            flavourId,
            TYPE_STANDARD);
    return results.stream().findFirst();
  }

  /** All active standard editions of the flavour (E11-S3), oldest first. */
  public List<EditionRecord> findActiveStandardsByFlavour(String flavourId) {
    return jdbcTemplate.query(
        "SELECT * FROM editions WHERE flavour_id = ? AND edition_type = ?"
            + " AND deleted_at IS NULL ORDER BY created_at, id",
        ROW_MAPPER,
        flavourId,
        TYPE_STANDARD);
  }

  public String insert(
      String flavourId,
      String editionType,
      String name,
      String normalizedName,
      String source,
      String createdBy,
      Instant now) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, edition_type, name, normalized_name, source,"
            + " created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        flavourId,
        editionType,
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
        "UPDATE editions SET name = ?, normalized_name = ?, updated_at = ? WHERE id = ?",
        name,
        normalizedName,
        Timestamps.format(now),
        id);
  }

  /** Marks an edition as merged into another edition (E3-S3). */
  public void markMerged(String sourceId, String targetId, Instant now) {
    jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = ?, updated_at = ? WHERE id = ?",
        targetId,
        Timestamps.format(now),
        sourceId);
  }

  /**
   * Clears the merge alias of an edition (E3-S4 undo): sets {@code merged_into_id} to NULL and
   * updates {@code updated_at}, but only while the row still points at the expected target. Returns
   * the number of affected rows; 0 means the row is gone or its alias changed since it was read, so
   * the caller must treat the undo as stale (the transaction rolls back on the thrown error).
   */
  public int clearMerged(String sourceId, String targetId, Instant now) {
    return jdbcTemplate.update(
        "UPDATE editions SET merged_into_id = NULL, updated_at = ? WHERE id = ?"
            + " AND merged_into_id = ?",
        Timestamps.format(now),
        sourceId,
        targetId);
  }

  /**
   * Soft-deletes an edition (E3-S5): sets {@code deleted_at}/{@code deleted_by} only while the row
   * is still active, not merged away, and has no active merged children. Returns the number of
   * affected rows; 0 means the row is gone, already deleted, merged, or gained a merge since it was
   * read, so the caller must treat the delete as stale.
   */
  public int markDeleted(String id, String deletedBy, Instant now) {
    return jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ?, deleted_by = ?, updated_at = ?"
            + " WHERE id = ? AND deleted_at IS NULL AND merged_into_id IS NULL"
            + " AND NOT EXISTS (SELECT 1 FROM editions c WHERE c.merged_into_id = editions.id"
            + " AND c.deleted_at IS NULL)",
        Timestamps.format(now),
        deletedBy,
        Timestamps.format(now),
        id);
  }

  /**
   * Restores a soft-deleted edition (E3-S5): clears the deletion only while the row is still
   * deleted and not merged away. Returns the number of affected rows; 0 means the row is gone, no
   * longer deleted, or was merged since it was read, so the caller must treat the restore as stale.
   */
  public int restore(String id, Instant now) {
    return jdbcTemplate.update(
        "UPDATE editions SET deleted_at = NULL, deleted_by = NULL, updated_at = ?"
            + " WHERE id = ? AND deleted_at IS NOT NULL AND merged_into_id IS NULL",
        Timestamps.format(now),
        id);
  }

  /** Number of active (non-deleted) editions merged into the given edition. */
  public int countActiveMergedChildren(String id) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM editions WHERE merged_into_id = ? AND deleted_at IS NULL",
            Integer.class,
            id);
    return count != null ? count : 0;
  }

  /** Deleted edition with flavour/brand names and the deleting user's display name (E3-S5). */
  public record DeletedEditionRow(
      String id,
      String name,
      String editionType,
      String flavourId,
      String flavourName,
      String brandId,
      String brandName,
      Instant deletedAt,
      String deletedBy,
      String deletedByName) {}

  private static final RowMapper<DeletedEditionRow> DELETED_ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new DeletedEditionRow(
              rs.getString("id"),
              rs.getString("name"),
              rs.getString("edition_type"),
              rs.getString("flavour_id"),
              rs.getString("flavour_name"),
              rs.getString("brand_id"),
              rs.getString("brand_name"),
              Timestamps.parse(rs.getString("deleted_at")),
              rs.getString("deleted_by"),
              rs.getString("deleted_by_name"));

  /** Soft-deleted editions with names, newest deletion first (E3-S5 admin list). */
  public List<DeletedEditionRow> findDeletedWithNames() {
    return jdbcTemplate.query(
        "SELECT e.id, e.name, e.edition_type, fl.id AS flavour_id, fl.name AS flavour_name,"
            + " br.id AS brand_id, br.name AS brand_name, e.deleted_at, e.deleted_by,"
            + " CASE WHEN u.id IS NULL THEN NULL"
            + " WHEN u.deleted_at IS NOT NULL THEN 'Former member'"
            + " ELSE u.display_name END AS deleted_by_name"
            + " FROM editions e JOIN flavours fl ON fl.id = e.flavour_id"
            + " JOIN brands br ON br.id = fl.brand_id"
            + " LEFT JOIN users u ON u.id = e.deleted_by"
            + " WHERE e.deleted_at IS NOT NULL ORDER BY e.deleted_at DESC, e.id DESC",
        DELETED_ROW_MAPPER);
  }

  /**
   * Active edition ids under the given brand (all active flavours of the brand), ordered by id.
   * Deleted and merged-away editions are excluded, and editions under a soft-deleted flavour are
   * also excluded: they no longer exist for clients, so a rename fan-out must not emit change rows
   * for them.
   */
  public List<String> findIdsByBrandId(String brandId) {
    return jdbcTemplate.queryForList(
        "SELECT e.id FROM editions e JOIN flavours f ON e.flavour_id = f.id"
            + " WHERE f.brand_id = ? AND f.deleted_at IS NULL"
            + " AND e.deleted_at IS NULL AND e.merged_into_id IS NULL"
            + " ORDER BY e.id",
        String.class,
        brandId);
  }

  /**
   * Active edition ids directly under the given flavour, ordered by id. Deleted and merged-away
   * editions are excluded (see {@link #findIdsByBrandId(String)}).
   */
  public List<String> findIdsByFlavourId(String flavourId) {
    return jdbcTemplate.queryForList(
        "SELECT id FROM editions WHERE flavour_id = ? AND deleted_at IS NULL"
            + " AND merged_into_id IS NULL ORDER BY id",
        String.class,
        flavourId);
  }

  /**
   * Canonical edition ids of the flavour owned by the given user (single query, no N+1): a find on
   * any non-deleted edition of a canonical's cluster counts as ownership of the canonical edition
   * (E3-S3), so owning a merged alias marks the canonical edition as owned. The {@code canon} CTE
   * has only {@code id, root}, so the deleted-source filter joins the actual editions row. No hop
   * cap is needed: merge validation keeps chains acyclic and bounded.
   */
  public Set<String> findEditionIdsOwnedByUserInFlavour(String flavourId, String userId) {
    List<String> ids =
        jdbcTemplate.queryForList(
            "WITH RECURSIVE canon(id, root) AS ("
                + " SELECT id, id FROM editions WHERE merged_into_id IS NULL"
                + " UNION ALL"
                + " SELECT e.id, c.root FROM editions e JOIN canon c ON e.merged_into_id = c.id"
                + ")"
                + " SELECT DISTINCT e.id FROM editions e JOIN canon c ON c.id = e.id"
                + " WHERE e.flavour_id = ? AND e.deleted_at IS NULL AND e.merged_into_id IS NULL"
                + " AND EXISTS (SELECT 1 FROM finds fi JOIN users u ON u.id = fi.user_id JOIN canon"
                + " src ON src.id = fi.edition_id JOIN editions se ON se.id = src.id WHERE"
                + " src.root = c.id AND se.deleted_at IS NULL AND fi.user_id = ? AND"
                + " u.disabled_at IS NULL AND u.deleted_at IS NULL)",
            String.class,
            flavourId,
            userId);
    return new HashSet<>(ids);
  }

  /**
   * Canonical edition ids under the given brand owned by the given user (single query, no N+1):
   * mirrors {@link #findEditionIdsOwnedByUserInFlavour(String, String)} but scopes to all active
   * flavours of the brand instead of one flavour. A find on any non-deleted edition of a
   * canonical's cluster counts as ownership of the canonical edition (E3-S3).
   */
  public Set<String> findEditionIdsOwnedByUserInBrand(String brandId, String userId) {
    List<String> ids =
        jdbcTemplate.queryForList(
            "WITH RECURSIVE canon(id, root) AS ("
                + " SELECT id, id FROM editions WHERE merged_into_id IS NULL"
                + " UNION ALL"
                + " SELECT e.id, c.root FROM editions e JOIN canon c ON e.merged_into_id = c.id"
                + ")"
                + " SELECT DISTINCT e.id FROM editions e JOIN flavours f ON f.id = e.flavour_id"
                + " JOIN canon c ON c.id = e.id"
                + " WHERE f.brand_id = ? AND f.deleted_at IS NULL AND e.deleted_at IS NULL"
                + " AND e.merged_into_id IS NULL"
                + " AND EXISTS (SELECT 1 FROM finds fi JOIN users u ON u.id = fi.user_id JOIN canon"
                + " src ON src.id = fi.edition_id JOIN editions se ON se.id = src.id WHERE"
                + " src.root = c.id AND se.deleted_at IS NULL AND fi.user_id = ? AND"
                + " u.disabled_at IS NULL AND u.deleted_at IS NULL)",
            String.class,
            brandId,
            userId);
    return new HashSet<>(ids);
  }
}
