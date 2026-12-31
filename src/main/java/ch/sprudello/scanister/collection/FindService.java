package ch.sprudello.scanister.collection;

import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.catalog.BrandRepository;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.catalog.EditionRepository;
import ch.sprudello.scanister.catalog.FlavourRepository;
import ch.sprudello.scanister.feed.FeedService;
import ch.sprudello.scanister.photos.PhotoRepository;
import ch.sprudello.scanister.sync.SyncChangeRecorder;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Finds: ownership claims, discoverer logic and title photo selection (E1-S7). */
@Service
public class FindService {

  private final FindRepository findRepository;
  private final PhotoRepository photoRepository;
  private final EditionRepository editionRepository;
  private final FlavourRepository flavourRepository;
  private final BrandRepository brandRepository;
  private final CanonicalResolver canonicalResolver;
  private final EffectiveTimeCalculator effectiveTimeCalculator;
  private final Clock clock;
  private final SyncChangeRecorder changeRecorder;
  private final AchievementService achievementService;
  private final FeedService feedService;

  public FindService(
      FindRepository findRepository,
      PhotoRepository photoRepository,
      EditionRepository editionRepository,
      FlavourRepository flavourRepository,
      BrandRepository brandRepository,
      CanonicalResolver canonicalResolver,
      EffectiveTimeCalculator effectiveTimeCalculator,
      Clock clock,
      SyncChangeRecorder changeRecorder,
      AchievementService achievementService,
      FeedService feedService) {
    this.findRepository = findRepository;
    this.photoRepository = photoRepository;
    this.editionRepository = editionRepository;
    this.flavourRepository = flavourRepository;
    this.brandRepository = brandRepository;
    this.canonicalResolver = canonicalResolver;
    this.effectiveTimeCalculator = effectiveTimeCalculator;
    this.clock = clock;
    this.changeRecorder = changeRecorder;
    this.achievementService = achievementService;
    this.feedService = feedService;
  }

  /** Creates a find for the authenticated user on an active edition with one of their photos. */
  @Transactional
  public Map<String, Object> createFind(
      AuthUser authUser,
      String editionId,
      String photoId,
      String clientFoundAtRaw,
      String placeTextRaw,
      String placeCountryRaw) {
    if (editionId == null || editionId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionId is required");
    }
    if (photoId == null || photoId.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "photoId is required");
    }

    Instant clientFoundAt = parseClientFoundAt(clientFoundAtRaw);
    String placeText = validatePlaceText(placeTextRaw);
    String placeCountry = validatePlaceCountry(placeCountryRaw);

    EditionRepository.EditionRecord edition =
        editionRepository.findById(editionId).orElseThrow(() -> notFoundEdition());
    if (edition.deletedAt() != null || edition.mergedIntoId() != null) {
      throw notFoundEdition();
    }

    // Reject finds on editions whose parent flavour or brand is missing/soft-deleted: consistent
    // with CatalogService guards, hidden data stays hidden.
    FlavourRepository.FlavourRecord flavour =
        flavourRepository.findById(edition.flavourId()).orElseThrow(() -> notFoundEdition());
    if (flavour.deletedAt() != null) {
      throw notFoundEdition();
    }
    BrandRepository.BrandRecord brand =
        brandRepository.findById(flavour.brandId()).orElseThrow(() -> notFoundEdition());
    if (brand.deletedAt() != null) {
      throw notFoundEdition();
    }

