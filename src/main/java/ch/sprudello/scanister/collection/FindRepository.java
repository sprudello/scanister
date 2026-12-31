package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/** Repository for finds (E1-S7): ownership claims linking users, editions and photos. */
@Repository
public class FindRepository {

  private final JdbcTemplate jdbcTemplate;

  public FindRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** Plain find row. */
  public record FindRecord(
      String id,
      String editionId,
      String userId,
      String photoId,
      Instant clientFoundAt,
      Instant effectiveFoundAt,
      Instant receivedAt,
      String placeText,
      String placeCountry,
      int discoveryBonus,
      Instant createdAt) {}

  /** Find row joined with edition/flavour/brand names and the user display name. */
  public record FindWithNames(
      FindRecord find,
      String editionName,
      String brandId,
      String brandName,
      String flavourId,
      String flavourName,
      String displayName) {}

  /** Edition detail row: discoverer info and title photo. */
  public record EditionFindInfo(
      String discovererFindId,
      String discovererUserId,
      String discovererName,
      String titlePhotoId) {}

  private static final RowMapper<FindRecord> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new FindRecord(
              rs.getString("id"),
              rs.getString("edition_id"),
              rs.getString("user_id"),
              rs.getString("photo_id"),
              parseNullableInstant(rs.getString("client_found_at")),
              Timestamps.parse(rs.getString("effective_found_at")),
              Timestamps.parse(rs.getString("received_at")),
              rs.getString("place_text"),
              rs.getString("place_country"),
              rs.getInt("discovery_bonus"),
              Timestamps.parse(rs.getString("created_at")));

