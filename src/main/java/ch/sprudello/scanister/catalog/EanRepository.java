package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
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
