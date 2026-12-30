package ch.sprudello.scanister.points;

import ch.sprudello.scanister.auth.UserRepository;
import ch.sprudello.scanister.catalog.BrandRepository;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.catalog.EditionRepository;
import ch.sprudello.scanister.catalog.FlavourRepository;
import ch.sprudello.scanister.collection.FindRepository;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Service;

/** Points and rarity engine (E4-S1). */
@Service
public class PointsService {

  public static final String RARITY_EXPLANATION =
      "Rarity is 5 when you are the only active member and own the edition, and 0 when nobody owns it; otherwise it is 1 + floor(4 * (M - k) / (M - 1)), where M is the number of active members (not disabled or deleted) and k is the number of distinct active owners of the edition's canonical cluster, clamped to 1-5.";

  private final UserRepository userRepository;
  private final FindRepository findRepository;
  private final EditionRepository editionRepository;
  private final CanonicalResolver canonicalResolver;
  private final FlavourRepository flavourRepository;
  private final BrandRepository brandRepository;

  public PointsService(
      UserRepository userRepository,
      FindRepository findRepository,
      EditionRepository editionRepository,
      CanonicalResolver canonicalResolver,
      FlavourRepository flavourRepository,
      BrandRepository brandRepository) {
    this.userRepository = userRepository;
    this.findRepository = findRepository;
    this.editionRepository = editionRepository;
    this.canonicalResolver = canonicalResolver;
    this.flavourRepository = flavourRepository;
    this.brandRepository = brandRepository;
  }

  public int activeMemberCount() {
    return userRepository.countActiveMembers();
  }

  /**
   * Computes points breakdown for an edition cluster.
   *
   * @param activeMembers total number of active members
   * @param ownerCount number of distinct active owners of the cluster
   * @param discovererFindId id of the discoverer's find (earliest with photo), or null
   * @param discovererUserId id of the discoverer user, or null
   * @return map with rarity, ownerCount, activeMembers, discovererBonus, activeBonus
   */
  public Map<String, Object> editionPointsForActiveCluster(
      int activeMembers, int ownerCount, String discovererFindId, String discovererUserId) {
    Map<String, Object> result = new LinkedHashMap<>();

    int rarity = RarityCalculator.rarity(ownerCount, activeMembers);
    result.put("rarity", rarity);
    result.put("ownerCount", ownerCount);
    result.put("activeMembers", activeMembers);

    int discovererBonus = 0;
    boolean activeBonus = false;

    if (discovererFindId != null) {
      var findOpt = findRepository.findById(discovererFindId);
      if (findOpt.isPresent() && findOpt.get().discoveryBonus() > 0) {
        discovererBonus = findOpt.get().discoveryBonus();
      }
    }

    if (discovererBonus > 0 && discovererUserId != null) {
      activeBonus =
          userRepository
              .findById(discovererUserId)
              .filter(PointsService::isActiveMember)
              .isPresent();
    }

    result.put("discovererBonus", discovererBonus);
    result.put("activeBonus", activeBonus);

    return result;
  }

  /**
   * Computes the current user's points, rank, and breakdown.
   *
   * @param userId id of the user to compute points for
   * @return map with score, rank, discoveries, activeMembers, raritySum, bonusSum, breakdown,
   *     rarityExplanation
   */
  public Map<String, Object> getMe(String userId) {
    RankingSnapshot snapshot = computeRanking();

    // Find the requested user's entry in the ranked list.
    RankedUser myRecord = null;
    int rank = -1;
    for (int i = 0; i < snapshot.ranked().size(); i++) {
      if (snapshot.ranked().get(i).user().id().equals(userId)) {
        myRecord = snapshot.ranked().get(i);
        rank = i + 1;
        break;
      }
    }

    Map<String, Object> result = new LinkedHashMap<>();

    if (myRecord != null) {
      // Sort breakdown by rarity desc, editionName case-insensitive asc, editionId asc.
      List<Map<String, Object>> sortedBreakdown = new ArrayList<>(myRecord.breakdown());
      sortedBreakdown.sort(
          Comparator.<Map<String, Object>>comparingInt(m -> (Integer) m.get("rarity"))
              .reversed()
              .thenComparing(
                  m -> ((String) m.get("editionName")).toLowerCase(Locale.ROOT),
                  Comparator.naturalOrder())
              .thenComparing(m -> (String) m.get("editionId")));

      result.put("score", myRecord.score());
      result.put("rank", rank);
      result.put("discoveries", myRecord.discoveries());
      result.put("activeMembers", snapshot.activeMembers());
      result.put("raritySum", myRecord.raritySum());
      result.put("bonusSum", myRecord.bonusSum());
      result.put("breakdown", sortedBreakdown);
    } else {
      // Inactive or unknown user: zero entry with null rank.
      result.put("score", 0);
      result.put("rank", null);
      result.put("discoveries", 0);
      result.put("activeMembers", snapshot.activeMembers());
      result.put("raritySum", 0);
      result.put("bonusSum", 0);
      result.put("breakdown", List.of());
    }

    result.put("rarityExplanation", RARITY_EXPLANATION);
    return result;
  }

