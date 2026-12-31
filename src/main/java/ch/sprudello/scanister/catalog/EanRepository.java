package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Repository for the multi-target {@code eans} table (E11-S5): one code may have several rows, each
 * pointing at exactly one flavour or one edition. The internal row {@code id} is never exposed to
 * callers; deterministic ordering is applied per query.
 */
@Repository
public class EanRepository {

  private final JdbcTemplate jdbcTemplate;

  public EanRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** One EAN target row. The internal {@code id} is intentionally not part of the record. */
  public record EanRecord(
      String code,
      String flavourId,
      String editionId,
      String source,
      String createdBy,
      Instant createdAt) {}

  private static final RowMapper<EanRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new EanRecord(
              rs.getString("code"),
              rs.getString("flavour_id"),
              rs.getString("edition_id"),
              rs.getString("source"),
              rs.getString("created_by"),
              Timestamps.parse(rs.getString("created_at")));

  /**
   * All target rows for one code, deterministically ordered: created_at ASC, flavour targets before
   * edition targets, then COALESCE(flavour_id, edition_id) ASC (the same string tie-break the
   * service comparator uses), then id ASC.
   */
  public List<EanRecord> findByCode(String code) {
    return jdbcTemplate.query(
        "SELECT * FROM eans WHERE code = ?"
            + " ORDER BY created_at ASC, CASE WHEN flavour_id IS NOT NULL THEN 0 ELSE 1 END ASC,"
            + " COALESCE(flavour_id, edition_id) ASC, id ASC",
        ROW_MAPPER,
        code);
  }

  /** All EAN rows ordered by code, created_at, target id and row id (for sync delta). */
  public List<EanRecord> findAll() {
    return jdbcTemplate.query(
        "SELECT * FROM eans ORDER BY code ASC, created_at ASC,"
            + " COALESCE(flavour_id, edition_id) ASC, id ASC",
        ROW_MAPPER);
  }

  /** Maximum number of bind variables in one {@code IN (...)} query. */
  private static final int MAX_IN_BINDINGS = 500;

  /** Splits values into chunks of at most {@link #MAX_IN_BINDINGS} for batched queries. */
  private static List<List<String>> chunkIds(List<String> values) {
    List<List<String>> chunks = new java.util.ArrayList<>();
    for (int start = 0; start < values.size(); start += MAX_IN_BINDINGS) {
      chunks.add(values.subList(start, Math.min(start + MAX_IN_BINDINGS, values.size())));
    }
    return chunks;
  }

  /**
   * All target rows for the given codes, deterministically ordered by code, created_at ASC, flavour
   * targets before edition targets, then COALESCE(flavour_id, edition_id) ASC (the same string
   * tie-break the service comparator uses), then id ASC; empty list for empty codes. Codes are
   * queried in chunks of 500.
   */
  public List<EanRecord> findByCodes(Collection<String> codes) {
    if (codes == null || codes.isEmpty()) {
      return List.of();
    }
    List<EanRecord> result = new java.util.ArrayList<>();
    for (List<String> chunk : chunkIds(List.copyOf(codes))) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      result.addAll(
          jdbcTemplate.query(
              "SELECT * FROM eans WHERE code IN ("
                  + placeholders
                  + ") ORDER BY code ASC, created_at ASC,"
                  + " CASE WHEN flavour_id IS NOT NULL THEN 0 ELSE 1 END ASC,"
                  + " COALESCE(flavour_id, edition_id) ASC, id ASC",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  /**
   * EANs pointing at the given edition ids ordered by code, created_at and id; empty list for empty
   * input. Edition ids are queried in chunks of 500.
   */
  public List<EanRecord> findByEditionIds(Collection<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return List.of();
    }
    List<EanRecord> result = new java.util.ArrayList<>();
    for (List<String> chunk : chunkIds(List.copyOf(editionIds))) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      result.addAll(
          jdbcTemplate.query(
              "SELECT * FROM eans WHERE edition_id IN ("
                  + placeholders
                  + ") ORDER BY code ASC, created_at ASC, id ASC",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  /** EANs pointing at the given flavour ids ordered by code, created_at and id. */
  public List<EanRecord> findByFlavourIds(Collection<String> flavourIds) {
    if (flavourIds == null || flavourIds.isEmpty()) {
      return List.of();
    }
    List<EanRecord> result = new java.util.ArrayList<>();
    for (List<String> chunk : chunkIds(List.copyOf(flavourIds))) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      result.addAll(
          jdbcTemplate.query(
              "SELECT * FROM eans WHERE flavour_id IN ("
                  + placeholders
                  + ") ORDER BY code ASC, created_at ASC, id ASC",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  /** Inserts one target row with a freshly generated UUID id. */
  public void insert(
      String code,
      String flavourId,
      String editionId,
      String source,
      String createdBy,
      Instant now) {
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, flavour_id, edition_id, source, created_by, created_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        code,
        flavourId,
        editionId,
        source,
        createdBy,
        Timestamps.format(now));
  }

  /** Deletes every target row for the given code. */
  public void deleteByCode(String code) {
    jdbcTemplate.update("DELETE FROM eans WHERE code = ?", code);
  }
}
