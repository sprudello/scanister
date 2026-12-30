package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Collection endpoints: own collection and other members' collections (E1-S7). */
@Service
public class CollectionService {

  private final FindRepository findRepository;
  private final UserRepository userRepository;
  private final FindService findService;

  public CollectionService(
      FindRepository findRepository, UserRepository userRepository, FindService findService) {
    this.findRepository = findRepository;
    this.userRepository = userRepository;
    this.findService = findService;
  }

  /** Own collection: finds on active editions, newest effective time first. */
  public List<Map<String, Object>> myCollection(String userId) {
    return collectionItems(userId);
  }

  /** Collection of another user; former members get an empty list, disabled/unknown users 404. */
  public List<Map<String, Object>> userCollection(String targetUserId) {
    UserRepository.UserRecord user =
        userRepository.findById(targetUserId).orElseThrow(() -> notFoundUser());
    // Check deleted first: a former member has both deleted_at and disabled_at set (admin delete
    // and self-delete), so the deleted check must win to return an empty list instead of 404.
    if (user.deletedAt() != null) {
      // Former member: collection removed, keep the endpoint usable with an empty list.
      return List.of();
    }
    if (user.disabledAt() != null) {
      throw notFoundUser();
    }
    return collectionItems(targetUserId);
  }

  private List<Map<String, Object>> collectionItems(String userId) {
    List<FindRepository.FindWithNames> finds = findRepository.findByUserIdActiveEdition(userId);
    return finds.stream().map(this::collectionItemMap).toList();
  }

  private Map<String, Object> collectionItemMap(FindRepository.FindWithNames row) {
    FindRepository.FindRecord find = row.find();
    String discovererFindId = findService.discovererFindId(find.editionId());
    String titlePhotoId = findRepository.findTitlePhotoId(find.editionId()).orElse(null);

    Map<String, Object> map = new LinkedHashMap<>();
    map.put("findId", find.id());
    map.put("editionId", find.editionId());
    map.put("editionName", row.editionName());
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
