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
 * E11-S5 package P1: verifies the V15 eans rebuild on a temp SQLite database. Seeds a pre-V15
 * catalogue (target 14), migrates to 15 and checks that every row is preserved losslessly, that the
 * same code can now have multiple targets, and that the new partial unique indexes and CHECK
 * constraints behave as expected. Plain JUnit with Flyway + JDBC on its own file: no app DB
 * involved.
 */
class EanMigrationTest {

  private static final String TS = "2026-01-01T00:00:00.000Z";

  @Test
  void migrationPreservesRowsAndEnablesMultipleTargets() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e11s5-", ".db");
    try (Connection connection = DriverManager.getConnection("jdbc:sqlite:" + dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("14")
              .load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(14);

      seedPreV15Catalogue(dataSource);

      // Migrate to 15 only.
      Flyway latest =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("15")
              .load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(1);

      // Every row preserved exactly by columns and id non-null unique.
      List<Map<String, Object>> rows = queryRows(dataSource, "SELECT * FROM eans");
      assertThat(rows).hasSize(4);
      for (Map<String, Object> row : rows) {
        assertThat(row.get("id")).isNotNull();
        assertThat(row.get("code")).isNotNull();
        assertThat(row.get("source")).isNotNull();
        assertThat(row.get("created_by")).isNotNull();
        assertThat(row.get("created_at")).isNotNull();
      }

      // Flavour target row.
      Map<String, Object> flavourRow =
          queryRow(dataSource, "SELECT * FROM eans WHERE code = '12345678'");
      assertThat(flavourRow)
          .containsEntry("flavour_id", "fa")
          .containsEntry("edition_id", null)
          .containsEntry("source", "OURS")
          .containsEntry("created_by", "u1")
          .containsEntry("created_at", TS);

      // Edition target row.
      Map<String, Object> editionRow =
          queryRow(dataSource, "SELECT * FROM eans WHERE code = '123456789012'");
      assertThat(editionRow)
          .containsEntry("flavour_id", null)
          .containsEntry("edition_id", "ea1")
          .containsEntry("source", "OPEN_FOOD_FACTS")
          .containsEntry("created_by", "u2")
          .containsEntry("created_at", TS);

      // Same code can now have a second edition target.
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
              + " VALUES (?, '123456789012', 'ea2', 'OURS', 'u1', ?)",
          "new-edition-1",
          TS);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM eans WHERE code = '123456789012'"))
          .isEqualTo(2);

      // Same code can now have a second flavour target.
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO eans (id, code, flavour_id, source, created_by, created_at)"
              + " VALUES (?, '12345678', 'fb', 'OURS', 'u1', ?)",
          "new-flavour-1",
          TS);
      assertThat(count(dataSource, "SELECT COUNT(*) FROM eans WHERE code = '12345678'"))
          .isEqualTo(2);

