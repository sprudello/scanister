package ch.sprudello.scanister.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

class AccountDeletionMigrationTest {

  private static final String TS = "2026-01-01T00:00:00.000Z";

  @Test
  void upgradeFrom19PreservesUsersAndAllowsDuplicateDeletedNames() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e9s1-upgrade-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("19")
              .load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(19);

      insertUser(dataSource, "u1", "Alice");
      insertUser(dataSource, "u2", "Bob");
      update(dataSource, "UPDATE users SET deleted_at = ? WHERE id = 'u1'", TS);

      Flyway latest =
          Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(1);

      assertThat(count(dataSource, "SELECT COUNT(*) FROM users")).isEqualTo(2);
      // Legacy deleted row is anonymised by V20; the active user keeps their name.
      assertThat(
              queryRow(dataSource, "SELECT display_name FROM users WHERE id = 'u1'")
                  .get("display_name"))
          .isEqualTo("Former member");
      assertThat(
              queryRow(dataSource, "SELECT disabled_at FROM users WHERE id = 'u1'")
                  .get("disabled_at"))
          .isEqualTo(TS);
      assertThat(
              queryRow(dataSource, "SELECT display_name FROM users WHERE id = 'u2'")
                  .get("display_name"))
          .isEqualTo("Bob");

      // Two deleted rows may share the anonymised name.
      update(
          dataSource,
          "UPDATE users SET display_name = 'Former member', deleted_at = ? WHERE id = 'u2'",
          TS);
      assertThat(
              count(dataSource, "SELECT COUNT(*) FROM users WHERE display_name = 'Former member'"))
          .isEqualTo(2);

      // A new active user may reuse a deleted user's old name.
      insertUser(dataSource, "u3", "Alice");
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void freshDatabaseMigratesTo20AndRejectsDuplicateActiveNamesCaseInsensitively() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e9s1-fresh-", ".db");
    try (Connection connection = openConnection(dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(20);

      insertUser(dataSource, "u1", "Alice");
      assertThrows(SQLException.class, () -> insertUser(dataSource, "u2", "ALICE"));
      // Deleting the first user frees the name for a new active user.
      update(dataSource, "UPDATE users SET deleted_at = ? WHERE id = 'u1'", TS);
      insertUser(dataSource, "u2", "alice");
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

  private static java.util.Map<String, Object> queryRow(DataSource dataSource, String sql) {
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement();
        var rs = statement.executeQuery(sql)) {
      assertThat(rs.next()).isTrue();
      java.util.Map<String, Object> row = new java.util.LinkedHashMap<>();
      var meta = rs.getMetaData();
      for (int i = 1; i <= meta.getColumnCount(); i++) {
        row.put(meta.getColumnLabel(i), rs.getObject(i));
      }
      return row;
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    }
  }

  private static int count(DataSource dataSource, String sql) {
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement();
        var rs = statement.executeQuery(sql)) {
      assertThat(rs.next()).isTrue();
      return ((Number) rs.getObject(1)).intValue();
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    }
  }

  private static void deleteDbFiles(Path dbFile) throws IOException {
    Files.deleteIfExists(dbFile);
    Files.deleteIfExists(Path.of(dbFile + "-wal"));
    Files.deleteIfExists(Path.of(dbFile + "-shm"));
  }
}
