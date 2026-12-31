package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.catalog.EditionRepository;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Collection endpoints: own collection and other members' collections (E1-S7). */
@Service
public class CollectionService {

  static final String FORMER_MEMBER_DISPLAY_NAME = "Former member";

  private final FindRepository findRepository;
  private final UserRepository userRepository;
  private final FindService findService;
  private final CanonicalResolver canonicalResolver;
  private final EditionRepository editionRepository;

  public CollectionService(
      FindRepository findRepository,
      UserRepository userRepository,
      FindService findService,
      CanonicalResolver canonicalResolver,
      EditionRepository editionRepository) {
    this.findRepository = findRepository;
    this.userRepository = userRepository;
    this.findService = findService;
    this.canonicalResolver = canonicalResolver;
    this.editionRepository = editionRepository;
  }

  /** Own collection: finds on active editions, newest effective time first. */
  public List<Map<String, Object>> myCollection(String userId) {
    return collectionItems(userId);
  }

  /**
   * Collection of another user as an envelope {@code {user, items}}; former members get an empty
   * items list, disabled/unknown users 404.
   */
  public Map<String, Object> userCollection(String targetUserId) {
    UserRepository.UserRecord user =
        userRepository.findById(targetUserId).orElseThrow(() -> notFoundUser());
    // Check deleted first: a former member has both deleted_at and disabled_at set (admin delete
    // and self-delete), so the deleted check must win to return an empty envelope instead of 404.
    if (user.deletedAt() != null) {
      // Former member: collection removed, keep the endpoint usable with an empty items list.
      return envelope(userMap(user, true), List.of());
    }
    if (user.disabledAt() != null) {
      throw notFoundUser();
    }
    return envelope(userMap(user, false), collectionItems(targetUserId));
  }

  private Map<String, Object> envelope(Map<String, Object> user, List<Map<String, Object>> items) {
    Map<String, Object> envelope = new LinkedHashMap<>();
    envelope.put("user", user);
    envelope.put("items", items);
    return envelope;
  }

  private Map<String, Object> userMap(UserRepository.UserRecord user, boolean formerMember) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", user.id());
    map.put("displayName", formerMember ? FORMER_MEMBER_DISPLAY_NAME : user.displayName());
    map.put("formerMember", formerMember);
    return map;
  }

  /**
   * Collection items, one per canonical edition (E3-S3): finds on non-deleted editions are grouped
   * by their canonical edition and the user's earliest find in the cluster is kept. A deleted
   * canonical edition hides its whole cluster. Newest effective time first. The item reports the
   * canonical edition name, not the merged alias a find may sit on.
   */
  private List<Map<String, Object>> collectionItems(String userId) {
    List<FindRepository.FindWithNames> finds = findRepository.findByUserIdActiveEdition(userId);

    // Earliest find per canonical edition: rows arrive newest-first (effective_found_at DESC,
    // received_at DESC, id DESC), so the last row seen for a cluster is its earliest by that order.
    // The canonical edition record is kept too so the item can report the canonical name instead of
    // the alias name.
    Map<String, CanonicalEntry> earliestByCanonicalId = new LinkedHashMap<>();
    for (FindRepository.FindWithNames row : finds) {
      String canonicalId = canonicalResolver.resolveCanonicalId(row.find().editionId());
      // A deleted canonical edition hides its whole cluster.
      Optional<EditionRepository.EditionRecord> canonicalEdition =
          editionRepository.findById(canonicalId).filter(e -> e.deletedAt() == null);
      if (canonicalEdition.isEmpty()) {
        continue;
      }
      earliestByCanonicalId.put(canonicalId, new CanonicalEntry(canonicalEdition.get(), row));
    }

    List<Map<String, Object>> items = new ArrayList<>();
    for (Map.Entry<String, CanonicalEntry> entry : earliestByCanonicalId.entrySet()) {
      items.add(collectionItemMap(entry.getKey(), entry.getValue()));
    }
    // Newest effective time first, matching the previous collection order.
    items.sort(
        Comparator.comparing((Map<String, Object> item) -> (String) item.get("effectiveFoundAt"))
            .reversed()
            .thenComparing(item -> (String) item.get("findId"), Comparator.reverseOrder()));
    return items;
  }

  /** Canonical edition record plus the user's earliest find row in its cluster. */
  private record CanonicalEntry(
      EditionRepository.EditionRecord canonicalEdition, FindRepository.FindWithNames row) {}

  private Map<String, Object> collectionItemMap(String canonicalEditionId, CanonicalEntry entry) {
    FindRepository.FindWithNames row = entry.row();
    FindRepository.FindRecord find = row.find();
    // Cluster-wide discoverer and title photo (E3-S3).
    String discovererFindId = findService.discovererFindId(canonicalEditionId);
    List<String> clusterIds = canonicalResolver.clusterIds(canonicalEditionId);
    String titlePhotoId = findRepository.findTitlePhotoIdByEditionIds(clusterIds).orElse(null);

    Map<String, Object> map = new LinkedHashMap<>();
    map.put("findId", find.id());
    map.put("editionId", canonicalEditionId);
    map.put("editionName", entry.canonicalEdition().name());
    map.put("editionType", entry.canonicalEdition().editionType());
    map.put("brandId", row.brandId());
    map.put("brandName", row.brandName());
    map.put("flavourId", row.flavourId());
    map.put("flavourName", row.flavourName());
    map.put("photoId", find.photoId());
    map.put("titlePhotoId", titlePhotoId);
    map.put("effectiveFoundAt", Timestamps.format(find.effectiveFoundAt()));
    map.put("placeText", find.placeText());
    map.put("placeCountry", find.placeCountry());
    map.put("isDiscoverer", discovererFindId != null && discovererFindId.equals(find.id()));
    map.put("deleted", false);
    return map;
  }

  private ApiException notFoundUser() {
    return new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found");
  }
}
