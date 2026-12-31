package ch.sprudello.scanister.wrapped;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.catalog.EditionRepository;
import ch.sprudello.scanister.points.RarityCalculator;
import ch.sprudello.scanister.wrapped.WrappedRepository.BrandRow;
import ch.sprudello.scanister.wrapped.WrappedRepository.EarnedRow;
import ch.sprudello.scanister.wrapped.WrappedRepository.EditionRow;
import ch.sprudello.scanister.wrapped.WrappedRepository.FindRow;
import ch.sprudello.scanister.wrapped.WrappedRepository.FlavourRow;
import ch.sprudello.scanister.wrapped.WrappedRepository.UserRow;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Yearly Wrapped computation (E8-S1). Read-only except for the lazy, immutable snapshot insert.
 * Year boundaries are Jan 1 00:00 in the group time zone (DST-aware via {@link ZoneId}); all
 * stored/transported timestamps are UTC instants. Canonical clusters, active-member set and
 * soft-delete state are evaluated at computation time and frozen in the snapshot on first view.
 */
@Service
public class WrappedService {

  /** Same hop limit as {@code CanonicalResolver.resolveCanonicalId}. */
  private static final int MAX_CANONICAL_HOPS = 50;

  private final WrappedRepository repository;
  private final Clock clock;
  private final ZoneId groupTimeZone;

  public WrappedService(WrappedRepository repository, Clock clock, ZoneId groupTimeZone) {
    this.repository = repository;
    this.clock = clock;
    this.groupTimeZone = groupTimeZone;
  }

  /** Current year in the group time zone. */
  public int currentYear() {
    return clock.instant().atZone(groupTimeZone).getYear();
  }

  private Instant yearStart(int year) {
    return LocalDate.of(year, 1, 1).atStartOfDay(groupTimeZone).toInstant();
  }

  private Instant yearEndExclusive(int year) {
    return LocalDate.of(year + 1, 1, 1).atStartOfDay(groupTimeZone).toInstant();
  }

  private int yearOf(Instant instant) {
    return instant.atZone(groupTimeZone).getYear();
  }