  private static final RowMapper<FindWithNames> FIND_WITH_NAMES_MAPPER =
      (ResultSet rs, int rowNum) ->
          new FindWithNames(
              ROW_MAPPER.mapRow(rs, rowNum),
              rs.getString("edition_name"),
              rs.getString("brand_id"),
              rs.getString("brand_name"),
              rs.getString("flavour_id"),
              rs.getString("flavour_name"),
              rs.getString("display_name"));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  /** Inserts a find row and returns its generated id. */
  public String insert(
      String editionId,
      String userId,
      String photoId,
      Instant clientFoundAt,
      Instant effectiveFoundAt,
      Instant receivedAt,
      String placeText,
      String placeCountry) {
    String id = UUID.randomUUID().toString();
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, place_text, place_country, discovery_bonus,"
            + " created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
        id,
        editionId,
        userId,
        photoId,
        clientFoundAt != null ? Timestamps.format(clientFoundAt) : null,
        Timestamps.format(effectiveFoundAt),
        Timestamps.format(receivedAt),
        placeText,
        placeCountry,
        Timestamps.format(receivedAt));
    return id;
  }

  public Optional<FindRecord> findById(String id) {
    List<FindRecord> results =
        jdbcTemplate.query("SELECT * FROM finds WHERE id = ?", ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  /** All finds of an edition ordered by effective time, then receive time, then id. */
  public List<FindRecord> findByEditionIdOrdered(String editionId) {
    return jdbcTemplate.query(
        "SELECT * FROM finds WHERE edition_id = ? ORDER BY effective_found_at, received_at, id",
        ROW_MAPPER,
        editionId);
  }

  public Optional<FindRecord> findByEditionAndUser(String editionId, String userId) {
    List<FindRecord> results =
        jdbcTemplate.query(
            "SELECT * FROM finds WHERE edition_id = ? AND user_id = ?",
            ROW_MAPPER,
            editionId,
            userId);
    return results.stream().findFirst();
  }

  /**
   * Finds of a user on non-deleted editions (merged aliases included) with display names; callers
   * group rows by canonical edition (E3-S3).
   */
  public List<FindWithNames> findByUserIdActiveEdition(String userId) {
    return jdbcTemplate.query(
        "SELECT f.*, e.name AS edition_name, br.id AS brand_id, br.name AS brand_name,"
            + " fl.id AS flavour_id, fl.name AS flavour_name, u.display_name"
            + " FROM finds f"
            + " JOIN editions e ON e.id = f.edition_id"
            + " JOIN flavours fl ON fl.id = e.flavour_id"
            + " JOIN brands br ON br.id = fl.brand_id"
            + " JOIN users u ON u.id = f.user_id"
            + " WHERE f.user_id = ? AND e.deleted_at IS NULL"
            + " ORDER BY f.effective_found_at DESC, f.received_at DESC, f.id DESC",
        FIND_WITH_NAMES_MAPPER,
        userId);
  }

  /** All finds of a user regardless of edition state, newest effective time first. */
  public List<FindRecord> findAllByUserId(String userId) {
    return jdbcTemplate.query(
        "SELECT * FROM finds WHERE user_id = ? ORDER BY effective_found_at DESC,"
            + " received_at DESC, id DESC",
        ROW_MAPPER,
        userId);
  }

  /** Edition detail info: discoverer find/user/name and title photo id. */
  public Optional<EditionFindInfo> findEditionInfo(String editionId) {
    List<FindRecord> finds = findByEditionIdOrdered(editionId);
    FindRecord discoverer =
        finds.stream().filter(f -> f.photoId() != null).findFirst().orElse(null);

    String titlePhotoId = findTitlePhotoId(editionId).orElse(null);

    if (discoverer == null) {
      return Optional.of(new EditionFindInfo(null, null, null, titlePhotoId));
    }
    String displayName = findDisplayName(discoverer.userId());
    return Optional.of(
        new EditionFindInfo(discoverer.id(), discoverer.userId(), displayName, titlePhotoId));
  }

  /** Active owner rows of an edition (users not disabled and not deleted), one per user. */
  public List<OwnerRow> findActiveOwners(String editionId) {
    return jdbcTemplate.query(
        "SELECT MIN(f.user_id) AS user_id, u.display_name AS display_name,"
            + " MAX(CASE WHEN f.id = ("
            + "   SELECT f2.id FROM finds f2 WHERE f2.edition_id = f.edition_id AND f2.photo_id IS NOT NULL"
            + "   ORDER BY f2.effective_found_at, f2.received_at, f2.id LIMIT 1) THEN 1 ELSE 0 END) AS is_discoverer"
            + " FROM finds f JOIN users u ON u.id = f.user_id"
            + " WHERE f.edition_id = ? AND u.disabled_at IS NULL AND u.deleted_at IS NULL"
            + " GROUP BY f.user_id",
        (rs, rowNum) ->
            new OwnerRow(
                rs.getString("user_id"),
                rs.getString("display_name"),
                rs.getInt("is_discoverer") == 1),
        editionId);
  }

  /** One owner row for the edition owners list. */
  public record OwnerRow(String userId, String displayName, boolean isDiscoverer) {}

  /** Finds with place info for an edition, newest effective time first. */
  public List<PlaceRow> findPlacesByEditionId(String editionId) {
    return jdbcTemplate.query(
        "SELECT f.user_id AS user_id, u.display_name AS display_name,"
            + " f.place_text AS place_text, f.place_country AS place_country,"
            + " f.effective_found_at AS effective_found_at"
            + " FROM finds f JOIN users u ON u.id = f.user_id"
            + " WHERE f.edition_id = ? AND (f.place_text IS NOT NULL OR f.place_country IS NOT NULL)"
            + " AND u.disabled_at IS NULL AND u.deleted_at IS NULL"
            + " ORDER BY f.effective_found_at DESC, f.id",
        PLACE_ROW_MAPPER,
        editionId);
  }

  /** Finds with place info across the given editions, newest effective time first. */
  public List<PlaceRow> findPlacesByEditionIdsOrdered(List<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return Collections.emptyList();
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    return jdbcTemplate.query(
        "SELECT f.user_id AS user_id, u.display_name AS display_name,"
            + " f.place_text AS place_text, f.place_country AS place_country,"
            + " f.effective_found_at AS effective_found_at"
            + " FROM finds f JOIN users u ON u.id = f.user_id"
            + " WHERE f.edition_id IN ("
            + placeholders
            + ")"
            + " AND (f.place_text IS NOT NULL OR f.place_country IS NOT NULL)"
            + " AND u.disabled_at IS NULL AND u.deleted_at IS NULL"
            + " ORDER BY f.effective_found_at DESC, f.id",
        PLACE_ROW_MAPPER,
        editionIds.toArray());
  }

  /** Maximum number of bind variables in one {@code IN (...)} query. */
  private static final int MAX_IN_BINDINGS = 500;

  /** Splits ids into chunks of at most {@link #MAX_IN_BINDINGS} for batched queries. */
  private static List<List<String>> chunkIds(List<String> ids) {
    List<List<String>> chunks = new java.util.ArrayList<>();
    for (int start = 0; start < ids.size(); start += MAX_IN_BINDINGS) {
      chunks.add(ids.subList(start, Math.min(start + MAX_IN_BINDINGS, ids.size())));
    }
    return chunks;
  }

  /**
   * Place rows per edition id in batched queries (no N+1): same columns and filters as {@link
   * #findPlacesByEditionId}, grouped by edition; empty map for empty input. Edition ids are queried
   * in chunks of 500 and the per-edition place order is preserved.
   */
  public Map<String, List<PlaceRow>> findPlacesByEditionIds(List<String> editionIds) {
    Map<String, List<PlaceRow>> result = new LinkedHashMap<>();
    if (editionIds == null || editionIds.isEmpty()) {
      return result;
    }
    for (List<String> chunk : chunkIds(editionIds)) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      jdbcTemplate.query(
          "SELECT f.edition_id AS edition_id, f.user_id AS user_id,"
              + " u.display_name AS display_name,"
              + " f.place_text AS place_text, f.place_country AS place_country,"
              + " f.effective_found_at AS effective_found_at"
              + " FROM finds f JOIN users u ON u.id = f.user_id"
              + " WHERE f.edition_id IN ("
              + placeholders
              + ")"
              + " AND (f.place_text IS NOT NULL OR f.place_country IS NOT NULL)"
              + " AND u.disabled_at IS NULL AND u.deleted_at IS NULL"
              + " ORDER BY f.edition_id, f.effective_found_at DESC, f.id",
          rs -> {
            result
                .computeIfAbsent(rs.getString("edition_id"), k -> new java.util.ArrayList<>())
                .add(PLACE_ROW_MAPPER.mapRow(rs, 0));
          },
          chunk.toArray());
    }
    return result;
  }

  private static final RowMapper<PlaceRow> PLACE_ROW_MAPPER =
      (rs, rowNum) ->
          new PlaceRow(
              rs.getString("user_id"),
              rs.getString("display_name"),
              rs.getString("place_text"),
              rs.getString("place_country"),
              Timestamps.parse(rs.getString("effective_found_at")));

  /** One place row for the edition places list. */
  public record PlaceRow(
      String userId, String displayName, String placeText, String placeCountry, Instant foundAt) {}

  /** Updates the discovery bonus of a find. */
  public void updateDiscoveryBonus(String id, int bonus) {
    jdbcTemplate.update("UPDATE finds SET discovery_bonus = ? WHERE id = ?", bonus, id);
  }

  /** Links a photo to its find (photos.find_id). */
  public void updatePhotoFindId(String photoId, String findId) {
    jdbcTemplate.update("UPDATE photos SET find_id = ? WHERE id = ?", findId, photoId);
  }

  /** Returns the find id linked to a photo (photos.find_id), or null when unused. */
  public String findPhotoFindId(String photoId) {
    return jdbcTemplate.query(
        "SELECT find_id FROM photos WHERE id = ?",
        rs -> rs.next() ? rs.getString(1) : null,
        photoId);
  }

  /**
   * Display name of a user, or null when the user row is gone. Deleted users show as 'Former
   * member'.
   */
  public String findDisplayName(String userId) {
    return jdbcTemplate.query(
        "SELECT CASE WHEN deleted_at IS NOT NULL THEN 'Former member' ELSE display_name END"
            + " FROM users WHERE id = ?",
        rs -> rs.next() ? rs.getString(1) : null,
        userId);
  }

  /** Clears the title flag on all photos of an edition. */
  public void clearTitlePhotos(String editionId) {
    jdbcTemplate.update("UPDATE photos SET is_title = 0 WHERE edition_id = ?", editionId);
  }

  /** Sets a photo as the title photo of its edition. */
  public void setTitlePhoto(String photoId) {
    jdbcTemplate.update("UPDATE photos SET is_title = 1 WHERE id = ?", photoId);
  }

  /** Id of the title photo of an edition, if any. */
  public Optional<String> findTitlePhotoId(String editionId) {
    return Optional.ofNullable(
        jdbcTemplate.query(
            "SELECT id FROM photos WHERE edition_id = ? AND is_title = 1 AND deleted_at IS NULL",
            rs -> rs.next() ? rs.getString(1) : null,
            editionId));
  }

  /** Number of distinct active owners (users not disabled and not deleted) of an edition. */
  public int countActiveOwners(String editionId) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(DISTINCT f.user_id) FROM finds f JOIN users u ON u.id = f.user_id"
                + " WHERE f.edition_id = ? AND u.disabled_at IS NULL AND u.deleted_at IS NULL",
            Integer.class,
            editionId);
    return count != null ? count : 0;
  }

  /**
   * Find info per edition id in a constant number of queries (no N+1): title photos and the
   * discoverer find are queried per chunk of at most 500 edition ids and merged. Editions without a
   * discoverer get an entry with null discoverer fields plus their title photo id (matching {@link
   * #findEditionInfo}); editions with neither are absent from the map.
   */
  public Map<String, EditionFindInfo> findEditionInfoByEditionIds(List<String> editionIds) {
    Map<String, EditionFindInfo> result = new LinkedHashMap<>();
    if (editionIds == null || editionIds.isEmpty()) {
      return result;
    }

    for (List<String> chunk : chunkIds(editionIds)) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));

      // Title photos per edition.
      Map<String, String> titlePhotos = new HashMap<>();
      jdbcTemplate.query(
          "SELECT edition_id, id FROM photos WHERE edition_id IN ("
              + placeholders
              + ")"
              + " AND is_title = 1 AND deleted_at IS NULL",
          rs -> {
            titlePhotos.put(rs.getString("edition_id"), rs.getString("id"));
          },
          chunk.toArray());

      // Discoverer find per edition: earliest effective find with photo (tie-break received_at,
      // id).
      Map<String, EditionFindInfo> discoverers = new HashMap<>();
      jdbcTemplate.query(
          "SELECT x.edition_id AS edition_id, x.id AS id, x.user_id AS user_id,"
              + " CASE WHEN u.deleted_at IS NOT NULL THEN 'Former member' ELSE u.display_name END"
              + " AS display_name"
              + " FROM (SELECT f.edition_id, f.id, f.user_id,"
              + " ROW_NUMBER() OVER (PARTITION BY f.edition_id"
              + " ORDER BY f.effective_found_at, f.received_at, f.id) AS rn"
              + " FROM finds f WHERE f.edition_id IN ("
              + placeholders
              + ")"
              + " AND f.photo_id IS NOT NULL) x"
              + " JOIN users u ON u.id = x.user_id"
              + " WHERE x.rn = 1",
          rs -> {
            discoverers.put(
                rs.getString("edition_id"),
                new EditionFindInfo(
                    rs.getString("id"),
                    rs.getString("user_id"),
                    rs.getString("display_name"),
                    null));
          },
          chunk.toArray());

      for (String editionId : chunk) {
        EditionFindInfo discoverer = discoverers.get(editionId);
        String titlePhotoId = titlePhotos.get(editionId);
        if (discoverer == null && titlePhotoId == null) {
          continue;
        }
        result.put(
            editionId,
            new EditionFindInfo(
                discoverer != null ? discoverer.discovererFindId() : null,
                discoverer != null ? discoverer.discovererUserId() : null,
                discoverer != null ? discoverer.discovererName() : null,
                titlePhotoId));
      }
    }
    return result;
  }

  /**
   * Active owner count per edition id in GROUP BY queries (no N+1); ids are queried in chunks of
   * 500.
   */
  public Map<String, Integer> countActiveOwnersByEditionIds(List<String> editionIds) {
    Map<String, Integer> result = new HashMap<>();
    if (editionIds == null || editionIds.isEmpty()) {
      return result;
    }
    for (List<String> chunk : chunkIds(editionIds)) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      jdbcTemplate.query(
          "SELECT f.edition_id AS edition_id, COUNT(DISTINCT f.user_id) AS owner_count"
              + " FROM finds f JOIN users u ON u.id = f.user_id"
              + " WHERE f.edition_id IN ("
              + placeholders
              + ")"
              + " AND u.disabled_at IS NULL AND u.deleted_at IS NULL"
              + " GROUP BY f.edition_id",
          rs -> {
            result.put(rs.getString("edition_id"), rs.getInt("owner_count"));
          },
          chunk.toArray());
    }
    return result;
  }

  // --- Cluster-wide helpers for merged editions (E3-S3) ---

  /** Edition detail info across a cluster of edition ids: discoverer and title photo. */
  public record ClusterFindInfo(
      String discovererFindId,
      String discovererUserId,
      String discovererName,
      Instant discovererEffectiveFoundAt,
      String titlePhotoId) {}

  /** All finds of the given editions ordered by effective time, then receive time, then id. */
  public List<FindRecord> findByEditionIdsOrdered(List<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return Collections.emptyList();
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    return jdbcTemplate.query(
        "SELECT * FROM finds WHERE edition_id IN ("
            + placeholders
            + ") ORDER BY effective_found_at, received_at, id",
        ROW_MAPPER,
        editionIds.toArray());
  }

  /** Cluster-wide edition detail info: earliest cluster find with photo is the discoverer. */
  public Optional<ClusterFindInfo> findClusterEditionInfo(List<String> editionIds) {
    List<FindRecord> finds = findByEditionIdsOrdered(editionIds);
    FindRecord discoverer =
        finds.stream().filter(f -> f.photoId() != null).findFirst().orElse(null);

    String titlePhotoId = findTitlePhotoIdByEditionIds(editionIds).orElse(null);

    if (discoverer == null) {
      return Optional.of(new ClusterFindInfo(null, null, null, null, titlePhotoId));
    }
    String displayName = findDisplayName(discoverer.userId());
    return Optional.of(
        new ClusterFindInfo(
            discoverer.id(),
            discoverer.userId(),
            displayName,
            discoverer.effectiveFoundAt(),
            titlePhotoId));
  }

  /** Clears the title flag on all photos of the given editions. */
  public void clearTitlePhotosForEditionIds(List<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return;
    }
    for (List<String> chunk : chunkIds(editionIds)) {
      String placeholders = String.join(",", Collections.nCopies(chunk.size(), "?"));
      jdbcTemplate.update(
          "UPDATE photos SET is_title = 0 WHERE edition_id IN (" + placeholders + ")",
          chunk.toArray());
    }
  }

  /** Id of the title photo across the given editions, if any (lowest id when several). */
  public Optional<String> findTitlePhotoIdByEditionIds(List<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return Optional.empty();
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    return Optional.ofNullable(
        jdbcTemplate.query(
            "SELECT id FROM photos WHERE edition_id IN ("
                + placeholders
                + ") AND is_title = 1 AND deleted_at IS NULL ORDER BY id LIMIT 1",
            rs -> rs.next() ? rs.getString(1) : null,
            editionIds.toArray()));
  }

  /** Active owner rows across the given editions (users not disabled and not deleted). */
  public List<OwnerRow> findActiveOwnersForEditionIds(
      List<String> editionIds, String discovererFindId) {
    if (editionIds == null || editionIds.isEmpty()) {
      return Collections.emptyList();
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    // The is_discoverer placeholder comes first in the SELECT list, so its argument binds first.
    Object[] args;
    if (discovererFindId != null) {
      args = new Object[editionIds.size() + 1];
      args[0] = discovererFindId;
      System.arraycopy(editionIds.toArray(), 0, args, 1, editionIds.size());
    } else {
      args = editionIds.toArray();
    }
    String isDiscovererExpr =
        discovererFindId != null
            ? "MAX(CASE WHEN f.id = ? THEN 1 ELSE 0 END) AS is_discoverer"
            : "0 AS is_discoverer";
    return jdbcTemplate.query(
        "SELECT MIN(f.user_id) AS user_id, u.display_name AS display_name,"
            + isDiscovererExpr
            + " FROM finds f JOIN users u ON u.id = f.user_id"
            + " WHERE f.edition_id IN ("
            + placeholders
            + ") AND u.disabled_at IS NULL AND u.deleted_at IS NULL"
            + " GROUP BY f.user_id ORDER BY f.user_id",
        (rs, rowNum) ->
            new OwnerRow(
                rs.getString("user_id"),
                rs.getString("display_name"),
                rs.getInt("is_discoverer") == 1),
        args);
  }

  /** Number of distinct active owners across the given editions. */
  public int countActiveOwnersForEditionIds(List<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return 0;
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(DISTINCT f.user_id) FROM finds f JOIN users u ON u.id = f.user_id"
                + " WHERE f.edition_id IN ("
                + placeholders
                + ") AND u.disabled_at IS NULL AND u.deleted_at IS NULL",
            Integer.class,
            editionIds.toArray());
    return count != null ? count : 0;
  }

  /** Finds of a user across the given editions ordered by effective time. */
  public List<FindRecord> findByEditionIdsAndUserOrdered(List<String> editionIds, String userId) {
    if (editionIds == null || editionIds.isEmpty()) {
      return Collections.emptyList();
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    Object[] args = new Object[editionIds.size() + 1];
    System.arraycopy(editionIds.toArray(), 0, args, 0, editionIds.size());
    args[editionIds.size()] = userId;
    return jdbcTemplate.query(
        "SELECT * FROM finds WHERE edition_id IN ("
            + placeholders
            + ") AND user_id = ? ORDER BY effective_found_at, received_at, id",
        ROW_MAPPER,
        args);
  }

  /**
   * Clears place text/country on a kept discoverer find (account deletion keeps attribution only).
   */
  public void clearPlace(String id) {
    jdbcTemplate.update(
        "UPDATE finds SET place_text = NULL, place_country = NULL WHERE id = ?", id);
  }

  /** Hard-deletes one find row (account deletion removes non-discoverer finds). */
  public void deleteById(String id) {
    jdbcTemplate.update("DELETE FROM finds WHERE id = ?", id);
  }

  /** Total number of active photos (not soft-deleted) across the given editions. */
  public long countPhotosForEditionIds(List<String> editionIds) {
    if (editionIds == null || editionIds.isEmpty()) {
      return 0;
    }
    String placeholders = String.join(",", Collections.nCopies(editionIds.size(), "?"));
    Long count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM photos WHERE edition_id IN ("
                + placeholders
                + ") AND deleted_at IS NULL",
            Long.class,
            editionIds.toArray());
    return count != null ? count : 0;
  }
}
