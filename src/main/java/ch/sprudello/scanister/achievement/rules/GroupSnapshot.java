package ch.sprudello.scanister.achievement.rules;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;

public final class GroupSnapshot {

  public record Member(String id, String role, Instant createdAt, boolean active) {}

  public record FindRow(
      String id,
      String editionId,
      String canonicalId,
      String userId,
      String photoId,
      Instant effectiveFoundAt,
      Instant receivedAt,
      String placeText,
      String placeCountry,
      Instant createdAt) {}

  public record PhotoRow(String id, String editionId, String canonicalId, String userId) {}

  public record Cluster(
      String canonicalId,
      String flavourId,
      String brandId,
      Set<String> editionIds,
      Set<String> createdByUserIds,
      Set<String> ownEanCodes,
      Set<String> flavourEanCodes,
      List<String> ownerIds,
      String discovererId,
      Instant discoveredAt,
      Instant discovererReceivedAt) {
    public Cluster {
      editionIds = editionIds == null ? Set.of() : Set.copyOf(editionIds);
      createdByUserIds = createdByUserIds == null ? Set.of() : Set.copyOf(createdByUserIds);
      ownEanCodes = ownEanCodes == null ? Set.of() : Set.copyOf(ownEanCodes);
      flavourEanCodes = flavourEanCodes == null ? Set.of() : Set.copyOf(flavourEanCodes);
      ownerIds = ownerIds == null ? List.of() : List.copyOf(ownerIds);
    }
  }

  private static final Comparator<FindRow> FIND_ORDER =
      Comparator.comparing(
              FindRow::effectiveFoundAt, Comparator.nullsLast(Comparator.naturalOrder()))
          .thenComparing(FindRow::receivedAt, Comparator.nullsLast(Comparator.naturalOrder()))
          .thenComparing(FindRow::id, Comparator.nullsLast(Comparator.naturalOrder()));

  private final List<Member> allMembers;
  private final List<Cluster> clusters;
  private final List<FindRow> allFindsOnActiveClusters;
  private final List<PhotoRow> activePhotos;
  private final Map<String, Integer> eanMappingsAddedByUser;
  private final Map<String, Integer> correctionsMadeByUser;
  private final Map<String, Integer> activeMergesByUser;
  private final Map<String, Integer> pointsRankByUser;
  private final Map<String, Integer> discoveryRankByUser;
  private final Map<String, Integer> createdEditionCountByUser;
  private final Map<String, Set<String>> clusterEanCodesByCanonicalId;
  private final String explicitFirstFindUserId;
  private final Map<String, Instant> inactiveAtByUser;

  public GroupSnapshot(
      List<Member> allMembers,
      List<Cluster> clusters,
      List<FindRow> allFindsOnActiveClusters,
      List<PhotoRow> activePhotos,
      Map<String, Integer> eanMappingsAddedByUser,
      Map<String, Integer> correctionsMadeByUser,
      Map<String, Integer> activeMergesByUser,
      Map<String, Integer> pointsRankByUser,
      Map<String, Integer> discoveryRankByUser) {
    this(
        allMembers,
        clusters,
        allFindsOnActiveClusters,
        activePhotos,
        eanMappingsAddedByUser,
        correctionsMadeByUser,
        activeMergesByUser,
        pointsRankByUser,
        discoveryRankByUser,
        Map.of(),
        Map.of(),
        null,
        Map.of());
  }

