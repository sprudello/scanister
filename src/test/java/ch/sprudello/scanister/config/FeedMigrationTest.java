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

/**
 * E7-S1 package A: verifies the V17 feed_events migration on a temp SQLite database. Plain JUnit
 * with Flyway + JDBC on its own file: no app DB involved.
 */
class FeedMigrationTest {

  private static final String TS = "2026-01-01T00:00:00.000Z";

  @Test
  void upgradeFrom16PreservesRowsAndCreatesFeedEvents() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e7s1-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("16")
              .load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(16);
      assertThat(tableExists(dataSource, "feed_events")).isFalse();

      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO users (id, display_name, role, created_at) VALUES ('u1', 'Admin', 'ADMIN', ?)",
          TS);
      insertAchievement(dataSource, "FIRST_CAN");
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO user_achievements (user_id, achievement_code, earned_at, trigger_event_id)"
              + " VALUES ('u1', 'FIRST_CAN', ?, NULL)",
          TS);

      Flyway latest =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("17")
              .load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(1);

      assertThat(tableExists(dataSource, "feed_events")).isTrue();
      assertThat(indexExists(dataSource, "idx_feed_events_created_at")).isTrue();
      assertThat(indexExists(dataSource, "idx_feed_events_actor_user_id")).isTrue();
      for (String column :
          List.of(
              "id",
              "type",
              "actor_user_id",
              "actor_name_snapshot",
              "edition_id",
              "edition_name_snapshot",
              "meta_json",
              "created_at")) {
        assertThat(columnExists(dataSource, "feed_events", column)).isTrue();
      }

      // Pre-existing rows preserved by the upgrade.
      assertThat(queryRow(dataSource, "SELECT * FROM users WHERE id = 'u1'"))
          .containsEntry("display_name", "Admin")
          .containsEntry("role", "ADMIN");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM achievements")).isEqualTo(1);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isEqualTo(1);
      assertThat(queryRow(dataSource, "SELECT * FROM user_achievements WHERE user_id = 'u1'"))
          .containsEntry("achievement_code", "FIRST_CAN")
          .containsEntry("earned_at", TS)
          .containsEntry("trigger_event_id", null);

      // Feed events can be written after the upgrade, with the meta_json default.
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, created_at)"
              + " VALUES ('e1', 'FIND', 'u1', 'Admin', ?)",
          TS);
      assertThat(queryRow(dataSource, "SELECT * FROM feed_events WHERE id = 'e1'"))
          .containsEntry("type", "FIND")
          .containsEntry("actor_user_id", "u1")
          .containsEntry("actor_name_snapshot", "Admin")
          .containsEntry("edition_id", null)
          .containsEntry("meta_json", "{}")
          .containsEntry("created_at", TS);

      // CHECK constraint rejects unknown event types.
      SQLException ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO feed_events (id, type, actor_name_snapshot, created_at)"
                          + " VALUES ('e2', 'UNKNOWN', 'Admin', ?)",
                      TS));
      assertThat(ex.getMessage()).contains("CHECK constraint failed");
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void freshDatabaseMigratesTo19WithEmptyFeedEvents() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e7s1-fresh-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(19);

      assertThat(tableExists(dataSource, "feed_events")).isTrue();
      assertThat(indexExists(dataSource, "idx_feed_events_created_at")).isTrue();
      assertThat(indexExists(dataSource, "idx_feed_events_actor_user_id")).isTrue();
      assertThat(count(dataSource, "SELECT COUNT(*) FROM feed_events")).isZero();
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  private static Connection openConnection(Path dbFile) throws SQLException {
    Connection connection = DriverManager.getConnection("jdbc:sqlite:" + dbFile);
    try (var statement = connection.createStatement()) {
      statement.execute("PRAGMA foreign_keys = ON");
    }
    return connection;
  }

  private static void insertAchievement(DataSource dataSource, String code) {
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO achievements (code, name, description, icon, tier, secret, rule_type,"
            + " rule_config, active, sort_order) VALUES (?, 'First Can', 'Own 1 edition', 'can',"
            + " 'BRONZE', 0, 'OWNED_COUNT', '{\"target\":1}', 1, 1)",
        code);
  }

  private static int jdbcTemplateUpdate(DataSource dataSource, String sql, Object... args) {
    try (var connection = dataSource.getConnection();
        var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < args.length; i++) {
        statement.setObject(i + 1, args[i]);
      }
      return statement.executeUpdate();
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    }
  }

  /** Like {@link #jdbcTemplateUpdate} but lets SQLException propagate to the caller. */
  private static int rawJdbcUpdate(DataSource dataSource, String sql, Object... args)
      throws SQLException {
    try (var connection = dataSource.getConnection();
        var statement = connection.prepareStatement(sql)) {
      for (int i = 0; i < args.length; i++) {
        statement.setObject(i + 1, args[i]);
      }
      return statement.executeUpdate();
    }
  }

  private static List<Map<String, Object>> queryRows(DataSource dataSource, String sql) {
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement();
        var rs = statement.executeQuery(sql)) {
      var meta = rs.getMetaData();
      java.util.List<Map<String, Object>> rows = new java.util.ArrayList<>();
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

  private static boolean columnExists(DataSource dataSource, String table, String column) {
    return count(
            dataSource,
            "SELECT COUNT(*) FROM pragma_table_info('" + table + "') WHERE name = '" + column + "'")
        > 0;
  }

  private static boolean indexExists(DataSource dataSource, String index) {
    return count(
            dataSource,
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = '" + index + "'")
        > 0;
  }

  private static void deleteDbFiles(Path dbFile) throws IOException {
    Files.deleteIfExists(dbFile);
    Files.deleteIfExists(Path.of(dbFile + "-wal"));
    Files.deleteIfExists(Path.of(dbFile + "-shm"));
  }
}