  /** Parses and validates a requested year path value; completed years only. */
  public int parseCompletedYear(String raw) {
    int year;
    try {
      year = Integer.parseInt(raw);
    } catch (NumberFormatException e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid year: " + raw);
    }
    if (year < 1) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid year: " + raw);
    }
    if (year >= currentYear()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Wrapped is only available for completed years");
    }
    return year;
  }

  /**
   * Completed years available for the caller, descending: every year from the earliest activity
   * year (earliest remaining own find effective_found_at or own user_achievements earned_at, in
   * group time) through currentYear-1 inclusive, unioned with years that already have a snapshot
   * row. No activity and no snapshots yields an empty list.
   */
  public List<Integer> availableYears(String userId) {
    int current = currentYear();
    Set<Integer> years = new TreeSet<>(Comparator.reverseOrder());
    Optional<Instant> earliestFind = repository.earliestFindEffective(userId);
    Optional<Instant> earliestAchievement = repository.earliestAchievementEarned(userId);
    Integer earliestYear = null;
    if (earliestFind.isPresent()) {
      earliestYear = yearOf(earliestFind.get());
    }
    if (earliestAchievement.isPresent()) {
      int achievementYear = yearOf(earliestAchievement.get());
      earliestYear =
          earliestYear == null ? achievementYear : Math.min(earliestYear, achievementYear);
    }
    if (earliestYear != null) {
      for (int year = earliestYear; year <= current - 1; year++) {
        years.add(year);
      }
    }
    for (Integer snapshotYear : repository.snapshotYears(userId)) {
      if (snapshotYear < current) {
        years.add(snapshotYear);
      }
    }
    return new ArrayList<>(years);
  }

  /**
   * Returns the stored snapshot payload unchanged when present; otherwise computes it, inserts it
   * (ON CONFLICT DO NOTHING) and re-reads the stored row so a concurrent first view wins.
   */
  public String getWrapped(String userId, int year) {
    Optional<String> stored = repository.findSnapshot(userId, year);
    if (stored.isPresent()) {
      return stored.get();
    }
    String payload = computePayload(userId, year);
    repository.insertIfAbsent(userId, year, payload, clock.instant());
    return repository.findSnapshot(userId, year).orElse(payload);
  }

  private record Cluster(
      EditionRow canonical,
      FlavourRow flavour,
      BrandRow brand,
      List<String> editionIds,
      List<FindRow> finds) {}

  private String computePayload(String userId, int year) {
    Instant start = yearStart(year);
    Instant end = yearEndExclusive(year);

    List<UserRow> users = repository.allUsers();
    Set<String> activeUserIds = new HashSet<>();
    Map<String, UserRow> usersById = new HashMap<>();
    for (UserRow user : users) {
      usersById.put(user.id(), user);
      if (user.disabledAt() == null && user.deletedAt() == null) {
        activeUserIds.add(user.id());
      }
    }
    int activeMembers = activeUserIds.size();

    Map<String, FlavourRow> flavoursById = new HashMap<>();
    for (FlavourRow flavour : repository.allFlavours()) {
      flavoursById.put(flavour.id(), flavour);
    }
    Map<String, BrandRow> brandsById = new HashMap<>();
    for (BrandRow brand : repository.allBrands()) {
      brandsById.put(brand.id(), brand);
    }
    List<EditionRow> allEditions = repository.allEditions();
    Map<String, EditionRow> editionsById = new HashMap<>();
    for (EditionRow edition : allEditions) {
      editionsById.put(edition.id(), edition);
    }
    List<FindRow> allFinds = repository.allFinds();

    // Group non-deleted editions by canonical id; skip clusters whose canonical edition,
    // flavour or brand is missing or soft-deleted. Canonical ids are resolved in memory
    // from the single allEditions() load above (no DB query per edition).
    Map<String, List<String>> clusterEditionIds = new LinkedHashMap<>();
    for (EditionRow edition : allEditions) {
      if (edition.deletedAt() != null) {
        continue;
      }
      String canonicalId = resolveCanonicalId(edition.id(), editionsById);
      clusterEditionIds.computeIfAbsent(canonicalId, k -> new ArrayList<>()).add(edition.id());
    }
    Map<String, List<FindRow>> findsByEditionId = new HashMap<>();
    for (FindRow find : allFinds) {
      findsByEditionId.computeIfAbsent(find.editionId(), k -> new ArrayList<>()).add(find);
    }

    List<Cluster> clusters = new ArrayList<>();
    for (Map.Entry<String, List<String>> entry : clusterEditionIds.entrySet()) {
      EditionRow canonical = editionsById.get(entry.getKey());
      if (canonical == null || canonical.deletedAt() != null) {
        continue;
      }
      FlavourRow flavour = flavoursById.get(canonical.flavourId());
      if (flavour == null || flavour.deletedAt() != null) {
        continue;
      }
      BrandRow brand = brandsById.get(flavour.brandId());
      if (brand == null || brand.deletedAt() != null) {
        continue;
      }
      List<FindRow> clusterFinds = new ArrayList<>();
      for (String editionId : entry.getValue()) {
        clusterFinds.addAll(findsByEditionId.getOrDefault(editionId, List.of()));
      }
      clusterFinds.sort(
          Comparator.comparing(FindRow::effectiveFoundAt)
              .thenComparing(FindRow::receivedAt)
              .thenComparing(FindRow::id));
      clusters.add(new Cluster(canonical, flavour, brand, entry.getValue(), clusterFinds));
    }

    // Per-cluster as-of-year-end facts.
    Map<Cluster, FindRow> discovererByYearEnd = new HashMap<>();
    Map<Cluster, Set<String>> ownersByYearEnd = new HashMap<>();
    for (Cluster cluster : clusters) {
      FindRow discoverer = null;
      Set<String> owners = new HashSet<>();
      for (FindRow find : cluster.finds()) {
        if (!find.effectiveFoundAt().isBefore(end)) {
          continue;
        }
        if (activeUserIds.contains(find.userId())) {
          owners.add(find.userId());
        }
        if (discoverer == null && find.photoId() != null) {
          discoverer = find;
        }
      }
      discovererByYearEnd.put(cluster, discoverer);
      ownersByYearEnd.put(cluster, owners);
    }

    // Caller-owned clusters by year end (caller has a find effective < year end).
    List<Cluster> callerOwned = new ArrayList<>();
    for (Cluster cluster : clusters) {
      boolean owned =
          cluster.finds().stream()
              .anyMatch(f -> f.userId().equals(userId) && f.effectiveFoundAt().isBefore(end));
      if (owned) {
        callerOwned.add(cluster);
      }
    }
    int cansOwned = callerOwned.size();

    int discoveries = 0;
    for (Cluster cluster : clusters) {
      FindRow discoverer = discovererByYearEnd.get(cluster);
      if (discoverer != null
          && discoverer.userId().equals(userId)
          && !discoverer.effectiveFoundAt().isBefore(start)
          && discoverer.effectiveFoundAt().isBefore(end)) {
        discoveries++;
      }
    }

    String rarestCanJson =
        rarestCanJson(callerOwned, discovererByYearEnd, ownersByYearEnd, activeMembers);
    String favouriteBrandJson = favouriteBrandJson(callerOwned);
    String bestPlaceJson = bestPlaceJson(userId, start, end, allFinds);
    String achievementsJson = achievementsJson(userId, start, end);
    Integer rank =
        rankInGroup(
            userId, clusters, discovererByYearEnd, ownersByYearEnd, usersById, activeMembers);

    StringBuilder payload = new StringBuilder();
    payload.append('{');
    payload.append("\"userId\":").append(jsonString(userId)).append(',');
    payload.append("\"year\":").append(year).append(',');
    payload.append("\"cansOwned\":").append(cansOwned).append(',');
    payload.append("\"discoveries\":").append(discoveries).append(',');
    payload.append("\"rarestCan\":").append(rarestCanJson).append(',');
    payload.append("\"favouriteBrand\":").append(favouriteBrandJson).append(',');
    payload.append("\"bestPlace\":").append(bestPlaceJson).append(',');
    payload.append("\"achievementsEarned\":").append(achievementsJson).append(',');
    payload.append("\"rankInGroup\":").append(rank == null ? "null" : rank.toString()).append(',');
    payload.append("\"activeMembers\":").append(activeMembers);
    payload.append('}');
    return payload.toString();
  }

  /**
   * In-memory equivalent of {@code CanonicalResolver.resolveCanonicalId}, resolved from the
   * already-loaded editions map (which includes soft-deleted rows, as {@code findById} does).
   * Follows {@code mergedIntoId} up to {@link #MAX_CANONICAL_HOPS} hops; a missing target returns
   * the last existing edition in the chain, and a cycle or an exhausted hop limit returns the
   * original edition id deterministically.
   */
  private static String resolveCanonicalId(String editionId, Map<String, EditionRow> editionsById) {
    Set<String> seen = new HashSet<>();
    seen.add(editionId);
    String lastExisting = editionId;
    String currentId = editionId;
    for (int hop = 0; hop <= MAX_CANONICAL_HOPS; hop++) {
      EditionRow current = editionsById.get(currentId);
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
      if (hop == MAX_CANONICAL_HOPS) {
        break;
      }
      currentId = nextId;
    }
    return editionId;
  }

  private static String displayName(EditionRow edition, FlavourRow flavour) {
    if (EditionRepository.TYPE_STANDARD.equals(edition.editionType())) {
      return flavour.name();
    }
    return edition.name();
  }

  private String rarestCanJson(
      List<Cluster> callerOwned,
      Map<Cluster, FindRow> discovererByYearEnd,
      Map<Cluster, Set<String>> ownersByYearEnd,
      int activeMembers) {
    Cluster best = null;
    int bestOwnerCount = 0;
    int bestRarity = 0;
    for (Cluster cluster : callerOwned) {
      int ownerCount = ownersByYearEnd.getOrDefault(cluster, Set.of()).size();
      int rarity = RarityCalculator.rarity(ownerCount, activeMembers);
      if (best == null
          || ownerCount < bestOwnerCount
          || (ownerCount == bestOwnerCount && rarity > bestRarity)
          || (ownerCount == bestOwnerCount
              && rarity == bestRarity
              && compareDisplayName(cluster, best) < 0)) {
        best = cluster;
        bestOwnerCount = ownerCount;
        bestRarity = rarity;
      }
    }
    if (best == null) {
      return "null";
    }
    FindRow discoverer = discovererByYearEnd.get(best);
    StringBuilder json = new StringBuilder();
    json.append('{');
    json.append("\"editionId\":").append(jsonString(best.canonical().id())).append(',');
    json.append("\"editionName\":")
        .append(jsonString(displayName(best.canonical(), best.flavour())))
        .append(',');
    json.append("\"brandId\":").append(jsonString(best.brand().id())).append(',');
    json.append("\"brandName\":").append(jsonString(best.brand().name())).append(',');
    json.append("\"flavourId\":").append(jsonString(best.flavour().id())).append(',');
    json.append("\"flavourName\":").append(jsonString(best.flavour().name())).append(',');
    json.append("\"editionType\":").append(jsonString(best.canonical().editionType())).append(',');
    json.append("\"ownerCount\":").append(bestOwnerCount).append(',');
    json.append("\"rarity\":").append(bestRarity).append(',');
    json.append("\"titlePhotoId\":")
        .append(discoverer == null ? "null" : jsonString(discoverer.photoId()));
    json.append('}');
    return json.toString();
  }

  private static int compareDisplayName(Cluster a, Cluster b) {
    int byName =
        String.CASE_INSENSITIVE_ORDER.compare(
            displayName(a.canonical(), a.flavour()), displayName(b.canonical(), b.flavour()));
    if (byName != 0) {
      return byName;
    }
    return a.canonical().id().compareTo(b.canonical().id());
  }

  private String favouriteBrandJson(List<Cluster> callerOwned) {
    if (callerOwned.isEmpty()) {
      return "null";
    }
    Map<String, Integer> counts = new LinkedHashMap<>();
    Map<String, BrandRow> brands = new HashMap<>();
    for (Cluster cluster : callerOwned) {
      counts.merge(cluster.brand().id(), 1, Integer::sum);
      brands.put(cluster.brand().id(), cluster.brand());
    }
    String bestBrandId = null;
    int bestCount = 0;
    for (Map.Entry<String, Integer> entry : counts.entrySet()) {
      if (bestBrandId == null
          || entry.getValue() > bestCount
          || (entry.getValue() == bestCount
              && compareBrand(entry.getKey(), bestBrandId, brands) < 0)) {
        bestBrandId = entry.getKey();
        bestCount = entry.getValue();
      }
    }
    BrandRow brand = brands.get(bestBrandId);
    return "{"
        + "\"brandId\":"
        + jsonString(brand.id())
        + ",\"brandName\":"
        + jsonString(brand.name())
        + ",\"editionCount\":"
        + bestCount
        + "}";
  }

  private static int compareBrand(String aId, String bId, Map<String, BrandRow> brands) {
    int byName =
        String.CASE_INSENSITIVE_ORDER.compare(brands.get(aId).name(), brands.get(bId).name());
    if (byName != 0) {
      return byName;
    }
    return aId.compareTo(bId);
  }

  private String bestPlaceJson(String userId, Instant start, Instant end, List<FindRow> allFinds) {
    Map<PlaceKey, Integer> counts = new LinkedHashMap<>();
    for (FindRow find : allFinds) {
      if (!find.userId().equals(userId)) {
        continue;
      }
      if (find.effectiveFoundAt().isBefore(start) || !find.effectiveFoundAt().isBefore(end)) {
        continue;
      }
      if (isBlank(find.placeCountry()) && isBlank(find.placeText())) {
        continue;
      }
      counts.merge(new PlaceKey(find.placeCountry(), find.placeText()), 1, Integer::sum);
    }
    if (counts.isEmpty()) {
      return "null";
    }
    PlaceKey best = null;
    int bestCount = 0;
    for (Map.Entry<PlaceKey, Integer> entry : counts.entrySet()) {
      if (best == null
          || entry.getValue() > bestCount
          || (entry.getValue() == bestCount && comparePlace(entry.getKey(), best) < 0)) {
        best = entry.getKey();
        bestCount = entry.getValue();
      }
    }
    return "{"
        + "\"placeText\":"
        + jsonNullable(best.placeText())
        + ",\"placeCountry\":"
        + jsonNullable(best.placeCountry())
        + ",\"count\":"
        + bestCount
        + "}";
  }

  private record PlaceKey(String placeCountry, String placeText) {}

  private static int comparePlace(PlaceKey a, PlaceKey b) {
    int byCountry = compareNullsLast(a.placeCountry(), b.placeCountry());
    if (byCountry != 0) {
      return byCountry;
    }
    return compareNullsLast(a.placeText(), b.placeText());
  }

  private static int compareNullsLast(String a, String b) {
    if (a == null && b == null) {
      return 0;
    }
    if (a == null) {
      return 1;
    }
    if (b == null) {
      return -1;
    }
    return a.compareTo(b);
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }

  private String achievementsJson(String userId, Instant start, Instant end) {
    List<EarnedRow> earned = repository.achievementsEarnedInRange(userId, start, end);
    StringBuilder json = new StringBuilder("[");
    for (int i = 0; i < earned.size(); i++) {
      EarnedRow row = earned.get(i);
      if (i > 0) {
        json.append(',');
      }
      json.append('{');
      json.append("\"code\":").append(jsonString(row.code())).append(',');
      json.append("\"name\":").append(jsonString(row.name())).append(',');
      json.append("\"tier\":").append(jsonString(row.tier())).append(',');
      json.append("\"icon\":").append(jsonNullable(row.icon())).append(',');
      json.append("\"earnedAt\":").append(jsonString(Timestamps.format(row.earnedAt())));
      json.append('}');
    }
    json.append(']');
    return json.toString();
  }

  private Integer rankInGroup(
      String userId,
      List<Cluster> clusters,
      Map<Cluster, FindRow> discovererByYearEnd,
      Map<Cluster, Set<String>> ownersByYearEnd,
      Map<String, UserRow> usersById,
      int activeMembers) {
    if (!usersById.containsKey(userId)) {
      return null;
    }
    UserRow caller = usersById.get(userId);
    if (caller.disabledAt() != null || caller.deletedAt() != null) {
      return null;
    }
    Map<String, Integer> points = new HashMap<>();
    Map<String, Integer> discoveries = new HashMap<>();
    for (Cluster cluster : clusters) {
      int ownerCount = ownersByYearEnd.getOrDefault(cluster, Set.of()).size();
      int rarity = RarityCalculator.rarity(ownerCount, activeMembers);
      for (String ownerId : ownersByYearEnd.getOrDefault(cluster, Set.of())) {
        points.merge(ownerId, rarity, Integer::sum);
      }
      FindRow discoverer = discovererByYearEnd.get(cluster);
      if (discoverer != null) {
        UserRow discovererUser = usersById.get(discoverer.userId());
        if (discovererUser != null
            && discovererUser.disabledAt() == null
            && discovererUser.deletedAt() == null) {
          points.merge(discoverer.userId(), 10, Integer::sum);
          discoveries.merge(discoverer.userId(), 1, Integer::sum);
        }
      }
    }
    List<UserRow> activeUsers = new ArrayList<>();
    for (UserRow user : usersById.values()) {
      if (user.disabledAt() == null && user.deletedAt() == null) {
        activeUsers.add(user);
      }
    }
    activeUsers.sort(
        Comparator.comparingInt((UserRow u) -> points.getOrDefault(u.id(), 0))
            .reversed()
            .thenComparing(
                Comparator.comparingInt((UserRow u) -> discoveries.getOrDefault(u.id(), 0))
                    .reversed())
            .thenComparing(UserRow::createdAt)
            .thenComparing(UserRow::id));
    for (int i = 0; i < activeUsers.size(); i++) {
      if (activeUsers.get(i).id().equals(userId)) {
        return i + 1;
      }
    }
    return null;
  }

  private static String jsonString(String value) {
    if (value == null) {
      return "null";
    }
    StringBuilder out = new StringBuilder("\"");
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      switch (c) {
        case '"' -> out.append("\\\"");
        case '\\' -> out.append("\\\\");
        case '\n' -> out.append("\\n");
        case '\r' -> out.append("\\r");
        case '\t' -> out.append("\\t");
        case '\b' -> out.append("\\b");
        case '\f' -> out.append("\\f");
        default -> {
          if (c < 0x20) {
            out.append(String.format("\\u%04x", (int) c));
          } else {
            out.append(c);
          }
        }
      }
    }
    out.append('"');
    return out.toString();
  }

  private static String jsonNullable(String value) {
    return value == null ? "null" : jsonString(value);
  }
}
