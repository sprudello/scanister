package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class EanRepository {

  private final JdbcTemplate jdbcTemplate;

  public EanRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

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

  public Optional<EanRecord> findByCode(String code) {
    List<EanRecord> results =
        jdbcTemplate.query("SELECT * FROM eans WHERE code = ?", ROW_MAPPER, code);
    return results.stream().findFirst();
  }

  /** All EANs ordered by code (for sync delta). */
  public List<EanRecord> findAll() {
    return jdbcTemplate.query("SELECT * FROM eans ORDER BY code", ROW_MAPPER);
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

  /** EANs with the given codes; empty list for empty codes. Codes are queried in chunks of 500. */
  public List<EanRecord> findByCodes(Collection<String> codes) {
    if (codes == null || codes.isEmpty()) {
      return List.of();
    }
    List<EanRecord> result = new java.util.ArrayList<>();
    for (List<String> chunk : chunkIds(List.copyOf(codes))) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      result.addAll(
          jdbcTemplate.query(
              "SELECT * FROM eans WHERE code IN (" + placeholders + ")",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  /**
   * EANs pointing at the given edition ids ordered by code; empty list for empty input. Edition ids
   * are queried in chunks of 500.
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
              "SELECT * FROM eans WHERE edition_id IN (" + placeholders + ") ORDER BY code",
              ROW_MAPPER,
              chunk.toArray()));
    }
    return result;
  }

  public void insert(
      String code,
      String flavourId,
      String editionId,
      String source,
      String createdBy,
      Instant now) {
    jdbcTemplate.update(
        "INSERT INTO eans (code, flavour_id, edition_id, source, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        code,
        flavourId,
        editionId,
        source,
        createdBy,
        Timestamps.format(now));
  }
}
