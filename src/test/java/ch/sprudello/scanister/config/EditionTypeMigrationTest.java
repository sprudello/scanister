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
 * E11-S3 package A: verifies the V13 edition-type migration on a temp SQLite database. Seeds a
 * pre-V13 catalogue (target 12), runs the dry report query, migrates to 13 and checks conversion,
 * report contents, sync delta rows and data preservation; plus a fresh-DB check of column default,
 * CHECK constraint and index. Plain JUnit with Flyway + JDBC on its own file: no app DB involved.
 */
class EditionTypeMigrationTest {

  private static final String TS = "2026-01-01T00:00:00.000Z";

  /** Dry-run report query, identical to the one inside V13 (run before the migration exists). */
  private static final String DRY_REPORT_SQL =
      "SELECT e.flavour_id AS flavour_id,"
          + " br.id AS brand_id, br.name AS brand_name, fl.name AS flavour_name,"
          + " group_concat(e.id) AS edition_ids, group_concat(e.name) AS edition_names,"
          + " COUNT(*) AS edition_count,"
          + " SUM(CASE WHEN e.deleted_at IS NULL THEN 1 ELSE 0 END) AS active_count"
          + " FROM editions e JOIN flavours fl ON fl.id = e.flavour_id"
          + " JOIN brands br ON br.id = fl.brand_id"
          + " WHERE e.normalized_name = 'standard' OR lower(trim(e.name)) = 'standard'"
          + " GROUP BY e.flavour_id, br.id, br.name, fl.name HAVING COUNT(*) > 1";