  /**
   * Computes the group ranking for all active members.
   *
   * @param currentUserId id of the currently authenticated user (for isCurrentUser flag)
   * @return list of ranked users with points, discoveries, and user summary
   */
  public List<Map<String, Object>> ranking(String currentUserId) {
    RankingSnapshot snapshot = computeRanking();

    List<Map<String, Object>> result = new ArrayList<>();
    for (int i = 0; i < snapshot.ranked().size(); i++) {
      RankedUser r = snapshot.ranked().get(i);

      // Build nested user summary.
      Map<String, Object> userSummary = new LinkedHashMap<>();
      userSummary.put("id", r.user().id());
      userSummary.put("displayName", r.user().displayName());
      userSummary.put("role", r.user().role());

      // Build entry with all required fields in order.
      Map<String, Object> entry = new LinkedHashMap<>();
      entry.put("rank", i + 1);
      entry.put("userId", r.user().id());
      entry.put("displayName", r.user().displayName());
      entry.put("role", r.user().role());
      entry.put("user", userSummary);
      entry.put("points", r.score());
      entry.put("ownedCount", r.breakdown().size());
      entry.put("discoveries", r.discoveries());
      entry.put("isCurrentUser", r.user().id().equals(currentUserId));

      result.add(entry);
    }

    return result;
  }

