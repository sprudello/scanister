package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.catalog.BrandRepository;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.catalog.EditionRepository;
import ch.sprudello.scanister.catalog.FlavourRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Private wish list (E5-S3): one row per (user, edition). Reads resolve merged aliases to their
 * canonical edition and hide deleted clusters until restored; rows stay for merged aliases and
 * soft-deleted editions so an undo merge or restore shows the wish again.
 */
@Service
public class WishlistService {

  private final WishlistRepository wishlistRepository;
  private final EditionRepository editionRepository;
  private final FlavourRepository flavourRepository;
  private final BrandRepository brandRepository;
  private final FindRepository findRepository;
  private final CanonicalResolver canonicalResolver;
  private final Clock clock;

  public WishlistService(
      WishlistRepository wishlistRepository,
      EditionRepository editionRepository,
      FlavourRepository flavourRepository,
      BrandRepository brandRepository,
      FindRepository findRepository,
      CanonicalResolver canonicalResolver,
      Clock clock) {
    this.wishlistRepository = wishlistRepository;
    this.editionRepository = editionRepository;
    this.flavourRepository = flavourRepository;
    this.brandRepository = brandRepository;
    this.findRepository = findRepository;
    this.canonicalResolver = canonicalResolver;
    this.clock = clock;
  }

  /** Own wish list: full DTOs per canonical edition, newest wish first. */
  @Transactional(readOnly = true)
  public List<Map<String, Object>> listWishlist(String userId) {
    List<Map<String, Object>> items = new ArrayList<>();
    for (VisibleWish wish : visibleWishes(userId)) {
      items.add(wishDto(wish));
    }
    return items;
  }

  /**
   * Adds the canonical edition to the wish list; idempotent no-op when already wished. Existing
   * rows of the user that resolve to the same canonical edition are detected cluster-wide (a stale
   * second device or a merged alias PUT must not create a second row), and the earliest stored
   * createdAt across those rows is returned.
   */
  @Transactional
  public Map<String, Object> addWish(String userId, String editionId) {
    if (editionId == null || editionId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionId is required");
    }

    EditionRepository.EditionRecord edition =
        editionRepository.findById(editionId).orElseThrow(() -> notFoundEdition());
    // A merged alias resolves to its canonical edition (E3-S3); the wish is stored on the
    // canonical id so it survives further merges of the alias.
    String canonicalId = canonicalResolver.resolveCanonicalId(edition.id());
    requireVisibleCanonical(canonicalId);

    // Cluster-wide duplicate check: any existing row whose edition resolves to the target
    // canonical id means the wish already exists; keep its earliest createdAt and insert nothing.
    Instant earliest = null;
    for (WishlistRepository.WishlistRow row : wishlistRepository.findByUserId(userId)) {
      if (!canonicalResolver.resolveCanonicalId(row.editionId()).equals(canonicalId)) {
        continue;
      }
      if (earliest == null || row.createdAt().isBefore(earliest)) {
        earliest = row.createdAt();
      }
    }
    if (earliest != null) {
      return wishDto(new VisibleWish(canonicalId, earliest));
    }

    wishlistRepository.insertIgnore(userId, canonicalId, clock.instant());
    WishlistRepository.WishlistRow row =
        wishlistRepository.findByUserAndEdition(userId, canonicalId).orElseThrow();
    return wishDto(new VisibleWish(canonicalId, row.createdAt()));
  }

  /**
   * Removes the user's wishes for an edition cluster: the raw id, its canonical id and every id in
   * the merge cluster (so an undo merge cannot resurrect the wish). Always 200; unknown or
   * non-wished editions report {@code removed: false}.
   */
  @Transactional
  public Map<String, Object> removeWish(String userId, String editionId) {
    if (editionId == null || editionId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionId is required");
    }

    List<String> targetIds = new ArrayList<>();
    targetIds.add(editionId);
    String canonicalOrRaw = editionId;
    Optional<EditionRepository.EditionRecord> edition = editionRepository.findById(editionId);
    if (edition.isPresent()) {
      // Resolve the canonical even for deleted editions so a soft-deleted alias still removes its
      // cluster rows.
      canonicalOrRaw = canonicalResolver.resolveCanonicalId(editionId);
      targetIds.add(canonicalOrRaw);
      targetIds.addAll(canonicalResolver.clusterIds(canonicalOrRaw));
    }

    int removed = wishlistRepository.deleteByUserIdAndEditionIds(userId, targetIds);

    Map<String, Object> map = new LinkedHashMap<>();
    map.put("editionId", canonicalOrRaw);
    map.put("removed", removed > 0);
    return map;
  }

  /**
   * Minimal sync view for the offline client: {@code {editionId, createdAt}} per canonical edition,
   * deduped keeping the earliest createdAt, hidden clusters excluded, newest first.
   */
  @Transactional(readOnly = true)
  public List<Map<String, Object>> syncWishlist(String userId) {
    List<Map<String, Object>> items = new ArrayList<>();
    for (VisibleWish wish : visibleWishes(userId)) {
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("editionId", wish.canonicalEditionId());
      map.put("createdAt", Timestamps.format(wish.createdAt()));
      items.add(map);
    }
    return items;
  }

  /** One visible wish: canonical edition id plus the stored createdAt of the earliest row. */
  private record VisibleWish(String canonicalEditionId, Instant createdAt) {}