      // Unique partial indexes reject duplicate (code, edition_id).
      SQLException ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO eans (id, code, edition_id, source, created_by, created_at)"
                          + " VALUES (?, '123456789012', 'ea2', 'OURS', 'u1', ?)",
                      "dup-edition",
                      TS));
      assertThat(ex.getMessage()).contains("UNIQUE constraint failed");

      // Unique partial indexes reject duplicate (code, flavour_id).
      ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO eans (id, code, flavour_id, source, created_by, created_at)"
                          + " VALUES (?, '12345678', 'fb', 'OURS', 'u1', ?)",
                      "dup-flavour",
                      TS));
      assertThat(ex.getMessage()).contains("UNIQUE constraint failed");

      // CHECK rejects both targets.
      ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO eans (id, code, flavour_id, edition_id, source, created_by,"
                          + " created_at) VALUES (?, '99999999', 'fa', 'ea1', 'OURS', 'u1', ?)",
                      "both-targets",
                      TS));
      assertThat(ex.getMessage()).contains("CHECK constraint failed");

      // CHECK rejects neither target.
      ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO eans (id, code, source, created_by, created_at)"
                          + " VALUES (?, '88888888', 'OURS', 'u1', ?)",
                      "no-targets",
                      TS));
      assertThat(ex.getMessage()).contains("CHECK constraint failed");

      // CHECK rejects invalid code (wrong length or non-digit).
      ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO eans (id, code, flavour_id, source, created_by, created_at)"
                          + " VALUES (?, '12345', 'fa', 'OURS', 'u1', ?)",
                      "bad-code-1",
                      TS));
      assertThat(ex.getMessage()).contains("CHECK constraint failed");

      ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO eans (id, code, flavour_id, source, created_by, created_at)"
                          + " VALUES (?, 'abcdefgh', 'fa', 'OURS', 'u1', ?)",
                      "bad-code-2",
                      TS));
      assertThat(ex.getMessage()).contains("CHECK constraint failed");

      // Indexes exist.
      assertThat(indexExists(dataSource, "idx_eans_code")).isTrue();
      assertThat(indexExists(dataSource, "idx_eans_flavour_id")).isTrue();
      assertThat(indexExists(dataSource, "idx_eans_edition_id")).isTrue();
      assertThat(indexExists(dataSource, "idx_eans_code_flavour")).isTrue();
      assertThat(indexExists(dataSource, "idx_eans_code_edition")).isTrue();
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  /** Seeds a pre-V15 catalogue with the shapes V15 must handle. */
  private static void seedPreV15Catalogue(DataSource dataSource) {
    // Users (admin + member).
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO users (id, display_name, role, created_at) VALUES ('u1', 'Admin', 'ADMIN', ?)",
        TS);
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO users (id, display_name, role, created_at) VALUES ('u2', 'Member',"
            + " 'MEMBER', ?)",
        TS);

    // Brands and flavours.
    insertBrand(dataSource, "b1", "Brand A");
    insertFlavour(dataSource, "fa", "b1", "Flavour A");
    insertFlavour(dataSource, "fb", "b1", "Flavour B");

    // Editions.
    insertEdition(dataSource, "ea1", "fa", "Standard", "standard");
    insertEdition(dataSource, "ea2", "fa", "Limited Edition", "limited edition");

    // Pre-V15 EAN rows: one flavour target, one edition target with various source/createdBy.
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO eans (code, flavour_id, edition_id, source, created_by, created_at)"
            + " VALUES ('12345678', 'fa', NULL, 'OURS', 'u1', ?)",
        TS);
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO eans (code, flavour_id, edition_id, source, created_by, created_at)"
            + " VALUES ('123456789012', NULL, 'ea1', 'OPEN_FOOD_FACTS', 'u2', ?)",
        TS);

    // A row with merged/deleted state (editions can be soft-deleted or merged; eans stays).
    insertEdition(dataSource, "ea3", "fa", "Old Edition", "old edition");
    jdbcTemplateUpdate(
        dataSource, "UPDATE editions SET deleted_at = ?, deleted_by = 'u1' WHERE id = 'ea3'");
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO eans (code, flavour_id, edition_id, source, created_by, created_at)"
            + " VALUES ('87654321', NULL, 'ea3', 'OURS', 'u1', ?)",
        TS);

    // A 13-digit code.
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO eans (code, flavour_id, edition_id, source, created_by, created_at)"
            + " VALUES ('1234567890123', 'fb', NULL, 'OURS', 'u2', ?)",
        TS);
  }

  private static void insertBrand(DataSource dataSource, String id, String name) {
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at,"
            + " updated_at) VALUES (?, ?, ?, 'OURS', 'u1', ?, ?)",
        id,
        name,
        name.toLowerCase(java.util.Locale.ROOT),
        TS,
        TS);
  }

  private static void insertFlavour(DataSource dataSource, String id, String brandId, String name) {
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', 'u1', ?, ?)",
        id,
        brandId,
        name,
        name.toLowerCase(java.util.Locale.ROOT),
        TS,
        TS);
  }

  private static void insertEdition(
      DataSource dataSource, String id, String flavourId, String name, String normalizedName) {
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', 'u1', ?, ?)",
        id,
        flavourId,
        name,
        normalizedName,
        TS,
        TS);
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
