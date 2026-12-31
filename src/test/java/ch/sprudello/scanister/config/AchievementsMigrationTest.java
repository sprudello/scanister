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
 * E6-S1 package A: verifies the V16 achievements migration on a temp SQLite database. Plain JUnit
 * with Flyway + JDBC on its own file: no app DB involved.
 */
class AchievementsMigrationTest {

  private static final String TS = "2026-01-01T00:00:00.000Z";

  @Test
  void upgradeFrom15PreservesUserAndCreatesTables() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e6s1-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("15")
              .load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(15);
      assertThat(tableExists(dataSource, "achievements")).isFalse();
      assertThat(tableExists(dataSource, "user_achievements")).isFalse();

      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO users (id, display_name, role, created_at) VALUES ('u1', 'Admin', 'ADMIN', ?)",
          TS);

      Flyway latest =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("16")
              .load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(1);

      assertThat(tableExists(dataSource, "achievements")).isTrue();
      assertThat(tableExists(dataSource, "user_achievements")).isTrue();
      assertThat(indexExists(dataSource, "idx_achievements_active_sort")).isTrue();
      assertThat(indexExists(dataSource, "idx_user_achievements_code")).isTrue();
      for (String column :
          List.of(
              "code",
              "name",
              "description",
              "icon",
              "tier",
              "secret",
              "rule_type",
              "rule_config",
              "active",
              "sort_order")) {
        assertThat(columnExists(dataSource, "achievements", column)).isTrue();
      }
      for (String column :
          List.of("user_id", "achievement_code", "earned_at", "trigger_event_id")) {
        assertThat(columnExists(dataSource, "user_achievements", column)).isTrue();
      }

      // Pre-existing user preserved by the upgrade.
      assertThat(queryRow(dataSource, "SELECT * FROM users WHERE id = 'u1'"))
          .containsEntry("display_name", "Admin")
          .containsEntry("role", "ADMIN");

      // Achievement and earned rows can be written after the upgrade.
      insertAchievement(dataSource, "FIRST_CAN");
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO user_achievements (user_id, achievement_code, earned_at, trigger_event_id)"
              + " VALUES ('u1', 'FIRST_CAN', ?, NULL)",
          TS);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM achievements")).isEqualTo(1);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isEqualTo(1);
      assertThat(queryRow(dataSource, "SELECT * FROM user_achievements WHERE user_id = 'u1'"))
          .containsEntry("achievement_code", "FIRST_CAN")
          .containsEntry("earned_at", TS)
          .containsEntry("trigger_event_id", null);
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void freshDatabaseMigratesTo19WithEmptyAchievementTables() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e6s1-fresh-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(19);

      assertThat(tableExists(dataSource, "achievements")).isTrue();
      assertThat(tableExists(dataSource, "user_achievements")).isTrue();
      assertThat(count(dataSource, "SELECT COUNT(*) FROM achievements")).isZero();
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isZero();
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void primaryKeyPreventsDuplicateUserAchievement() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e6s1-pk-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);
      Flyway.configure()
          .locations("classpath:db/migration")
          .dataSource(dataSource)
          .load()
          .migrate();

      insertUser(dataSource, "u1");
      insertAchievement(dataSource, "FIRST_CAN");
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO user_achievements (user_id, achievement_code, earned_at) VALUES ('u1', 'FIRST_CAN', ?)",
          TS);

      SQLException ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO user_achievements (user_id, achievement_code, earned_at)"
                          + " VALUES ('u1', 'FIRST_CAN', ?)",
                      TS));
      assertThat(ex.getMessage()).contains("UNIQUE constraint failed");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isEqualTo(1);
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void deletingUserOrAchievementCascadesToUserAchievements() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e6s1-cascade-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);
      Flyway.configure()
          .locations("classpath:db/migration")
          .dataSource(dataSource)
          .load()
          .migrate();

      insertUser(dataSource, "u1");
      insertAchievement(dataSource, "FIRST_CAN");
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO user_achievements (user_id, achievement_code, earned_at) VALUES ('u1', 'FIRST_CAN', ?)",
          TS);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isEqualTo(1);

      jdbcTemplateUpdate(dataSource, "DELETE FROM users WHERE id = 'u1'");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isZero();
      assertThat(count(dataSource, "SELECT COUNT(*) FROM achievements")).isEqualTo(1);

      insertUser(dataSource, "u2");
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO user_achievements (user_id, achievement_code, earned_at) VALUES ('u2', 'FIRST_CAN', ?)",
          TS);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isEqualTo(1);

      jdbcTemplateUpdate(dataSource, "DELETE FROM achievements WHERE code = 'FIRST_CAN'");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM user_achievements")).isZero();
      assertThat(count(dataSource, "SELECT COUNT(*) FROM users")).isEqualTo(1);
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

  private static void insertUser(DataSource dataSource, String id) {
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO users (id, display_name, role, created_at) VALUES (?, 'User', 'MEMBER', ?)",
        id,
        TS);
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
