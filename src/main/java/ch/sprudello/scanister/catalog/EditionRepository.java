package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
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

  private final JdbcTemplate jdbcTemplate;

  public EditionRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record EditionRecord(
      String id,
      String flavourId,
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

  public String insert(
      String flavourId,
      String name,
      String normalizedName,
      String source,
      String createdBy,
      Instant now) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        flavourId,
        name,
        normalizedName,
        source,
        createdBy,
        Timestamps.format(now),
        Timestamps.format(now));
    return id;
  }

  /** Edition ids of the flavour that have a find by the given user (single query, no N+1). */
  public Set<String> findEditionIdsOwnedByUserInFlavour(String flavourId, String userId) {
    List<String> ids =
        jdbcTemplate.queryForList(
            "SELECT DISTINCT e.id FROM editions e WHERE e.flavour_id = ? AND EXISTS (SELECT 1 FROM finds fi WHERE fi.edition_id = e.id AND fi.user_id = ?)",
            String.class,
            flavourId,
            userId);
    return new HashSet<>(ids);
  }
}
