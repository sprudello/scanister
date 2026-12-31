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

/** E7-S4: verifies the V18 notification_preferences migration on a temp SQLite database. */
class NotificationPreferencesMigrationTest {

  private static final String TS = "2026-01-01T00:00:00.000Z";

  @Test
  void freshDatabaseMigratesTo19WithNotificationPreferences() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e7s4-fresh-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(19);

      assertThat(tableExists(dataSource, "notification_preferences")).isTrue();
      assertThat(columnNames(dataSource, "notification_preferences"))
          .containsExactly(
              "user_id",
              "discoveries",
              "finds",
              "achievements",
              "ranking",
              "last_notified_at",
              "last_notified_rowid");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM notification_preferences")).isZero();
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void upgradeFrom17PreservesExistingDataAndCreatesNotificationPreferences() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e7s4-upgrade-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("17")
              .load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(17);
      assertThat(tableExists(dataSource, "notification_preferences")).isFalse();

      insertUser(dataSource, "u1", "Alice");
      update(
          dataSource,
          "INSERT INTO brands (id, name, normalized_name, created_by, created_at, updated_at)"
              + " VALUES ('b1', 'Brand', 'brand', 'u1', ?, ?)",
          TS,
          TS);
      update(
          dataSource,
          "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, created_at)"
              + " VALUES ('e1', 'FIND', 'u1', 'Alice', ?)",
          TS);

      Flyway latest =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("18")
              .load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(1);

      assertThat(tableExists(dataSource, "notification_preferences")).isTrue();
      assertThat(columnNames(dataSource, "notification_preferences"))
          .containsExactly(
              "user_id",
              "discoveries",
              "finds",
              "achievements",
              "ranking",
              "last_notified_at",
              "last_notified_rowid");
      // No preferences rows are auto-created for existing users.
      assertThat(count(dataSource, "SELECT COUNT(*) FROM notification_preferences")).isZero();
      // Pre-existing user, catalog and feed data preserved by the upgrade.
      assertThat(queryRow(dataSource, "SELECT * FROM users WHERE id = 'u1'"))
          .containsEntry("display_name", "Alice");
      assertThat(queryRow(dataSource, "SELECT * FROM brands WHERE id = 'b1'"))
          .containsEntry("name", "Brand");
      assertThat(queryRow(dataSource, "SELECT * FROM feed_events WHERE id = 'e1'"))
          .containsEntry("type", "FIND");
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void defaultsAreOffAndCheckConstraintsRejectOtherValues() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e7s4-defaults-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);
      Flyway.configure()
          .locations("classpath:db/migration")
          .dataSource(dataSource)
          .load()
          .migrate();

      insertUser(dataSource, "u1", "Alice");
      update(dataSource, "INSERT INTO notification_preferences (user_id) VALUES (?)", "u1");
      Map<String, Object> row =
          queryRow(dataSource, "SELECT * FROM notification_preferences WHERE user_id = 'u1'");
      assertThat(row.get("discoveries")).isEqualTo(0);
      assertThat(row.get("finds")).isEqualTo(0);
      assertThat(row.get("achievements")).isEqualTo(0);
      assertThat(row.get("ranking")).isEqualTo(0);
      assertThat(row.get("last_notified_at")).isNull();
      assertThat(row.get("last_notified_rowid")).isNull();

      insertUser(dataSource, "u2", "Bob");
      assertThrows(
          SQLException.class,
          () ->
              update(
                  dataSource,
                  "INSERT INTO notification_preferences (user_id, discoveries) VALUES (?, ?)",
                  "u2",
                  2));
      assertThrows(
          SQLException.class,
          () ->
              update(
                  dataSource,
                  "INSERT INTO notification_preferences (user_id, ranking) VALUES (?, ?)",
                  "u2",
                  -1));
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void deletingUserCascadesPreferences() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e7s4-cascade-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);
      Flyway.configure()
          .locations("classpath:db/migration")
          .dataSource(dataSource)
          .load()
          .migrate();

      insertUser(dataSource, "u1", "Alice");
      update(
          dataSource, "INSERT INTO notification_preferences (user_id, finds) VALUES (?, 1)", "u1");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM notification_preferences")).isEqualTo(1);

      update(dataSource, "DELETE FROM users WHERE id = ?", "u1");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM notification_preferences")).isZero();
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