  /** Computes the ranking snapshot for all active members. */
  private RankingSnapshot computeRanking() {
    // Build set of active users (not disabled or deleted).
    List<UserRepository.UserRecord> allUsers = userRepository.findAll();
    Map<String, UserRepository.UserRecord> activeUsersById = new LinkedHashMap<>();
    for (UserRepository.UserRecord user : allUsers) {
      if (isActiveMember(user)) {
        activeUsersById.put(user.id(), user);
      }
    }
    int M = activeUsersById.size();

    // Load all editions and group by canonical cluster.
    List<EditionRepository.EditionRecord> allEditions = editionRepository.findAll();
    Map<String, EditionRepository.EditionRecord> editionsById = new LinkedHashMap<>();
    for (EditionRepository.EditionRecord e : allEditions) {
      editionsById.put(e.id(), e);
    }

    // Group non-deleted editions by canonical id.
    Map<String, List<String>> clusterEditionIds = new LinkedHashMap<>();
    for (EditionRepository.EditionRecord e : allEditions) {
      if (e.deletedAt() == null) {
        String canonicalId = canonicalResolver.resolveCanonicalId(e.id());
        clusterEditionIds.computeIfAbsent(canonicalId, k -> new ArrayList<>()).add(e.id());
      }
    }

    // Per-user accumulators.
    Map<String, RankedUser> userRecords = new LinkedHashMap<>();
    for (UserRepository.UserRecord user : activeUsersById.values()) {
      userRecords.put(user.id(), new RankedUser(user, 0, 0, new ArrayList<>(), 0, 0));
    }

    // Process each canonical cluster.
    for (Map.Entry<String, List<String>> entry : clusterEditionIds.entrySet()) {
      String canonicalId = entry.getKey();
      List<String> clusterIds = entry.getValue();

      EditionRepository.EditionRecord canonical = editionsById.get(canonicalId);
      if (canonical == null || canonical.deletedAt() != null) {
        continue;
      }

      var flavourOpt =
          flavourRepository.findById(canonical.flavourId()).filter(f -> f.deletedAt() == null);
      if (flavourOpt.isEmpty()) {
        continue;
      }
      FlavourRepository.FlavourRecord flavour = flavourOpt.get();

      var brandOpt = brandRepository.findById(flavour.brandId()).filter(b -> b.deletedAt() == null);
      if (brandOpt.isEmpty()) {
        continue;
      }
      BrandRepository.BrandRecord brand = brandOpt.get();

      // Get all finds in the cluster, ordered by effective time.
      List<FindRepository.FindRecord> finds = findRepository.findByEditionIdsOrdered(clusterIds);

      // Group active owners and their finds.
      Map<String, List<FindRepository.FindRecord>> ownerFinds = new LinkedHashMap<>();
      for (FindRepository.FindRecord find : finds) {
        if (activeUsersById.containsKey(find.userId())) {
          ownerFinds.computeIfAbsent(find.userId(), k -> new ArrayList<>()).add(find);
        }
      }

      int k = ownerFinds.size();
      int rarity = RarityCalculator.rarity(k, M);

      // Discoverer: first find with photo in the ordered list.
      FindRepository.FindRecord discoverer = null;
      for (FindRepository.FindRecord find : finds) {
        if (find.photoId() != null) {
          discoverer = find;
          break;
        }
      }

      // Increment discoveries count for the discoverer if active.
      if (discoverer != null && activeUsersById.containsKey(discoverer.userId())) {
        RankedUser record = userRecords.get(discoverer.userId());
        if (record != null) {
          userRecords.put(
              discoverer.userId(),
              new RankedUser(
                  record.user(),
                  record.score(),
                  record.discoveries() + 1,
                  record.breakdown(),
                  record.raritySum(),
                  record.bonusSum()));
        }
      }

      // Process each owner.
      for (Map.Entry<String, List<FindRepository.FindRecord>> ownerEntry : ownerFinds.entrySet()) {
        String ownerId = ownerEntry.getKey();

        // Bonus: the discoverer's stored discovery bonus for this cluster (0 for non-discoverers).
        int bonus =
            discoverer != null && ownerId.equals(discoverer.userId())
                ? discoverer.discoveryBonus()
                : 0;

        RankedUser record = userRecords.get(ownerId);
        if (record == null) {
          continue;
        }

        int newScore = record.score() + rarity + bonus;
        int newRaritySum = record.raritySum() + rarity;
        int newBonusSum = record.bonusSum() + bonus;

        // Add breakdown item.
        Map<String, Object> breakdownItem = new LinkedHashMap<>();
        breakdownItem.put("editionId", canonicalId);
        breakdownItem.put("editionName", canonical.name());
        breakdownItem.put("editionType", canonical.editionType());
        breakdownItem.put("brandId", brand.id());
        breakdownItem.put("brandName", brand.name());
        breakdownItem.put("flavourId", flavour.id());
        breakdownItem.put("flavourName", flavour.name());
        breakdownItem.put("rarity", rarity);
        breakdownItem.put("owners", k);
        breakdownItem.put("activeMembers", M);
        breakdownItem.put("bonus", bonus);

        List<Map<String, Object>> newBreakdown = new ArrayList<>(record.breakdown());
        newBreakdown.add(breakdownItem);

        userRecords.put(
            ownerId,
            new RankedUser(
                record.user(),
                newScore,
                record.discoveries(),
                newBreakdown,
                newRaritySum,
                newBonusSum));
      }
    }

    // Build ranked list.
    List<RankedUser> sortedRecords = new ArrayList<>(userRecords.values());
    sortedRecords.sort(
        Comparator.comparingInt(RankedUser::score)
            .reversed()
            .thenComparing(Comparator.comparingInt(RankedUser::discoveries).reversed())
            .thenComparing(
                r -> r.user().createdAt(), Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(r -> r.user().id()));

    return new RankingSnapshot(M, sortedRecords);
  }

  /**
   * Returns true if the user is active (not disabled or deleted) and has an ADMIN or MEMBER role.
   */
  private static boolean isActiveMember(UserRepository.UserRecord user) {
    return user.disabledAt() == null
        && user.deletedAt() == null
        && ("ADMIN".equals(user.role()) || "MEMBER".equals(user.role()));
  }

  /** Internal record for accumulating user points. */
  private record RankedUser(
      UserRepository.UserRecord user,
      int score,
      int discoveries,
      List<Map<String, Object>> breakdown,
      int raritySum,
      int bonusSum) {}

  /** Snapshot of the computed ranking for all active members. */
  private record RankingSnapshot(int activeMembers, List<RankedUser> ranked) {}
}