    PhotoRepository.PhotoRecord photo =
        photoRepository.findById(photoId).orElseThrow(() -> notFoundPhoto());
    if (photo.deletedAt() != null) {
      throw notFoundPhoto();
    }
    if (!photo.userId().equals(authUser.id())) {
      throw new ApiException(
          HttpStatus.FORBIDDEN, "PHOTO_NOT_OWNED", "Photo belongs to another user");
    }
    if (!photo.editionId().equals(editionId)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "PHOTO_EDITION_MISMATCH", "Photo belongs to another edition");
    }
    // Duplicate ownership is cluster-wide (E3-S3): a find on any non-deleted edition of the
    // canonical's merge cluster counts as an existing find. The edition above is active and not
    // merged, so it is its own canonical edition.
    List<String> clusterIds = canonicalResolver.clusterIds(editionId);
    if (!findRepository.findByEditionIdsAndUserOrdered(clusterIds, authUser.id()).isEmpty()) {
      throw new ApiException(
          HttpStatus.CONFLICT, "FIND_ALREADY_EXISTS", "You already have a find for this edition");
    }
    String existingFindId = findRepository.findPhotoFindId(photoId);
    if (existingFindId != null) {
      throw new ApiException(
          HttpStatus.CONFLICT, "PHOTO_ALREADY_USED", "Photo is already used by a find");
    }

    Instant receivedAt = clock.instant();
    Instant effectiveFoundAt = effectiveTimeCalculator.effectiveFoundAt(clientFoundAt, receivedAt);

    feedService.beforeMutation();

    String findId;
    try {
      // Persist clientFoundAt (defaulting to receivedAt when absent) so the stored/returned value
      // is never null and matches the contract "client_found_at defaults to received_at".
      findId =
          findRepository.insert(
              editionId,
              authUser.id(),
              photoId,
              clientFoundAt != null ? clientFoundAt : receivedAt,
              effectiveFoundAt,
              receivedAt,
              placeText,
              placeCountry);
    } catch (DataIntegrityViolationException e) {
      // Race: a concurrent request inserted the same find or linked this photo first. Re-check
      // both unique constraints cluster-wide (E3-S3) and translate to the proper 409 codes.
      if (!findRepository.findByEditionIdsAndUserOrdered(clusterIds, authUser.id()).isEmpty()) {
        throw new ApiException(
            HttpStatus.CONFLICT, "FIND_ALREADY_EXISTS", "You already have a find for this edition");
      }
      if (findRepository.findPhotoFindId(photoId) != null) {
        throw new ApiException(
            HttpStatus.CONFLICT, "PHOTO_ALREADY_USED", "Photo is already used by a find");
      }
      throw e;
    }
    findRepository.updatePhotoFindId(photoId, findId);

    recomputeEditionDiscoveryState(editionId);

    feedService.recordFindEvent(authUser, editionId, findId);

    changeRecorder.recordFind(findId);
    changeRecorder.recordEdition(editionId);

    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    return findDto(findRepository.findById(findId).orElseThrow());
  }

  /**
   * True if the given find is the discoverer of its edition (earliest effective find with photo).
   */
  public boolean isDiscoverer(String findId) {
    FindRepository.FindRecord find = findRepository.findById(findId).orElse(null);
    if (find == null) {
      return false;
    }
    String discovererFindId = discovererFindId(find.editionId());
    return discovererFindId != null && discovererFindId.equals(findId);
  }

  /**
   * Id of the discoverer find of an edition's merge cluster (E3-S3): the earliest effective find
   * with a photo across all non-deleted editions in the cluster, or null when no find has a photo.
   */
  public String discovererFindId(String editionId) {
    List<String> clusterIds = canonicalResolver.clusterIds(editionId);
    return findRepository.findByEditionIdsOrdered(clusterIds).stream()
        .filter(f -> f.photoId() != null)
        .map(FindRepository.FindRecord::id)
        .findFirst()
        .orElse(null);
  }

  /**
   * Recomputes discoverer, title photo and discovery bonuses for an edition's merge cluster
   * (E3-S3): the earliest effective find with a photo across the cluster is the discoverer, its
   * photo becomes the title photo, and only it keeps the discovery bonus. Sync changes are not
   * recorded here; the caller records its own find and edition.
   */
  private void recomputeEditionDiscoveryState(String editionId) {
    List<String> clusterIds = canonicalResolver.clusterIds(editionId);
    List<FindRepository.FindRecord> finds = findRepository.findByEditionIdsOrdered(clusterIds);
    FindRepository.FindRecord discoverer =
        finds.stream().filter(f -> f.photoId() != null).findFirst().orElse(null);

    findRepository.clearTitlePhotosForEditionIds(clusterIds);
    if (discoverer != null) {
      findRepository.setTitlePhoto(discoverer.photoId());
    }
    for (FindRepository.FindRecord find : finds) {
      int bonus = discoverer != null && find.id().equals(discoverer.id()) ? 10 : 0;
      if (find.discoveryBonus() != bonus) {
        findRepository.updateDiscoveryBonus(find.id(), bonus);
      }
    }
  }

  /** Builds the find DTO with displayName and isDiscoverer from fresh DB state. */
  Map<String, Object> findDto(FindRepository.FindRecord find) {
    String discovererFindId = discovererFindId(find.editionId());
    boolean isDiscoverer = find.id().equals(discovererFindId);

    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", find.id());
    map.put("editionId", find.editionId());
    map.put("userId", find.userId());
    map.put("displayName", findRepository.findDisplayName(find.userId()));
    map.put("photoId", find.photoId());
    map.put(
        "clientFoundAt",
        find.clientFoundAt() != null ? Timestamps.format(find.clientFoundAt()) : null);
    map.put("effectiveFoundAt", Timestamps.format(find.effectiveFoundAt()));
    map.put("receivedAt", Timestamps.format(find.receivedAt()));
    map.put("placeText", find.placeText());
    map.put("placeCountry", find.placeCountry());
    map.put("discoveryBonus", find.discoveryBonus());
    map.put("isDiscoverer", isDiscoverer);
    map.put("createdAt", Timestamps.format(find.createdAt()));
    return map;
  }

  private Instant parseClientFoundAt(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    try {
      return Timestamps.parse(raw.trim());
    } catch (RuntimeException e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid clientFoundAt");
    }
  }

  private String validatePlaceText(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String trimmed = raw.trim();
    if (trimmed.length() > 100) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "placeText must be at most 100 characters");
    }
    return trimmed;
  }

  private String validatePlaceCountry(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String upper = raw.trim().toUpperCase(Locale.ROOT);
    if (!CountryCodes.isValid(upper)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid placeCountry");
    }
    return upper;
  }

  private ApiException notFoundEdition() {
    return new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found");
  }

  private ApiException notFoundPhoto() {
    return new ApiException(HttpStatus.NOT_FOUND, "PHOTO_NOT_FOUND", "Photo not found");
  }
}