  public GroupSnapshot(
      List<Member> allMembers,
      List<Cluster> clusters,
      List<FindRow> allFindsOnActiveClusters,
      List<PhotoRow> activePhotos,
      Map<String, Integer> eanMappingsAddedByUser,
      Map<String, Integer> correctionsMadeByUser,
      Map<String, Integer> activeMergesByUser,
      Map<String, Integer> pointsRankByUser,
      Map<String, Integer> discoveryRankByUser,
      Map<String, Integer> createdEditionCountByUser,
      Map<String, Set<String>> clusterEanCodesByCanonicalId,
      String firstFindUserId,
      Map<String, Instant> inactiveAtByUser) {
    this.allMembers = allMembers == null ? List.of() : List.copyOf(allMembers);
    List<Cluster> sortedClusters = new ArrayList<>(clusters == null ? List.of() : clusters);
    sortedClusters.sort(
        Comparator.comparing(
            Cluster::canonicalId, Comparator.nullsLast(Comparator.naturalOrder())));
    this.clusters = List.copyOf(sortedClusters);
    List<FindRow> sortedFinds =
        new ArrayList<>(allFindsOnActiveClusters == null ? List.of() : allFindsOnActiveClusters);
    sortedFinds.sort(FIND_ORDER);
    this.allFindsOnActiveClusters = List.copyOf(sortedFinds);
    this.activePhotos = activePhotos == null ? List.of() : List.copyOf(activePhotos);
    this.eanMappingsAddedByUser =
        eanMappingsAddedByUser == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(eanMappingsAddedByUser));
    this.correctionsMadeByUser =
        correctionsMadeByUser == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(correctionsMadeByUser));
    this.activeMergesByUser =
        activeMergesByUser == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(activeMergesByUser));
    this.pointsRankByUser =
        pointsRankByUser == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(pointsRankByUser));
    this.discoveryRankByUser =
        discoveryRankByUser == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(discoveryRankByUser));
    this.createdEditionCountByUser =
        createdEditionCountByUser == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(createdEditionCountByUser));
    Map<String, Set<String>> clusterEanCopy = new LinkedHashMap<>();
    if (clusterEanCodesByCanonicalId != null) {
      for (Map.Entry<String, Set<String>> entry : clusterEanCodesByCanonicalId.entrySet()) {
        clusterEanCopy.put(
            entry.getKey(), entry.getValue() == null ? Set.of() : Set.copyOf(entry.getValue()));
      }
    }
    this.clusterEanCodesByCanonicalId = Collections.unmodifiableMap(clusterEanCopy);
    this.explicitFirstFindUserId = firstFindUserId;
    this.inactiveAtByUser =
        inactiveAtByUser == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(inactiveAtByUser));
  }

  /** Fixture factory with the same arguments as the constructor, for tests. */
  public static GroupSnapshot of(
      List<Member> allMembers,
      List<Cluster> clusters,
      List<FindRow> allFindsOnActiveClusters,
      List<PhotoRow> activePhotos,
      Map<String, Integer> eanMappingsAddedByUser,
      Map<String, Integer> correctionsMadeByUser,
      Map<String, Integer> activeMergesByUser,
      Map<String, Integer> pointsRankByUser,
      Map<String, Integer> discoveryRankByUser) {
    return new GroupSnapshot(
        allMembers,
        clusters,
        allFindsOnActiveClusters,
        activePhotos,
        eanMappingsAddedByUser,
        correctionsMadeByUser,
        activeMergesByUser,
        pointsRankByUser,
        discoveryRankByUser);
  }

  /** Fixture factory with the full 13-argument detail set, for tests. */
  public static GroupSnapshot withDetails(
      List<Member> allMembers,
      List<Cluster> clusters,
      List<FindRow> allFindsOnActiveClusters,
      List<PhotoRow> activePhotos,
      Map<String, Integer> eanMappingsAddedByUser,
      Map<String, Integer> correctionsMadeByUser,
      Map<String, Integer> activeMergesByUser,
      Map<String, Integer> pointsRankByUser,
      Map<String, Integer> discoveryRankByUser,
      Map<String, Integer> createdEditionCountByUser,
      Map<String, Set<String>> clusterEanCodesByCanonicalId,
      String firstFindUserId,
      Map<String, Instant> inactiveAtByUser) {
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

  public static GroupSnapshot empty() {
    return new GroupSnapshot(
        List.of(), List.of(), List.of(), List.of(), Map.of(), Map.of(), Map.of(), Map.of(),
        Map.of());
  }

  public List<Member> activeMembers() {
    return allMembers.stream().filter(Member::active).toList();
  }

  public List<Member> allMembers() {
    return allMembers;
  }

  public int activeMemberCount() {
    return (int) allMembers.stream().filter(Member::active).count();
  }

  public Map<String, Member> membersById() {
    Map<String, Member> result = new LinkedHashMap<>();
    for (Member member : allMembers) {
      result.put(member.id(), member);
    }
    return Collections.unmodifiableMap(result);
  }

  public List<Cluster> clusters() {
    return clusters;
  }

  public Map<String, Cluster> clustersById() {
    Map<String, Cluster> result = new LinkedHashMap<>();
    for (Cluster cluster : clusters) {
      result.put(cluster.canonicalId(), cluster);
    }
    return Collections.unmodifiableMap(result);
  }

  public List<FindRow> activeFinds() {
    Set<String> activeIds =
        allMembers.stream().filter(Member::active).map(Member::id).collect(Collectors.toSet());
    return allFindsOnActiveClusters.stream().filter(f -> activeIds.contains(f.userId())).toList();
  }

  public List<FindRow> allFindsOnActiveClusters() {
    return allFindsOnActiveClusters;
  }

  public List<FindRow> findsOf(String userId) {
    return activeFinds().stream()
        .filter(f -> f.userId().equals(userId))
        .sorted(FIND_ORDER)
        .toList();
  }

  public List<FindRow> clusterFinds(String canonicalId) {
    return allFindsOnActiveClusters.stream()
        .filter(f -> canonicalId.equals(f.canonicalId()))
        .sorted(FIND_ORDER)
        .toList();
  }

  public List<PhotoRow> activePhotos() {
    return activePhotos;
  }

  public Map<String, Integer> eanMappingsAddedByUser() {
    return eanMappingsAddedByUser;
  }

  public Map<String, Integer> correctionsMadeByUser() {
    return correctionsMadeByUser;
  }

  public Map<String, Integer> activeMergesByUser() {
    return activeMergesByUser;
  }

  public Map<String, Integer> pointsRankByUser() {
    return pointsRankByUser;
  }

  public Map<String, Integer> discoveryRankByUser() {
    return discoveryRankByUser;
  }

  public Map<String, Integer> createdEditionCountByUser() {
    return createdEditionCountByUser;
  }

  public Map<String, Set<String>> clusterEanCodesByCanonicalId() {
    return clusterEanCodesByCanonicalId;
  }

  public Set<String> clusterEanCodes(String canonicalId) {
    if (clusterEanCodesByCanonicalId.containsKey(canonicalId)) {
      return clusterEanCodesByCanonicalId.get(canonicalId);
    }
    Cluster cluster = clustersById().get(canonicalId);
    return cluster == null ? Set.of() : cluster.flavourEanCodes();
  }

  public Map<String, Instant> inactiveAtByUser() {
    return inactiveAtByUser;
  }

  public Instant memberInactiveAt(String userId) {
    return inactiveAtByUser.get(userId);
  }

  public String firstFindUserId() {
    if (explicitFirstFindUserId != null) {
      return explicitFirstFindUserId;
    }
    return allFindsOnActiveClusters.isEmpty() ? null : allFindsOnActiveClusters.get(0).userId();
  }

  public int distinctCountriesCount() {
    Set<String> countries = new TreeSet<>();
    for (FindRow find : activeFinds()) {
      if (find.placeCountry() != null && !find.placeCountry().isBlank()) {
        countries.add(find.placeCountry());
      }
    }
    return countries.size();
  }
}