  @Test
  void migrationConvertsStandardEditionsReportsDuplicatesAndKeepsData() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e11s3-", ".db");
    try (Connection connection = DriverManager.getConnection("jdbc:sqlite:" + dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("12")
              .load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(12);

      seedPreV13Catalogue(dataSource);

      // Dry run before V13 exists: the report query finds only flavour C and nothing changes.
      List<Map<String, Object>> dryRows = queryRows(dataSource, DRY_REPORT_SQL);
      assertThat(dryRows).hasSize(1);
      assertThat(dryRows.get(0))
          .containsEntry("flavour_id", "fc")
          .containsEntry("brand_id", "b3")
          .containsEntry("brand_name", "Brand C")
          .containsEntry("flavour_name", "Flavour C")
          .containsEntry("edition_count", 2)
          .containsEntry("active_count", 1);
      assertThat((String) dryRows.get(0).get("edition_ids")).contains("ec1").contains("ec2");
      assertThat((String) dryRows.get(0).get("edition_names"))
          .contains("Standard")
          .contains("standard");

      assertThat(tableExists(dataSource, "edition_standard_migration_report")).isFalse();
      assertThat(columnExists(dataSource, "editions", "edition_type")).isFalse();
      // Same predicate V13 uses to find convertible rows: matches any case/whitespace variant.
      assertThat(
              count(
                  dataSource,
                  "SELECT COUNT(*) FROM editions"
                      + " WHERE normalized_name = 'standard' OR lower(trim(name)) = 'standard'"))
          .isEqualTo(4);

      // Migrate to 13 only (V14 and later must not run in this V13-specific test).
      Flyway latest =
          Flyway.configure()
              .locations("classpath:db/migration")
              .dataSource(dataSource)
              .target("13")
              .load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(1);

      // Conversion: every matching row (any case/whitespace, soft-deleted and merged included)
      // becomes STANDARD; non-matching rows stay SPECIAL.
      assertThat(count(dataSource, "SELECT COUNT(*) FROM editions WHERE edition_type = 'STANDARD'"))
          .isEqualTo(4);
      assertThat(
              queryStrings(dataSource, "SELECT id FROM editions WHERE edition_type = 'STANDARD'"))
          .containsExactlyInAnyOrder("ea1", "eb1", "ec1", "ec2");
      assertThat(count(dataSource, "SELECT COUNT(*) FROM editions WHERE edition_type = 'SPECIAL'"))
          .isEqualTo(3);
      assertThat(queryStrings(dataSource, "SELECT id FROM editions WHERE edition_type = 'SPECIAL'"))
          .containsExactlyInAnyOrder("ea2", "eb2", "ec3");

      // Names and merge/deletion state preserved.
      Map<String, Object> ec1 = queryRow(dataSource, "SELECT * FROM editions WHERE id = 'ec1'");
      assertThat(ec1).containsEntry("name", "Standard").containsEntry("merged_into_id", null);
      Map<String, Object> ec2 = queryRow(dataSource, "SELECT * FROM editions WHERE id = 'ec2'");
      assertThat(ec2)
          .containsEntry("name", "standard")
          .containsEntry("deleted_at", TS)
          .containsEntry("deleted_by", "u1");

      // Finds (with discovery bonus), photos and EANs untouched.
      Map<String, Object> find = queryRow(dataSource, "SELECT * FROM finds WHERE id = 'fnd1'");
      assertThat(find)
          .containsEntry("edition_id", "ea1")
          .containsEntry("user_id", "u1")
          .containsEntry("photo_id", "ph1")
          .containsEntry("discovery_bonus", 50);
      Map<String, Object> photo = queryRow(dataSource, "SELECT * FROM photos WHERE id = 'ph1'");
      assertThat(photo)
          .containsEntry("edition_id", "ea1")
          .containsEntry("is_title", 1)
          .containsEntry("find_id", "fnd1");
      Map<String, Object> ean =
          queryRow(dataSource, "SELECT * FROM eans WHERE code = '1234567890123'");
      assertThat(ean).containsEntry("edition_id", "ea1").containsEntry("flavour_id", null);

      // Merge bookkeeping untouched.
      Map<String, Object> merge =
          queryRow(dataSource, "SELECT * FROM edition_merges WHERE id = 'm1'");
      assertThat(merge)
          .containsEntry("source_edition_id", "ec2")
          .containsEntry("target_edition_id", "ec1")
          .containsEntry("merged_by", "u1");

      // Report: exactly one row, for flavour C only (flavours A/B have a single Standard each).
      List<Map<String, Object>> report =
          queryRows(dataSource, "SELECT * FROM edition_standard_migration_report");
      assertThat(report).hasSize(1);
      Map<String, Object> reportRow = report.get(0);
      assertThat(reportRow)
          .containsEntry("flavour_id", "fc")
          .containsEntry("brand_id", "b3")
          .containsEntry("brand_name", "Brand C")
          .containsEntry("flavour_name", "Flavour C")
          .containsEntry("edition_count", 2)
          .containsEntry("active_count", 1);
      assertThat((String) reportRow.get("edition_ids")).contains("ec1").contains("ec2");
      assertThat((String) reportRow.get("edition_names")).contains("Standard").contains("standard");
      assertThat((String) reportRow.get("reported_at")).isNotBlank();

      // Sync delta: one EDITION row per converted edition, existing rows preserved.
      List<Map<String, Object>> syncEditionRows =
          queryRows(dataSource, "SELECT * FROM sync_changes WHERE entity_type = 'EDITION'");
      assertThat(syncEditionRows).hasSize(4);
      assertThat(syncEditionRows.stream().map(row -> String.valueOf(row.get("entity_id"))).toList())
          .containsExactlyInAnyOrder("ea1", "eb1", "ec1", "ec2");
      // All converted editions share one changed_at (strftime 'now' is constant per statement).
      assertThat(
              syncEditionRows.stream().map(row -> String.valueOf(row.get("changed_at"))).distinct())
          .hasSize(1);
      assertThat(queryStrings(dataSource, "SELECT changed_at FROM sync_changes WHERE seq = 1"))
          .containsExactly("2025-06-01T00:00:00.000Z");
      assertThat(
              queryStrings(
                  dataSource, "SELECT changed_at FROM sync_changes WHERE entity_type = 'EDITION'"))
          .doesNotContain("2025-06-01T00:00:00.000Z");

      // The partial unique index on (flavour_id, normalized_name) still exists; the only new
      // edition_type index is the non-unique lookup index (legacy duplicates are preserved).
      assertThat(indexExists(dataSource, "idx_editions_flavour_normalized_name_active")).isTrue();
      assertThat(indexesOnEditionType(dataSource)).containsExactly("idx_editions_flavour_type");
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  @Test
  void freshDatabaseHasColumnDefaultCheckConstraintAndIndex() throws Exception {
    Path dbFile = Files.createTempFile("scanister-e11s3-fresh-", ".db");
    try (Connection connection = DriverManager.getConnection("jdbc:sqlite:" + dbFile)) {
      DataSource dataSource = new SingleConnectionDataSource(connection, true);

      Flyway flyway =
          Flyway.configure().locations("classpath:db/migration").dataSource(dataSource).load();
      assertThat(flyway.migrate().migrationsExecuted).isEqualTo(19);

      assertThat(columnExists(dataSource, "editions", "edition_type")).isTrue();
      assertThat(indexExists(dataSource, "idx_editions_flavour_type")).isTrue();

      insertMinimalCatalogue(dataSource);

      // Default is SPECIAL when the column is not given.
      jdbcTemplateUpdate(
          dataSource,
          "INSERT INTO editions (id, flavour_id, name, normalized_name, source, created_by,"
              + " created_at, updated_at) VALUES ('fx1', 'fx-flavour', 'Cherry', 'cherry',"
              + " 'OURS', 'u1', ?, ?)",
          TS,
          TS);
      assertThat(
              queryRow(dataSource, "SELECT edition_type FROM editions WHERE id = 'fx1'")
                  .get("edition_type"))
          .isEqualTo("SPECIAL");

      // CHECK constraint rejects any other value.
      SQLException ex =
          assertThrows(
              SQLException.class,
              () ->
                  rawJdbcUpdate(
                      dataSource,
                      "INSERT INTO editions (id, flavour_id, edition_type, name, normalized_name,"
                          + " source, created_by, created_at, updated_at) VALUES ('fx2',"
                          + " 'fx-flavour', 'LIMITED', 'Limited', 'limited', 'OURS', 'u1', ?, ?)",
                      TS,
                      TS));
      assertThat(ex.getMessage()).contains("CHECK constraint failed");
      // The rejected row must not exist.
      assertThat(count(dataSource, "SELECT COUNT(*) FROM editions WHERE id = 'fx2'")).isZero();
    } finally {
      deleteDbFiles(dbFile);
    }
  }

  /** Seeds a pre-V13 catalogue with the shapes V13 must handle. */
  private static void seedPreV13Catalogue(DataSource dataSource) {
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
    insertBrand(dataSource, "b2", "Brand B");
    insertBrand(dataSource, "b3", "Brand C");
    insertFlavour(dataSource, "fa", "b1", "Flavour A");
    insertFlavour(dataSource, "fb", "b2", "Flavour B");
    insertFlavour(dataSource, "fc", "b3", "Flavour C");

    // Flavour A: active "Standard" with find/photo/EAN/discovery bonus + non-matching sibling.
    insertEdition(dataSource, "ea1", "fa", "Standard", "standard", null, null, null);
    insertEdition(
        dataSource, "ea2", "fa", "Standard Edition", "standard edition", null, null, null);
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES ('ph1', 'ea1', 'u1',"
            + " 'k1.jpg', 'p1.jpg', 1000, 200, 800, 600, 1, ?)",
        TS);
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, discovery_bonus, created_at) VALUES ('fnd1',"
            + " 'ea1', 'u1', 'ph1', ?, ?, ?, 50, ?)",
        TS,
        TS,
        TS,
        TS);
    // Link the photo to its find now that the find row exists (production linkage).
    jdbcTemplateUpdate(dataSource, "UPDATE photos SET find_id = 'fnd1' WHERE id = 'ph1'");
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO eans (code, flavour_id, edition_id, source, created_by, created_at)"
            + " VALUES ('1234567890123', NULL, 'ea1', 'OURS', 'u1', ?)",
        TS);

    // Flavour B: active uppercase "STANDARD" plus a non-matching sibling.
    insertEdition(dataSource, "eb1", "fb", "STANDARD", "standard", null, null, null);
    insertEdition(dataSource, "eb2", "fb", "Summer Edition", "summer edition", null, null, null);

    // Flavour C: two matching editions (duplicate report case). The active one is later merged
    // into by the soft-deleted lowercase "standard" row; both must survive the migration.
    insertEdition(dataSource, "ec1", "fc", "Standard", "standard", null, null, null);
    insertEdition(dataSource, "ec2", "fc", "standard", "standard", "ec1", TS, "u1");
    insertEdition(dataSource, "ec3", "fc", "Limited Edition", "limited edition", null, null, null);
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by,"
            + " merged_at) VALUES ('m1', 'ec2', 'ec1', 'u1', ?)",
        TS);

