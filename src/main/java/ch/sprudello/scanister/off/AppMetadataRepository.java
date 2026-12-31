package ch.sprudello.scanister.off;

import ch.sprudello.scanister.auth.Timestamps;
import java.time.Clock;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Minimal access to the {@code app_metadata} key/value table (V1 baseline). */
@Repository
public class AppMetadataRepository {

  private final JdbcTemplate jdbcTemplate;
  private final Clock clock;

  public AppMetadataRepository(JdbcTemplate jdbcTemplate, Clock clock) {
    this.jdbcTemplate = jdbcTemplate;
    this.clock = clock;
  }

  public Optional<String> findValue(String key) {
    return jdbcTemplate
        .query(
            "SELECT value FROM app_metadata WHERE key = ?",
            (rs, rowNum) -> rs.getString("value"),
            key)
        .stream()
        .findFirst();
  }

  public void upsert(String key, String value) {
    jdbcTemplate.update(
        "INSERT INTO app_metadata (key, value, updated_at) VALUES (?, ?, ?)"
            + " ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        key,
        value,
        Timestamps.format(clock.instant()));
  }
}
