package ch.sprudello.scanister.feed;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class FeedRepository {

  private static final int MAX_HOPS = 50;

  private final JdbcTemplate jdbcTemplate;

  public FeedRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  private static final RowMapper<FeedEvent> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new FeedEvent(
              rs.getString("id"),
              rs.getString("type"),
              rs.getString("actor_user_id"),
              rs.getString("actor_name_snapshot"),
              rs.getString("edition_id"),
              rs.getString("edition_name_snapshot"),
              rs.getString("meta_json"),
              Timestamps.parse(rs.getString("created_at")));

  public void insert(FeedEvent event) {
    jdbcTemplate.update(
        "INSERT INTO feed_events (id, type, actor_user_id, actor_name_snapshot, edition_id,"
            + " edition_name_snapshot, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        event.id(),
        event.type(),
        event.actorUserId(),
        event.actorName(),
        event.editionId(),
        event.editionName(),
        event.metaJson() != null ? event.metaJson() : "{}",
        Timestamps.format(event.createdAt()));
  }

  public List<FeedEvent> findNewest(
      String beforeCreatedAtOrNull, String beforeIdOrNull, int limitPlusOne) {
    return jdbcTemplate.query(
        "SELECT * FROM feed_events"
            + " WHERE ? IS NULL OR created_at < ? OR (created_at = ? AND id < ?)"
            + " ORDER BY created_at DESC, id DESC LIMIT ?",
        ROW_MAPPER,
        beforeCreatedAtOrNull,
        beforeCreatedAtOrNull,
        beforeCreatedAtOrNull,
        beforeIdOrNull,
        limitPlusOne);
  }

  public void anonymizeActor(String userId) {
    jdbcTemplate.update(
        "UPDATE feed_events SET actor_name_snapshot = 'Former member', actor_user_id = NULL"
            + " WHERE actor_user_id = ?",
        userId);
  }

  /**
   * Batch lookup of the secret flag for each known achievement definition among the given codes.
   * Codes with no definition row are absent from the returned map.
   */
  public Map<String, Boolean> achievementSecretFlags(Collection<String> codes) {
    Map<String, Boolean> result = new LinkedHashMap<>();
    if (codes == null || codes.isEmpty()) {
      return result;
    }
    List<String> codeList = new ArrayList<>(codes);
    String placeholders = String.join(",", Collections.nCopies(codeList.size(), "?"));
    jdbcTemplate.query(
        "SELECT code, secret FROM achievements WHERE code IN (" + placeholders + ")",
        (ResultSet rs, int rowNum) -> {
          result.put(rs.getString("code"), rs.getInt("secret") == 1);
          return null;
        },
        codeList.toArray());
    return result;
  }

  /** Batch lookup of which of the given achievement codes the viewer has earned. */
  public Set<String> earnedAchievementCodes(String userId, Collection<String> codes) {
    Set<String> result = new LinkedHashSet<>();
    if (userId == null || codes == null || codes.isEmpty()) {
      return result;
    }
    List<String> codeList = new ArrayList<>(codes);
    String placeholders = String.join(",", Collections.nCopies(codeList.size(), "?"));
    List<Object> params = new ArrayList<>();
    params.add(userId);
    params.addAll(codeList);
    jdbcTemplate.query(
        "SELECT achievement_code FROM user_achievements WHERE user_id = ?"
            + " AND achievement_code IN ("
            + placeholders
            + ")",
        (ResultSet rs, int rowNum) -> {
          result.add(rs.getString("achievement_code"));
          return null;
        },
        params.toArray());
    return result;
  }

  public int updateTriggerEventId(String userId, String code, String eventId) {
    return jdbcTemplate.update(
        "UPDATE user_achievements SET trigger_event_id = ?"
            + " WHERE user_id = ? AND achievement_code = ? AND trigger_event_id IS NULL",
        eventId,
        userId,
        code);
  }

  /**
   * Batch availability check: true iff the edition exists, resolves via the merge chain (up to 50
   * hops) to a canonical edition whose {@code deleted_at} is null, and whose flavour and brand
   * exist non-deleted. Unknown ids are false. Loads editions, flavours and brands in batch queries
   * rather than one query per event.
   */
  public Map<String, Boolean> editionAvailability(Set<String> editionIds) {
    Map<String, Boolean> result = new LinkedHashMap<>();
    if (editionIds == null || editionIds.isEmpty()) {
      return result;
    }
    for (String editionId : editionIds) {
      result.put(editionId, false);
    }

    Map<String, EditionRow> editions = loadEditions();
    Map<String, String> canonicalById = new HashMap<>();
    for (String editionId : editionIds) {
      canonicalById.put(editionId, resolveCanonicalId(editionId, editions));
    }

    // Flavour and brand existence for the canonical editions only.
    Map<String, String> flavourBrandByFlavourId = new HashMap<>();
    Map<String, Boolean> flavourAvailable = new HashMap<>();
    List<String> flavourIds = new ArrayList<>();
    for (String canonicalId : canonicalById.values()) {
      EditionRow canonical = editions.get(canonicalId);
      if (canonical != null && canonical.flavourId() != null) {
        flavourIds.add(canonical.flavourId());
      }
    }
    if (!flavourIds.isEmpty()) {
      String placeholders = String.join(",", Collections.nCopies(flavourIds.size(), "?"));
      jdbcTemplate.query(
          "SELECT id, brand_id, deleted_at FROM flavours WHERE id IN (" + placeholders + ")",
          (ResultSet rs, int rowNum) -> {
            String flavourId = rs.getString("id");
            String brandId = rs.getString("brand_id");
            boolean deleted = rs.getString("deleted_at") != null;
            flavourBrandByFlavourId.put(flavourId, brandId);
            flavourAvailable.put(flavourId, !deleted);
            return null;
          },
          flavourIds.toArray());
    }

    Set<String> brandIds = new java.util.HashSet<>(flavourBrandByFlavourId.values());
    brandIds.remove(null);
    Map<String, Boolean> brandAvailable = new HashMap<>();
    if (!brandIds.isEmpty()) {
      List<String> brandIdList = new ArrayList<>(brandIds);
      String placeholders = String.join(",", Collections.nCopies(brandIdList.size(), "?"));
      jdbcTemplate.query(
          "SELECT id, deleted_at FROM brands WHERE id IN (" + placeholders + ")",
          (ResultSet rs, int rowNum) -> {
            brandAvailable.put(rs.getString("id"), rs.getString("deleted_at") == null);
            return null;
          },
          brandIdList.toArray());
    }

    for (String editionId : editionIds) {
      EditionRow canonical = editions.get(canonicalById.get(editionId));
      if (canonical == null || canonical.deletedAt() != null) {
        continue;
      }
      if (canonical.flavourId() == null
          || !Boolean.TRUE.equals(flavourAvailable.get(canonical.flavourId()))) {
        continue;
      }
      String brandId = flavourBrandByFlavourId.get(canonical.flavourId());
      if (brandId == null || !Boolean.TRUE.equals(brandAvailable.get(brandId))) {
        continue;
      }
      result.put(editionId, true);
    }
    return result;
  }

  private Map<String, EditionRow> loadEditions() {
    Map<String, EditionRow> editions = new HashMap<>();
    jdbcTemplate.query(
        "SELECT id, flavour_id, merged_into_id, deleted_at FROM editions",
        (ResultSet rs, int rowNum) -> {
          editions.put(
              rs.getString("id"),
              new EditionRow(
                  rs.getString("id"),
                  rs.getString("flavour_id"),
                  rs.getString("merged_into_id"),
                  rs.getString("deleted_at")));
          return null;
        });
    return editions;
  }

  private String resolveCanonicalId(String editionId, Map<String, EditionRow> editions) {
    Set<String> seen = new java.util.HashSet<>();
    seen.add(editionId);
    String lastExisting = editionId;
    String currentId = editionId;
    for (int hop = 0; hop <= MAX_HOPS; hop++) {
      EditionRow current = editions.get(currentId);
      if (current == null) {
        return lastExisting;
      }
      lastExisting = currentId;
      String nextId = current.mergedIntoId();
      if (nextId == null) {
        return currentId;
      }
      if (!seen.add(nextId)) {
        return editionId;
      }
      if (hop == MAX_HOPS) {
        break;
      }
      currentId = nextId;
    }
    return editionId;
  }

  private record EditionRow(String id, String flavourId, String mergedIntoId, String deletedAt) {}
}
