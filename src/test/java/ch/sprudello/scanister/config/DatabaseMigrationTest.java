package ch.sprudello.scanister.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.zaxxer.hikari.HikariDataSource;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest
class DatabaseMigrationTest {

  private static final Path DB_FILE = createTempFile();

  @Autowired private DataSource dataSource;

  @Autowired private JdbcTemplate jdbcTemplate;

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void freshMigrationCreatesSchemaAndPragmas() {
    String schemaVersion =
        jdbcTemplate.queryForObject(
            "SELECT value FROM app_metadata WHERE key = 'schema_version'", String.class);
    assertThat(schemaVersion).isEqualTo("1");

    Integer foreignKeys = jdbcTemplate.queryForObject("PRAGMA foreign_keys", Integer.class);
    assertThat(foreignKeys).isEqualTo(1);

    String journalMode = jdbcTemplate.queryForObject("PRAGMA journal_mode", String.class);
    assertThat(journalMode).isEqualTo("wal");

    Integer synchronous = jdbcTemplate.queryForObject("PRAGMA synchronous", Integer.class);
    assertThat(synchronous).isEqualTo(1);

    Integer busyTimeout = jdbcTemplate.queryForObject("PRAGMA busy_timeout", Integer.class);
    assertThat(busyTimeout).isEqualTo(5000);

    HikariDataSource hikari = (HikariDataSource) dataSource;
    assertThat(hikari.getMaximumPoolSize()).isEqualTo(1);
  }

  @Test
  void restartDoesNotReapplyMigrations() {
    Flyway flyway =
        Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
    var result = flyway.migrate();
    assertThat(result.migrationsExecuted).isEqualTo(0);

    Integer schemaVersionCount =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM app_metadata WHERE key = 'schema_version'", Integer.class);
    assertThat(schemaVersionCount).isEqualTo(1);

    var info = flyway.info();
    assertThat(info.applied())
        .anySatisfy(migration -> {
          assertThat(migration.getVersion().getVersion()).isEqualTo("1");
          assertThat(migration.getState().isApplied()).isTrue();
        });
  }

  @Test
  void foreignKeysAreEnforced() {
    jdbcTemplate.execute("CREATE TABLE parent (id TEXT PRIMARY KEY)");
    jdbcTemplate.execute(
        "CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES parent(id))");

    try {
      jdbcTemplate.update("INSERT INTO parent (id) VALUES ('p1')");
      assertThrows(
          DataAccessException.class,
          () -> jdbcTemplate.update("INSERT INTO child (id, parent_id) VALUES ('c1', 'unknown')"));
    } finally {
      jdbcTemplate.execute("DROP TABLE child");
      jdbcTemplate.execute("DROP TABLE parent");
    }
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
