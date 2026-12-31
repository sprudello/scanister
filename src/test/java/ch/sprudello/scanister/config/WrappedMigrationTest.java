package ch.sprudello.scanister.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

/** E8-S1: verifies the V19 wrapped_snapshots migration on a temp SQLite database. */
class WrappedMigrationTest {

  private static final String TS = "2026-01-01T00:00:00.000Z";

  @Test
  void upgradeFrom18PreservesRowsAndCreatesWrappedSnapshots() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e8s1-upgrade-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("18")
              .load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(18);
      assertThat(tableExists(dataSource, "wrapped_snapshots")).isFalse();

      insertUser(dataSource, "u1", "Alice");
      update(dataSource, "INSERT INTO notification_preferences (user_id, finds) VALUES ('u1', 1)");

      Flyway latest =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("19")
              .load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(1);

      assertThat(tableExists(dataSource, "wrapped_snapshots")).isTrue();
      assertThat(columnNames(dataSource, "wrapped_snapshots"))
          .containsExactly("user_id", "year", "payload_json", "created_at");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM wrapped_snapshots")).isZero();

      // Pre-existing rows preserved by the upgrade.
      assertThat(queryRow(dataSource, "SELECT * FROM users WHERE id = 'u1'"))
          .containsEntry("display_name", "Alice");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM notification_preferences")).isEqualTo(1);

      // Snapshots can be written after the upgrade.
      update(
          dataSource,
          "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at)"
              + " VALUES ('u1', 2025, '{\"year\":2025}', ?)",
          TS);
      assertThat(queryRow(dataSource, "SELECT * FROM wrapped_snapshots WHERE user_id = 'u1'"))
          .containsEntry("year", 2025)
          .containsEntry("payload_json", "{\"year\":2025}")
          .containsEntry("created_at", TS);
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void freshDatabaseMigratesTo20WithWrappedSnapshots() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e8s1-fresh-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(20);

      assertThat(tableExists(dataSource, "wrapped_snapshots")).isTrue();
      assertThat(columnNames(dataSource, "wrapped_snapshots"))
          .containsExactly("user_id", "year", "payload_json", "created_at");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM wrapped_snapshots")).isZero();
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void primaryKeyPreventsDuplicateSnapshotForSameUserAndYear() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e8s1-pk-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);
      Flyway.configure()
          .locations("classpath:db/migration")
          .dataSource(dataSource)
          .load()
          .migrate();

      insertUser(dataSource, "u1", "Alice");
      update(
          dataSource,
          "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at)"
              + " VALUES ('u1', 2025, '{}', ?)",
          TS);
      assertThrows(
          SQLException.class,
          () ->
              update(
                  dataSource,
                  "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at)"
                      + " VALUES ('u1', 2025, '{}', ?)",
                  TS));
      // A different year for the same user is allowed.
      update(
          dataSource,
          "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at)"
              + " VALUES ('u1', 2024, '{}', ?)",
          TS);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM wrapped_snapshots")).isEqualTo(2);
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void deletingUserCascadesSnapshots() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e8s1-cascade-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);
      Flyway.configure()
          .locations("classpath:db/migration")
          .dataSource(dataSource)
          .load()
          .migrate();

      insertUser(dataSource, "u1", "Alice");
      update(
          dataSource,
          "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at)"
              + " VALUES ('u1', 2025, '{}', ?)",
          TS);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM wrapped_snapshots")).isEqualTo(1);

      update(dataSource, "DELETE FROM users WHERE id = ?", "u1");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM wrapped_snapshots")).isZero();
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  private static void insertUser(DataSource dataSource, String id, String name)
      throws SQLException {
    update(
        dataSource,
        "INSERT INTO users (id, display_name, role, created_at) VALUES (?, ?, 'MEMBER', ?)",
        id,
        name,
        TS);
  }

  private static Connection openConnection(Path dbFile) throws SQLException {
    Connection connection = DriverManager.getConnection("jdbc:sqlite:" + dbFile);
    try (var statement = connection.createStatement()) {
      statement.execute("PRAGMA foreign_keys = ON");
    }
    return connection;
  }

  private static void update(DataSource dataSource, String sql, Object... args)
      throws SQLException {
    try (var connection = dataSource.getConnection();
        var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < args.length; i++) {
        statement.setObject(i + 1, args[i]);
      }
      statement.executeUpdate();
    }
  }

  private static List<String> columnNames(DataSource dataSource, String table) {
    return queryRows(dataSource, "SELECT name FROM pragma_table_info('" + table + "') ORDER BY cid")
        .stream()
        .map(row -> (String) row.get("name"))
        .toList();
  }

  private static List<Map<String, Object>> queryRows(DataSource dataSource, String sql) {
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement();
        var rs = statement.executeQuery(sql)) {
      var meta = rs.getMetaData();
      List<Map<String, Object>> rows = new java.util.ArrayList<>();
      while (rs.next()) {
        Map<String, Object> row = new java.util.LinkedHashMap<>();
        for (int i = 1; i <= meta.getColumnCount(); i++) {
          row.put(meta.getColumnLabel(i), rs.getObject(i));
        }
        rows.add(row);
      }
      return rows;
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    }
  }

  private static Map<String, Object> queryRow(DataSource dataSource, String sql) {
    List<Map<String, Object>> rows = queryRows(dataSource, sql);
    assertThat(rows).hasSize(1);
    return rows.get(0);
  }

  private static int count(DataSource dataSource, String sql) {
    List<Map<String, Object>> rows = queryRows(dataSource, sql);
    return ((Number) rows.get(0).values().iterator().next()).intValue();
  }

  private static boolean tableExists(DataSource dataSource, String table) {
    return count(
            dataSource,
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = '" + table + "'")
        > 0;
  }

  private static void deleteDbFiles(Path dbFile) throws IOException {
    Files.deleteIfExists(dbFile);
    Files.deleteIfExists(Path.of(dbFile + "-wal"));
    Files.deleteIfExists(Path.of(dbFile + "-shm"));
  }
}