  /**
   * Resolves every stored row via the canonical resolver, skips rows whose canonical edition or its
   * flavour/brand ancestors are missing or deleted, dedupes per canonical id keeping the earliest
   * createdAt, and sorts newest first (createdAt DESC, editionId ASC). Rows arrive newest-first, so
   * the last row seen for a cluster is its earliest by that order.
   */
  private List<VisibleWish> visibleWishes(String userId) {
    Map<String, VisibleWish> earliestByCanonicalId = new LinkedHashMap<>();
    for (WishlistRepository.WishlistRow row : wishlistRepository.findByUserId(userId)) {
      String canonicalId = canonicalResolver.resolveCanonicalId(row.editionId());
      if (!isVisible(canonicalId)) {
        continue;
      }
      earliestByCanonicalId.put(canonicalId, new VisibleWish(canonicalId, row.createdAt()));
    }
    List<VisibleWish> wishes = new ArrayList<>(earliestByCanonicalId.values());
    wishes.sort(
        Comparator.comparing(VisibleWish::createdAt, Comparator.reverseOrder())
            .thenComparing(VisibleWish::canonicalEditionId));
    return wishes;
  }

  /** True when the canonical edition exists, is not deleted, and its flavour/brand are visible. */
  private boolean isVisible(String canonicalEditionId) {
    Optional<EditionRepository.EditionRecord> canonical =
        editionRepository.findById(canonicalEditionId).filter(e -> e.deletedAt() == null);
    if (canonical.isEmpty()) {
      return false;
    }
    Optional<FlavourRepository.FlavourRecord> flavour =
        flavourRepository
            .findById(canonical.get().flavourId())
            .filter(f -> f.deletedAt() == null);
    if (flavour.isEmpty()) {
      return false;
    }
    return brandRepository
        .findById(flavour.get().brandId())
        .filter(b -> b.deletedAt() == null)
        .isPresent();
  }

  /** Throws 404 EDITION_NOT_FOUND unless the canonical edition and its ancestors are visible. */
  private void requireVisibleCanonical(String canonicalEditionId) {
    EditionRepository.EditionRecord canonical =
        editionRepository
            .findById(canonicalEditionId)
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(() -> notFoundEdition());
    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(canonical.flavourId())
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(() -> notFoundEdition());
    BrandRepository.BrandRecord brand =
        brandRepository
            .findById(flavour.brandId())
            .filter(b -> b.deletedAt() == null)
            .orElseThrow(() -> notFoundEdition());
  }

  /**
   * Full wish list DTO for a canonical edition, following the cluster-wide semantics of the
   * catalogue edition detail (E3-S3): discoverer first owners, cluster-wide places and title photo.
   */
  private Map<String, Object> wishDto(VisibleWish wish) {
    String canonicalId = wish.canonicalEditionId();
    EditionRepository.EditionRecord canonical =
        editionRepository.findById(canonicalId).orElseThrow(() -> notFoundEdition());
    FlavourRepository.FlavourRecord flavour =
        flavourRepository.findById(canonical.flavourId()).orElseThrow(() -> notFoundEdition());
    BrandRepository.BrandRecord brand =
        brandRepository.findById(flavour.brandId()).orElseThrow(() -> notFoundEdition());

    List<String> clusterIds = canonicalResolver.clusterIds(canonicalId);
    FindRepository.ClusterFindInfo info =
        findRepository.findClusterEditionInfo(clusterIds).orElse(null);

    Map<String, Object> map = new LinkedHashMap<>();
    map.put("editionId", canonicalId);
    map.put("createdAt", Timestamps.format(wish.createdAt()));
    map.put("editionName", canonical.name());
    map.put("editionType", canonical.editionType());
    map.put("brandId", brand.id());
    map.put("brandName", brand.name());
    map.put("flavourId", flavour.id());
    map.put("flavourName", flavour.name());
    map.put("titlePhotoId", info != null ? info.titlePhotoId() : null);

    List<FindRepository.OwnerRow> ownerRows =
        findRepository.findActiveOwnersForEditionIds(
            clusterIds, info != null ? info.discovererFindId() : null);
    map.put("ownerCount", ownerRows.size());
    map.put("discovererId", info != null ? info.discovererUserId() : null);
    map.put("discovererName", info != null ? info.discovererName() : null);

    List<Map<String, Object>> owners = new ArrayList<>();
    for (FindRepository.OwnerRow owner : ownerRows) {
      Map<String, Object> ownerMap = new LinkedHashMap<>();
      ownerMap.put("userId", owner.userId());
      ownerMap.put("displayName", owner.displayName());
      ownerMap.put("isDiscoverer", owner.isDiscoverer());
      owners.add(ownerMap);
    }
    // Order: discoverer first, then display name (case-insensitive), then user id — same as the
    // catalogue edition detail.
    owners.sort(
        (a, b) -> {
          boolean aDisc = (Boolean) a.get("isDiscoverer");
          boolean bDisc = (Boolean) b.get("isDiscoverer");
          if (aDisc != bDisc) return aDisc ? -1 : 1;
          String aName = (String) a.get("displayName");
          String bName = (String) b.get("displayName");
          int cmp = (aName == null ? "" : aName).compareToIgnoreCase(bName == null ? "" : bName);
          if (cmp != 0) return cmp;
          return ((String) a.get("userId")).compareTo((String) b.get("userId"));
        });
    map.put("owners", owners);

    List<Map<String, Object>> places = new ArrayList<>();
    for (FindRepository.PlaceRow row :
        findRepository.findPlacesByEditionIdsOrdered(clusterIds)) {
      Map<String, Object> place = new LinkedHashMap<>();
      place.put("userId", row.userId());
      place.put("displayName", row.displayName());
      place.put("placeText", row.placeText());
      place.put("placeCountry", row.placeCountry());
      place.put("foundAt", Timestamps.format(row.foundAt()));
      places.add(place);
    }
    map.put("places", places);

    return map;
  }

  private ApiException notFoundEdition() {
    return new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found");
  }
}