    // Pre-existing sync row that must be preserved.
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO sync_changes (entity_type, entity_id, changed_at)"
            + " VALUES ('BRAND', 'b1', '2025-06-01T00:00:00.000Z')");
  }

  /** Minimal catalogue for the fresh-DB test. */
  private static void insertMinimalCatalogue(DataSource dataSource) {
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO users (id, display_name, role, created_at) VALUES ('u1', 'Admin',"
            + " 'ADMIN', ?)",
        TS);
    insertBrand(dataSource, "fx-brand", "FX Brand");
    insertFlavour(dataSource, "fx-flavour", "fx-brand", "FX Flavour");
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
      DataSource dataSource,
      String id,
      String flavourId,
      String name,
      String normalizedName,
      String mergedIntoId,
      String deletedAt,
      String deletedBy) {
    jdbcTemplateUpdate(
        dataSource,
        "INSERT INTO editions (id, flavour_id, name, normalized_name, merged_into_id, source,"
            + " created_by, deleted_at, deleted_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, ?, 'OURS', 'u1', ?, ?, ?, ?)",
        id,
        flavourId,
        name,
        normalizedName,
        mergedIntoId,
        deletedAt,
        deletedBy,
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

  private static List<String> queryStrings(DataSource dataSource, String sql) {
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement();
        var rs = statement.executeQuery(sql)) {
      java.util.List<String> values = new java.util.ArrayList<>();
      while (rs.next()) {
        values.add(rs.getString(1));
      }
      return values;
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    }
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

  /** Indexes on editions that include the edition_type column (must be only the new lookup one). */
  private static List<String> indexesOnEditionType(DataSource dataSource) {
    return queryStrings(
        dataSource,
        "SELECT m.name FROM sqlite_master m WHERE m.type = 'index' AND m.tbl_name = 'editions'"
            + " AND m.sql IS NOT NULL"
            + " AND EXISTS (SELECT 1 FROM pragma_index_info(m.name) i"
            + " WHERE i.name = 'edition_type')");
  }

  private static void deleteDbFiles(Path dbFile) throws IOException {
    Files.deleteIfExists(dbFile);
    Files.deleteIfExists(Path.of(dbFile + "-wal"));
    Files.deleteIfExists(Path.of(dbFile + "-shm"));
  }
}
