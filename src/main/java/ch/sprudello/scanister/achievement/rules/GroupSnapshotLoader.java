package ch.sprudello.scanister.achievement.rules;

import ch.sprudello.scanister.achievement.rules.GroupSnapshot.Cluster;
import ch.sprudello.scanister.achievement.rules.GroupSnapshot.FindRow;
import ch.sprudello.scanister.achievement.rules.GroupSnapshot.Member;
import ch.sprudello.scanister.achievement.rules.GroupSnapshot.PhotoRow;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.points.PointsService;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class GroupSnapshotLoader {

  private final JdbcTemplate jdbcTemplate;
  private final CanonicalResolver canonicalResolver;
  private final PointsService pointsService;

  public GroupSnapshotLoader(
      JdbcTemplate jdbcTemplate, CanonicalResolver canonicalResolver, PointsService pointsService) {
    this.jdbcTemplate = jdbcTemplate;
    this.canonicalResolver = canonicalResolver;
    this.pointsService = pointsService;
  }

  public GroupSnapshot load() {
    // Users.
    List<Member> allMembers = new ArrayList<>();
    Map<String, Member> membersById = new LinkedHashMap<>();
    Map<String, Instant> inactiveAtByUser = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT id, role, created_at, disabled_at, deleted_at FROM users ORDER BY created_at, id",
        rs -> {
          String id = rs.getString("id");
          String role = rs.getString("role");
          Instant createdAt = Timestamps.parse(rs.getString("created_at"));
          String disabledAt = rs.getString("disabled_at");
          String deletedAt = rs.getString("deleted_at");
          boolean active =
              ("ADMIN".equals(role) || "MEMBER".equals(role))
                  && disabledAt == null
                  && deletedAt == null;
          if (deletedAt != null) {
            inactiveAtByUser.put(id, Timestamps.parse(deletedAt));
          } else if (disabledAt != null) {
            inactiveAtByUser.put(id, Timestamps.parse(disabledAt));
          }
          Member member = new Member(id, role, createdAt, active);
          allMembers.add(member);
          membersById.put(id, member);
        });

    // Brands / flavours deleted state.
    Map<String, Boolean> brandDeleted = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT id, deleted_at FROM brands",
        rs -> {
          brandDeleted.put(rs.getString("id"), rs.getString("deleted_at") != null);
        });

    record FlavourRow(String id, String brandId, boolean deleted) {}

    Map<String, FlavourRow> flavoursById = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT id, brand_id, deleted_at FROM flavours",
        rs -> {
          flavoursById.put(
              rs.getString("id"),
              new FlavourRow(
                  rs.getString("id"),
                  rs.getString("brand_id"),
                  rs.getString("deleted_at") != null));
        });

    record EditionRow(
        String id,
        String flavourId,
        String name,
        String editionType,
        String createdBy,
        String mergedIntoId,
        boolean deleted) {}

    List<EditionRow> allEditions = new ArrayList<>();
    Map<String, EditionRow> editionsById = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT id, flavour_id, name, edition_type, created_by, merged_into_id, deleted_at FROM editions",
        rs -> {
          EditionRow row =
              new EditionRow(
                  rs.getString("id"),
                  rs.getString("flavour_id"),
                  rs.getString("name"),
                  rs.getString("edition_type"),
                  rs.getString("created_by"),
                  rs.getString("merged_into_id"),
                  rs.getString("deleted_at") != null);
          allEditions.add(row);
          editionsById.put(row.id(), row);
        });

    // EANs.
    record EanRow(String code, String flavourId, String editionId, String createdBy) {}

    List<EanRow> eans = new ArrayList<>();
    jdbcTemplate.query(
        "SELECT code, flavour_id, edition_id, created_by FROM eans",
        rs -> {
          eans.add(
              new EanRow(
                  rs.getString("code"),
                  rs.getString("flavour_id"),
                  rs.getString("edition_id"),
                  rs.getString("created_by")));
        });

    Map<String, Integer> eanMappingsAddedByUser = new LinkedHashMap<>();
    for (EanRow ean : eans) {
      eanMappingsAddedByUser.merge(ean.createdBy(), 1, Integer::sum);
    }

    Map<String, List<EanRow>> eansByEditionId = new LinkedHashMap<>();
    Map<String, List<EanRow>> eansByFlavourId = new LinkedHashMap<>();
    for (EanRow ean : eans) {
      if (ean.editionId() != null) {
        eansByEditionId.computeIfAbsent(ean.editionId(), k -> new ArrayList<>()).add(ean);
      }
      if (ean.flavourId() != null) {
        eansByFlavourId.computeIfAbsent(ean.flavourId(), k -> new ArrayList<>()).add(ean);
      }
    }

    // Finds (raw).
    record RawFind(
        String id,
        String editionId,
        String userId,
        String photoId,
        Instant effectiveFoundAt,
        Instant receivedAt,
        String placeText,
        String placeCountry,
        Instant createdAt) {}

    List<RawFind> rawFinds = new ArrayList<>();
    jdbcTemplate.query(
        "SELECT id, edition_id, user_id, photo_id, effective_found_at, received_at, place_text,"
            + " place_country, created_at FROM finds",
        rs -> {
          rawFinds.add(
              new RawFind(
                  rs.getString("id"),
                  rs.getString("edition_id"),
                  rs.getString("user_id"),
                  rs.getString("photo_id"),
                  Timestamps.parse(rs.getString("effective_found_at")),
                  Timestamps.parse(rs.getString("received_at")),
                  rs.getString("place_text"),
                  rs.getString("place_country"),
                  Timestamps.parse(rs.getString("created_at"))));
        });

    // Group non-deleted editions by canonical id, exactly like PointsService.computeRanking().
    Map<String, List<EditionRow>> editionsByCanonical = new LinkedHashMap<>();
    Map<String, String> canonicalByEditionId = new LinkedHashMap<>();
    for (EditionRow edition : allEditions) {
      if (!edition.deleted()) {
        String canonicalId = canonicalResolver.resolveCanonicalId(edition.id());
        canonicalByEditionId.put(edition.id(), canonicalId);
        editionsByCanonical.computeIfAbsent(canonicalId, k -> new ArrayList<>()).add(edition);
      }
    }

    // Non-deleted editions per flavour (for flavourEanCodes).
    Map<String, Set<String>> nonDeletedEditionIdsByFlavour = new LinkedHashMap<>();
    for (EditionRow edition : allEditions) {
      if (!edition.deleted()) {
        nonDeletedEditionIdsByFlavour
            .computeIfAbsent(edition.flavourId(), k -> new LinkedHashSet<>())
            .add(edition.id());
      }
    }

    // Finds grouped by edition id.
    Map<String, List<RawFind>> findsByEditionId = new LinkedHashMap<>();
    for (RawFind find : rawFinds) {
      findsByEditionId.computeIfAbsent(find.editionId(), k -> new ArrayList<>()).add(find);
    }

    // Created-edition counts: every non-deleted edition row, once per row, regardless of
    // flavour/brand/canonical deleted state (merged aliases included, soft-deleted rows excluded).
    Map<String, Integer> createdEditionCountByUser = new LinkedHashMap<>();
    for (EditionRow edition : allEditions) {
      if (!edition.deleted() && edition.createdBy() != null) {
        createdEditionCountByUser.merge(edition.createdBy(), 1, Integer::sum);
      }
    }

    List<Cluster> clusters = new ArrayList<>();
    Map<String, Set<String>> clusterEanCodesByCanonicalId = new LinkedHashMap<>();
    Set<String> activeCanonicalIds = new LinkedHashSet<>();
    for (Map.Entry<String, List<EditionRow>> entry : editionsByCanonical.entrySet()) {
      String canonicalId = entry.getKey();
      List<EditionRow> clusterEditions = entry.getValue();
      EditionRow canonical = editionsById.get(canonicalId);
      if (canonical == null || canonical.deleted()) {
        continue;
      }
      FlavourRow flavour = flavoursById.get(canonical.flavourId());
      if (flavour == null || flavour.deleted()) {
        continue;
      }
      Boolean brandIsDeleted = brandDeleted.get(flavour.brandId());
      if (brandIsDeleted == null || brandIsDeleted) {
        continue;
      }
      activeCanonicalIds.add(canonicalId);

      Set<String> editionIds =
          clusterEditions.stream()
              .map(EditionRow::id)
              .collect(Collectors.toCollection(TreeSet::new));
      Set<String> createdByUserIds =
          clusterEditions.stream()
              .map(EditionRow::createdBy)
              .collect(Collectors.toCollection(TreeSet::new));

      Set<String> ownEanCodes = new TreeSet<>();
      for (String editionId : editionIds) {
        for (EanRow ean : eansByEditionId.getOrDefault(editionId, List.of())) {
          ownEanCodes.add(ean.code());
        }
      }

      Set<String> flavourEditionIds =
          nonDeletedEditionIdsByFlavour.getOrDefault(flavour.id(), Set.of());
      Set<String> flavourEanCodes = new TreeSet<>();
      for (EanRow ean : eansByFlavourId.getOrDefault(flavour.id(), List.of())) {
        flavourEanCodes.add(ean.code());
      }
      for (String flavourEditionId : flavourEditionIds) {
        for (EanRow ean : eansByEditionId.getOrDefault(flavourEditionId, List.of())) {
          flavourEanCodes.add(ean.code());
        }
      }

      // EAN scope for this cluster only: own edition EANs plus flavour-targeted EANs,
      // excluding edition-specific EANs of sibling editions in the same flavour.
      Set<String> clusterEanCodes = new TreeSet<>();
      for (EanRow ean : eansByFlavourId.getOrDefault(flavour.id(), List.of())) {
        clusterEanCodes.add(ean.code());
      }
      for (String editionId : editionIds) {
        for (EanRow ean : eansByEditionId.getOrDefault(editionId, List.of())) {
          clusterEanCodes.add(ean.code());
        }
      }
      clusterEanCodesByCanonicalId.put(canonicalId, Set.copyOf(clusterEanCodes));

      // Cluster finds: all users, ordered effective_found_at, received_at, id.
      List<RawFind> clusterFinds = new ArrayList<>();
      for (EditionRow edition : clusterEditions) {
        clusterFinds.addAll(findsByEditionId.getOrDefault(edition.id(), List.of()));
      }
      clusterFinds.sort(
          Comparator.comparing(RawFind::effectiveFoundAt)
              .thenComparing(RawFind::receivedAt)
              .thenComparing(RawFind::id));

      Set<String> ownerSet = new TreeSet<>();
      for (RawFind find : clusterFinds) {
        Member member = membersById.get(find.userId());
        if (member != null && member.active()) {
          ownerSet.add(find.userId());
        }
      }
      List<String> ownerIds = new ArrayList<>(ownerSet);

      RawFind discoverer = null;
      for (RawFind find : clusterFinds) {
        if (find.photoId() != null) {
          discoverer = find;
          break;
        }
      }

      clusters.add(
          new Cluster(
              canonicalId,
              flavour.id(),
              flavour.brandId(),
              editionIds,
              createdByUserIds,
              ownEanCodes,
              flavourEanCodes,
              ownerIds,
              discoverer == null ? null : discoverer.userId(),
              discoverer == null ? null : discoverer.effectiveFoundAt(),
              discoverer == null ? null : discoverer.receivedAt()));
    }

    // Finds on active clusters (all users), sorted.
    List<FindRow> allFindsOnActiveClusters = new ArrayList<>();
    for (RawFind find : rawFinds) {
      String canonicalId = canonicalByEditionId.get(find.editionId());
      if (canonicalId == null || !activeCanonicalIds.contains(canonicalId)) {
        continue;
      }
      allFindsOnActiveClusters.add(
          new FindRow(
              find.id(),
              find.editionId(),
              canonicalId,
              find.userId(),
              find.photoId(),
              find.effectiveFoundAt(),
              find.receivedAt(),
              find.placeText(),
              find.placeCountry(),
              find.createdAt()));
    }
    allFindsOnActiveClusters.sort(
        Comparator.comparing(FindRow::effectiveFoundAt)
            .thenComparing(FindRow::receivedAt)
            .thenComparing(FindRow::id));

    // Active photos: extra photos only (not title photos, not find photos). The uploading user
    // must already own the cluster (have a find on it), so unlinked staging photos for a find
    // that does not exist yet and abandoned uploads are never counted.
    Map<String, Cluster> clustersByCanonicalId = new LinkedHashMap<>();
    for (Cluster cluster : clusters) {
      clustersByCanonicalId.put(cluster.canonicalId(), cluster);
    }
    List<PhotoRow> activePhotos = new ArrayList<>();
    jdbcTemplate.query(
        "SELECT id, edition_id, user_id FROM photos"
            + " WHERE deleted_at IS NULL AND find_id IS NULL AND is_title = 0 ORDER BY id",
        rs -> {
          Member member = membersById.get(rs.getString("user_id"));
          if (member == null || !member.active()) {
            return;
          }
          String canonicalId = canonicalByEditionId.get(rs.getString("edition_id"));
          if (canonicalId == null || !activeCanonicalIds.contains(canonicalId)) {
            return;
          }
          Cluster cluster = clustersByCanonicalId.get(canonicalId);
          if (cluster == null || !cluster.ownerIds().contains(rs.getString("user_id"))) {
            return;
          }
          activePhotos.add(
              new PhotoRow(
                  rs.getString("id"),
                  rs.getString("edition_id"),
                  canonicalId,
                  rs.getString("user_id")));
        });

    // Counts.
    Map<String, Integer> correctionsMadeByUser = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT changed_by, COUNT(*) AS cnt FROM content_revisions GROUP BY changed_by",
        rs -> {
          correctionsMadeByUser.put(rs.getString("changed_by"), rs.getInt("cnt"));
        });

    Map<String, Integer> activeMergesByUser = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT merged_by, COUNT(*) AS cnt FROM edition_merges WHERE undone_at IS NULL GROUP BY merged_by",
        rs -> {
          activeMergesByUser.put(rs.getString("merged_by"), rs.getInt("cnt"));
        });

    // Discovery rank: discoveries per active user, sorted discoveries desc, createdAt asc, id asc.
    Map<String, Integer> discoveriesByUser = new LinkedHashMap<>();
    for (Member member : allMembers) {
      if (member.active()) {
        discoveriesByUser.put(member.id(), 0);
      }
    }
    for (Cluster cluster : clusters) {
      if (cluster.discovererId() != null && discoveriesByUser.containsKey(cluster.discovererId())) {
        discoveriesByUser.merge(cluster.discovererId(), 1, Integer::sum);
      }
    }
    List<Member> activeMembersSorted =
        allMembers.stream()
            .filter(Member::active)
            .sorted(
                Comparator.<Member>comparingInt(m -> discoveriesByUser.getOrDefault(m.id(), 0))
                    .reversed()
                    .thenComparing(
                        Member::createdAt, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(Member::id))
            .toList();
    Map<String, Integer> discoveryRankByUser = new LinkedHashMap<>();
    for (int i = 0; i < activeMembersSorted.size(); i++) {
      discoveryRankByUser.put(activeMembersSorted.get(i).id(), i + 1);
    }

    // Points rank from PointsService.ranking(null).
    Map<String, Integer> pointsRankByUser = new LinkedHashMap<>();
    for (Map<String, Object> entry : pointsService.ranking(null)) {
      Object userId = entry.get("userId");
      Object rank = entry.get("rank");
      if (userId instanceof String userIdString && rank instanceof Number rankNumber) {
        pointsRankByUser.put(userIdString, rankNumber.intValue());
      }
    }

    // First find across whole history: all raw finds regardless of edition
    // soft-deletion/merge or user active/inactive status.
    String firstFindUserId = null;
    if (!rawFinds.isEmpty()) {
      List<RawFind> sortedRawFinds = new ArrayList<>(rawFinds);
      sortedRawFinds.sort(
          Comparator.comparing(
                  RawFind::effectiveFoundAt, Comparator.nullsLast(Comparator.naturalOrder()))
              .thenComparing(RawFind::receivedAt, Comparator.nullsLast(Comparator.naturalOrder()))
              .thenComparing(RawFind::id, Comparator.nullsLast(Comparator.naturalOrder())));
      firstFindUserId = sortedRawFinds.get(0).userId();
    }

    return new GroupSnapshot(
        allMembers,
        clusters,
        allFindsOnActiveClusters,
        activePhotos,
        eanMappingsAddedByUser,
        correctionsMadeByUser,
        activeMergesByUser,
        pointsRankByUser,
        discoveryRankByUser,
        createdEditionCountByUser,
        clusterEanCodesByCanonicalId,
        firstFindUserId,
        inactiveAtByUser);
  }

  /** Alias for {@link #load()}. */
  public GroupSnapshot snapshot() {
    return load();
  }
}
