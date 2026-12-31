package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.collection.FindRepository;
import ch.sprudello.scanister.feed.FeedService;
import ch.sprudello.scanister.points.PointsService;
import ch.sprudello.scanister.sync.SyncChangeRecorder;
import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Service for catalogue operations: brands, flavours, editions, EANs. */
@Service
public class CatalogService {

  private final BrandRepository brandRepository;
  private final FlavourRepository flavourRepository;
  private final EditionRepository editionRepository;
  private final EanRepository eanRepository;
  private final FindRepository findRepository;
  private final CanonicalResolver canonicalResolver;
  private final JdbcTemplate jdbcTemplate;
  private final Clock clock;
  private final SyncChangeRecorder changeRecorder;
  private final PointsService pointsService;
  private final AchievementService achievementService;
  private final FeedService feedService;

  public CatalogService(
      BrandRepository brandRepository,
      FlavourRepository flavourRepository,
      EditionRepository editionRepository,
      EanRepository eanRepository,
      FindRepository findRepository,
      CanonicalResolver canonicalResolver,
      JdbcTemplate jdbcTemplate,
      Clock clock,
      SyncChangeRecorder changeRecorder,
      PointsService pointsService,
      AchievementService achievementService,
      FeedService feedService) {
    this.brandRepository = brandRepository;
    this.flavourRepository = flavourRepository;
    this.editionRepository = editionRepository;
    this.eanRepository = eanRepository;
    this.findRepository = findRepository;
    this.canonicalResolver = canonicalResolver;
    this.jdbcTemplate = jdbcTemplate;
    this.clock = clock;
    this.changeRecorder = changeRecorder;
    this.pointsService = pointsService;
    this.achievementService = achievementService;
    this.feedService = feedService;
  }

  /** Validates a name: stripped, non-empty, ≤120 code points, contains letters or digits. */
  public static String validateName(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Name must not be empty");
    }
    String trimmed = raw.strip();
    if (trimmed.codePointCount(0, trimmed.length()) > 120) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Name must be at most 120 characters");
    }
    String normalized = NameNormalizer.normalize(trimmed);
    if (normalized.isEmpty()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Name must contain letters or digits");
    }
    return trimmed;
  }

  /** Validates source: optional, defaults to OURS, allowed OURS or OPEN_FOOD_FACTS. */
  public static String validateSource(String raw) {
    if (raw == null || raw.isBlank()) {
      return "OURS";
    }
    if (!"OURS".equals(raw) && !"OPEN_FOOD_FACTS".equals(raw)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Invalid source; must be OURS or OPEN_FOOD_FACTS");
    }
    return raw;
  }

  /** Validates EAN code: digits only, length 8, 12, or 13. Returns trimmed code or throws 400. */
  public static String validateEanCode(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "EAN code must not be empty");
    }
    String trimmed = raw.trim();
    if (!trimmed.matches("^(\\d{8}|\\d{12}|\\d{13})$")) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "EAN code must be 8, 12, or 13 digits");
    }
    return trimmed;
  }

  @Transactional
  public Map<String, Object> createBrand(String name, String source, String createdBy) {
    feedService.beforeMutation();
    String trimmedName = validateName(name);
    String validatedSource = validateSource(source);
    String normalizedName = NameNormalizer.normalize(trimmedName);
    Instant now = clock.instant();

    Optional<BrandRepository.BrandRecord> existing =
        brandRepository.findByNormalizedName(normalizedName);
    if (existing.isPresent()) {
      throw new ApiException(
          HttpStatus.CONFLICT, "DUPLICATE_BRAND", "Brand with this name already exists");
    }

    try {
      String id =
          brandRepository.insert(trimmedName, normalizedName, validatedSource, createdBy, now);
      BrandRepository.BrandRecord brand = brandRepository.findById(id).orElseThrow();
      changeRecorder.recordBrand(id);
      achievementService.evaluateAfterMutation();
      feedService.afterMutation();
      return brandMap(brand);
    } catch (DataIntegrityViolationException e) {
      throw new ApiException(
          HttpStatus.CONFLICT, "DUPLICATE_BRAND", "Brand with this name already exists");
    }
  }

  public List<Map<String, Object>> listBrands(String userId) {
    List<BrandRepository.BrandRecord> brands = brandRepository.findAllActive();
    Map<String, BrandRepository.BrandStats> statsById =
        brandRepository.statsForActiveBrands(userId);
    return brands.stream()
        .map(brand -> {
          Map<String, Object> map = brandMap(brand);
          BrandRepository.BrandStats stats = statsById.get(brand.id());
          map.put("flavourCount", stats != null ? stats.flavourCount() : 0);
          map.put("editionCount", stats != null ? stats.editionCount() : 0);
          map.put("ownedEditionCount", stats != null ? stats.ownedEditionCount() : 0);
          return map;
        })
        .toList();
  }

  public Map<String, Object> getBrandDetail(String id, String userId) {
    BrandRepository.BrandRecord brand =
        brandRepository
            .findById(id)
            .filter(b -> b.deletedAt() == null)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "BRAND_NOT_FOUND", "Brand not found"));

    Map<String, Object> map = brandMap(brand);
    map.put("ownedEditionCount", brandRepository.countOwnedEditions(id, userId));
    List<FlavourRepository.FlavourRecord> flavours = flavourRepository.findByBrandIdActive(id);
    Map<String, FlavourRepository.FlavourStats> statsByFlavourId =
        flavourRepository.statsByBrand(id, userId);
    // Bulk edition load for the whole brand (no per-flavour queries): group the repo-ordered
    // editions by flavourId and reuse the cluster-aware summaries of flavour detail (E12-S1).
    List<EditionRepository.EditionRecord> editions = editionRepository.findByBrandIdActive(id);
    Set<String> ownedIds = editionRepository.findEditionIdsOwnedByUserInBrand(id, userId);
    int activeMembers = pointsService.activeMemberCount();
    Map<String, List<Map<String, Object>>> editionsByFlavourId = new LinkedHashMap<>();
    for (EditionRepository.EditionRecord edition : editions) {
      editionsByFlavourId
          .computeIfAbsent(edition.flavourId(), key -> new java.util.ArrayList<>())
          .add(editionSummaryClusterAware(edition, ownedIds.contains(edition.id()), activeMembers));
    }
    List<Map<String, Object>> flavourMaps =
        flavours.stream()
            .map(f -> {
              Map<String, Object> fm = flavourMap(f);
              FlavourRepository.FlavourStats stats = statsByFlavourId.get(f.id());
              fm.put("editionCount", stats != null ? stats.editionCount() : 0);
              fm.put("ownedEditionCount", stats != null ? stats.ownedEditionCount() : 0);
              fm.put("editions", editionsByFlavourId.getOrDefault(f.id(), List.of()));
              return fm;
            })
            .toList();
    map.put("flavours", flavourMaps);
    return map;
  }

  @Transactional
  public Map<String, Object> createFlavour(
      String brandId, String name, String source, String createdBy) {
    feedService.beforeMutation();
    String trimmedName = validateName(name);
    String validatedSource = validateSource(source);

    BrandRepository.BrandRecord brand =
        brandRepository
            .findById(brandId)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "BRAND_NOT_FOUND", "Brand not found"));

    // Reject soft-deleted brands: they are invisible to clients and must not receive new flavours.
    if (brand.deletedAt() != null) {
      throw new ApiException(HttpStatus.NOT_FOUND, "BRAND_NOT_FOUND", "Brand not found");
    }

    String normalizedName = NameNormalizer.normalize(trimmedName);
    Instant now = clock.instant();

    Optional<FlavourRepository.FlavourRecord> existing =
        flavourRepository.findByBrandAndNormalizedName(brandId, normalizedName);
    if (existing.isPresent()) {
      throw new ApiException(
          HttpStatus.CONFLICT,
          "DUPLICATE_FLAVOUR",
          "Flavour with this name already exists under this brand");
    }

    try {
      String id =
          flavourRepository.insert(
              brandId, trimmedName, normalizedName, validatedSource, createdBy, now);
      FlavourRepository.FlavourRecord flavour = flavourRepository.findById(id).orElseThrow();
      changeRecorder.recordFlavour(id);
      achievementService.evaluateAfterMutation();
      feedService.afterMutation();
      return flavourMap(flavour);
    } catch (DataIntegrityViolationException e) {
      throw new ApiException(
          HttpStatus.CONFLICT,
          "DUPLICATE_FLAVOUR",
          "Flavour with this name already exists under this brand");
    }
  }

  public Map<String, Object> getFlavourDetail(String id, String userId) {
    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(id)
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found"));

    BrandRepository.BrandRecord brand =
        brandRepository
            .findById(flavour.brandId())
            .filter(b -> b.deletedAt() == null)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "BRAND_NOT_FOUND", "Brand not found"));

    Map<String, Object> map = flavourMap(flavour);
    map.put("brandName", brand.name());
    map.put("ownedEditionCount", flavourRepository.countOwnedEditions(id, userId));

    List<EditionRepository.EditionRecord> editions = editionRepository.findByFlavourIdActive(id);
    Set<String> ownedIds = editionRepository.findEditionIdsOwnedByUserInFlavour(id, userId);
    int activeMembers = pointsService.activeMemberCount();
    // Cluster-aware summaries (E3-S3): each active canonical edition's discoverer, title photo and
    // owner count describe the whole merge cluster.
    List<Map<String, Object>> editionMaps =
        editions.stream()
            .map(e -> editionSummaryClusterAware(e, ownedIds.contains(e.id()), activeMembers))
            .toList();
    map.put("editions", editionMaps);
    return map;
  }

  /** Edition summary with cluster-wide find info and owner count (E3-S3). */
  private Map<String, Object> editionSummaryClusterAware(
      EditionRepository.EditionRecord edition, boolean owned, int activeMembers) {
    List<String> clusterIds = canonicalResolver.clusterIds(edition.id());
    FindRepository.ClusterFindInfo info =
        findRepository.findClusterEditionInfo(clusterIds).orElse(null);
    int ownerCount = findRepository.countActiveOwnersForEditionIds(clusterIds);

    Map<String, Object> map = editionSummaryMap(edition);
    String titlePhotoId = info != null ? info.titlePhotoId() : null;
    String discovererId = info != null ? info.discovererUserId() : null;
    String discovererName = info != null ? info.discovererName() : null;
    map.put("titlePhotoId", titlePhotoId);
    map.put("discovererId", discovererId);
    map.put("discovererName", discovererName);
    map.put("discovered", discovererId != null);
    map.put("ownerCount", ownerCount);
    map.put(
        "points",
        pointsService.editionPointsForActiveCluster(
            activeMembers,
            ownerCount,
            info != null ? info.discovererFindId() : null,
            info != null ? info.discovererUserId() : null));
    map.put("owned", owned);
    return map;
  }

  @Transactional
  public Map<String, Object> createEdition(
      String flavourId, String editionTypeRaw, String name, String source, String createdBy) {
    feedService.beforeMutation();
    // Parse the optional edition type (E11-S3): trimmed uppercase; null/blank means omitted. Only
    // STANDARD and SPECIAL are accepted.
    String editionType = parseEditionType(editionTypeRaw);

    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(flavourId)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found"));

    // Reject soft-deleted flavours: they are invisible to clients and must not receive new
    // editions.
    if (flavour.deletedAt() != null) {
      throw new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found");
    }

    // Also reject if the flavour's brand is soft-deleted: the edition must not be creatable under a
    // deleted brand.
    BrandRepository.BrandRecord brand =
        brandRepository
            .findById(flavour.brandId())
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found"));
    if (brand.deletedAt() != null) {
      throw new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found");
    }

    String validatedSource = validateSource(source);
    Instant now = clock.instant();

    // Resolve the stored name and type (E11-S3): an explicit STANDARD ignores any provided name.
    // When the type is omitted, only a name that normalizes to exactly "standard" maps to the
    // built-in Standard edition (stored with the canonical name); everything else — including
    // punctuation-only or emoji names whose normalized form is empty — stays a Special edition. An
    // explicit SPECIAL requires a name that is not the reserved built-in "Standard".
    String trimmedName;
    String normalizedName;
    boolean standard = EditionRepository.TYPE_STANDARD.equals(editionType);
    if (!standard && editionType == null) {
      // Omitted type: legacy compatibility — a provided name that normalizes to exactly
      // "standard" becomes the built-in Standard edition.
      standard = "standard".equals(NameNormalizer.normalize(name));
    }
    if (standard) {
      trimmedName = "Standard";
      normalizedName = "standard";
    } else {
      trimmedName = validateName(name);
      normalizedName = NameNormalizer.normalize(trimmedName);
      if ("standard".equals(normalizedName)) {
        // Reserved name: only reachable for an explicit SPECIAL now, because an omitted type with
        // a name normalizing to "standard" was resolved to STANDARD above.
        throw new ApiException(
            HttpStatus.BAD_REQUEST,
            "VALIDATION_ERROR",
            "Standard is a built-in edition type; choose Standard instead of entering it as a name");
      }
    }

    // Uniqueness (E11-S3): at most one active Standard per flavour; Special editions keep the
    // existing duplicate-name check within the flavour. The stored type is always explicit: an
    // omitted request type with a name normalizing to exactly "standard" was resolved to STANDARD
    // above, everything else (including punctuation-only names) is a Special edition.
    String effectiveEditionType =
        standard ? EditionRepository.TYPE_STANDARD : EditionRepository.TYPE_SPECIAL;
    if (EditionRepository.TYPE_STANDARD.equals(effectiveEditionType)) {
      Optional<EditionRepository.EditionRecord> existingStandard =
          editionRepository.findActiveStandardByFlavour(flavourId);
      if (existingStandard.isPresent()) {
        throw standardExistsException(existingStandard.get().id());
      }
    } else {
      Optional<EditionRepository.EditionRecord> existing =
          editionRepository.findByFlavourAndNormalizedName(flavourId, normalizedName);
      if (existing.isPresent()) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("existingEditionId", existing.get().id());
        throw ApiException.withDetails(
            HttpStatus.CONFLICT,
            "DUPLICATE_EDITION",
            "Edition with this name already exists under this flavour",
            details);
      }
    }

    try {
      String id =
          editionRepository.insert(
              flavourId,
              effectiveEditionType,
              trimmedName,
              normalizedName,
              validatedSource,
              createdBy,
              now);
      EditionRepository.EditionRecord edition = editionRepository.findById(id).orElseThrow();
      changeRecorder.recordEdition(id);
      achievementService.evaluateAfterMutation();
      feedService.afterMutation();
      return editionSummaryMap(edition);
    } catch (DataIntegrityViolationException e) {
      if (EditionRepository.TYPE_STANDARD.equals(effectiveEditionType)) {
        // Race condition: another request inserted the flavour's Standard edition. Requery for
        // details; if none is active after all (e.g. FK violation), rethrow the original error.
        Optional<EditionRepository.EditionRecord> racedStandard =
            editionRepository.findActiveStandardByFlavour(flavourId);
        if (racedStandard.isPresent()) {
          throw standardExistsException(racedStandard.get().id());
        }
        // Not a duplicate after all (e.g. FK violation): rethrow the original error.
        throw e;
      }
      // Race condition: another request inserted the same normalized name. Requery for details.
      Optional<EditionRepository.EditionRecord> raced =
          editionRepository.findByFlavourAndNormalizedName(flavourId, normalizedName);
      if (raced.isPresent()) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("existingEditionId", raced.get().id());
        throw ApiException.withDetails(
            HttpStatus.CONFLICT,
            "DUPLICATE_EDITION",
            "Edition with this name already exists under this flavour",
            details);
      }
      // Not a duplicate after all (e.g. FK violation): rethrow the original error.
      throw e;
    }
  }

  /** Parses and validates the optional edition type: trimmed uppercase STANDARD or SPECIAL. */
  private static String parseEditionType(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String upper = raw.trim().toUpperCase(Locale.ROOT);
    if (!EditionRepository.TYPE_STANDARD.equals(upper)
        && !EditionRepository.TYPE_SPECIAL.equals(upper)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "editionType must be STANDARD or SPECIAL");
    }
    return upper;
  }

  /** 409 error for a second Standard edition under the same flavour (E11-S3). */
  private static ApiException standardExistsException(String existingEditionId) {
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("existingEditionId", existingEditionId);
    return ApiException.withDetails(
        HttpStatus.CONFLICT,
        "STANDARD_EDITION_EXISTS",
        "This flavour already has a Standard edition",
        details);
  }

  /**
   * Asserts that an edition can still receive a photo: the edition itself must exist and be neither
   * soft-deleted nor merged into another edition, and its flavour and brand ancestors must not be
   * soft-deleted (same rules as the direct photo upload). Throws 404 EDITION_NOT_FOUND otherwise.
   * Runs in the caller's transaction when one is active, so it closes the race between preparing an
   * offline photo upload and committing its row: a delete/merge that commits before this check
   * makes the mutation fail instead of attaching a photo to an invisible edition.
   */
  public void assertActiveEditionForPhoto(String editionId) {
    EditionRepository.EditionRecord edition =
        editionRepository
            .findById(editionId)
            .filter(e -> e.deletedAt() == null && e.mergedIntoId() == null)
            .orElseThrow(() -> notFoundEdition());

    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(edition.flavourId())
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(CatalogService::notFoundEdition);
    brandRepository
        .findById(flavour.brandId())
        .filter(b -> b.deletedAt() == null)
        .orElseThrow(CatalogService::notFoundEdition);
  }

  private static ApiException notFoundEdition() {
    return new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found");
  }

  /**
   * Returns the flavour when it exists, is not soft-deleted, and its brand exists and is not
   * soft-deleted; otherwise throws 404 {@code FLAVOUR_NOT_FOUND}.
   */
  private FlavourRepository.FlavourRecord requireActiveFlavour(String flavourId) {
    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(flavourId)
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found"));
    if (flavour.brandId() == null
        || brandRepository
            .findById(flavour.brandId())
            .filter(b -> b.deletedAt() == null)
            .isEmpty()) {
      throw new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found");
    }
    return flavour;
  }

  /**
   * Returns the canonical edition for the given edition id (a merged alias resolves to its
   * canonical edition) when the requested edition exists and is not soft-deleted, the canonical
   * edition exists and is not soft-deleted, and its flavour and brand are active; otherwise throws
   * 404 {@code EDITION_NOT_FOUND}.
   */
  private EditionRepository.EditionRecord requireActiveEdition(String editionId) {
    EditionRepository.EditionRecord target =
        editionRepository
            .findById(editionId)
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(CatalogService::notFoundEdition);
    return requireActiveCanonicalEdition(canonicalResolver.resolveCanonicalId(target.id()));
  }

  /**
   * Returns the edition when it exists, is not soft-deleted, and its flavour and brand exist and
   * are not soft-deleted; otherwise throws 404 {@code EDITION_NOT_FOUND}. The id is expected to
   * already be canonicalised by the caller.
   */
  private EditionRepository.EditionRecord requireActiveCanonicalEdition(String canonicalId) {
    EditionRepository.EditionRecord canonical =
        editionRepository
            .findById(canonicalId)
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(CatalogService::notFoundEdition);
    if (canonical.flavourId() == null) {
      throw notFoundEdition();
    }
    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(canonical.flavourId())
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(CatalogService::notFoundEdition);
    if (flavour.brandId() == null
        || brandRepository
            .findById(flavour.brandId())
            .filter(b -> b.deletedAt() == null)
            .isEmpty()) {
      throw notFoundEdition();
    }
    return canonical;
  }

  public Map<String, Object> getEdition(String id, String currentUserId) {
    EditionRepository.EditionRecord edition =
        editionRepository
            .findById(id)
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));

    // A merged edition resolves to its canonical cluster (E3-S3): the response describes the
    // canonical edition and the union of all finds in the cluster.
    String canonicalId = canonicalResolver.resolveCanonicalId(id);
    EditionRepository.EditionRecord canonical =
        editionRepository
            .findById(canonicalId)
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));
    List<String> clusterIds = canonicalResolver.clusterIds(canonicalId);

    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(canonical.flavourId())
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found"));

    BrandRepository.BrandRecord brand =
        brandRepository
            .findById(flavour.brandId())
            .filter(b -> b.deletedAt() == null)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "BRAND_NOT_FOUND", "Brand not found"));

    Map<String, Object> map = editionSummaryMap(canonical);
    map.put("flavourName", flavour.name());
    map.put("brandId", brand.id());
    map.put("brandName", brand.name());
    map.put("mergedIntoId", null);
    map.put("deletedAt", null);

    // Finds / discoverer / title photo (E1-S7), cluster-wide after merges (E3-S3).
    FindRepository.ClusterFindInfo info =
        findRepository.findClusterEditionInfo(clusterIds).orElse(null);
    String titlePhotoId = info != null ? info.titlePhotoId() : null;
    String discovererId = info != null ? info.discovererUserId() : null;
    String discovererName = info != null ? info.discovererName() : null;
    map.put("titlePhotoId", titlePhotoId);
    map.put("discovererId", discovererId);
    map.put("discovererName", discovererName);
    map.put(
        "discovererEffectiveFoundAt",
        info != null && info.discovererEffectiveFoundAt() != null
            ? Timestamps.format(info.discovererEffectiveFoundAt())
            : null);
    map.put("discovered", discovererId != null);

    List<FindRepository.OwnerRow> ownerRows =
        findRepository.findActiveOwnersForEditionIds(
            clusterIds, info != null ? info.discovererFindId() : null);
    map.put("ownerCount", ownerRows.size());
    map.put(
        "points",
        pointsService.editionPointsForActiveCluster(
            pointsService.activeMemberCount(),
            ownerRows.size(),
            info != null ? info.discovererFindId() : null,
            info != null ? info.discovererUserId() : null));

    List<Map<String, Object>> owners = new java.util.ArrayList<>();
    for (FindRepository.OwnerRow owner : ownerRows) {
      Map<String, Object> ownerMap = new LinkedHashMap<>();
      ownerMap.put("userId", owner.userId());
      ownerMap.put("displayName", owner.displayName());
      ownerMap.put("isDiscoverer", owner.isDiscoverer());
      owners.add(ownerMap);
    }
    // Order: discoverer first, then display_name COLLATE NOCASE, id.
    owners.sort((a, b) -> {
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

    List<FindRepository.PlaceRow> placeRows =
        findRepository.findPlacesByEditionIdsOrdered(clusterIds);
    List<Map<String, Object>> places = new java.util.ArrayList<>();
    for (FindRepository.PlaceRow row : placeRows) {
      Map<String, Object> place = new LinkedHashMap<>();
      place.put("userId", row.userId());
      place.put("displayName", row.displayName());
      place.put("placeText", row.placeText());
      place.put("placeCountry", row.placeCountry());
      place.put("foundAt", Timestamps.format(row.foundAt()));
      places.add(place);
    }
    map.put("places", places);

    // EANs attached to any edition in the cluster (E3-S3), as sorted code strings. Codes are
    // deduplicated: several editions of one cluster may carry rows with the same code, and each
    // code is reported exactly once.
    Set<String> eans = new java.util.TreeSet<>();
    for (EanRepository.EanRecord ean : eanRepository.findByEditionIds(clusterIds)) {
      eans.add(ean.code());
    }
    map.put("eans", eans);

    // Total photo count across the cluster (E3-S3).
    map.put("photoCount", findRepository.countPhotosForEditionIds(clusterIds));

    // Current user's find (myFind) or null.
    Map<String, Object> myFind = null;
    if (currentUserId != null) {
      List<FindRepository.FindRecord> myFinds =
          findRepository.findByEditionIdsAndUserOrdered(clusterIds, currentUserId);
      if (!myFinds.isEmpty()) {
        FindRepository.FindRecord f = myFinds.get(0);
        String discovererFindId = info != null ? info.discovererFindId() : null;
        boolean isDiscoverer = f.id().equals(discovererFindId);
        myFind = new LinkedHashMap<>();
        myFind.put("id", f.id());
        myFind.put("editionId", canonicalId);
        myFind.put("userId", f.userId());
        myFind.put("displayName", findRepository.findDisplayName(f.userId()));
        myFind.put("photoId", f.photoId());
        myFind.put(
            "clientFoundAt",
            f.clientFoundAt() != null ? Timestamps.format(f.clientFoundAt()) : null);
        myFind.put("effectiveFoundAt", Timestamps.format(f.effectiveFoundAt()));
        myFind.put("receivedAt", Timestamps.format(f.receivedAt()));
        myFind.put("placeText", f.placeText());
        myFind.put("placeCountry", f.placeCountry());
        myFind.put("discoveryBonus", f.discoveryBonus());
        myFind.put("isDiscoverer", isDiscoverer);
        myFind.put("createdAt", Timestamps.format(f.createdAt()));
      }
    }
    map.put("myFind", myFind);

    return map;
  }

  @Transactional
  public Map<String, Object> createEan(
      String code, String flavourId, String editionId, String source, String createdBy) {
    feedService.beforeMutation();
    String validatedCode = validateEanCode(code);
    String validatedSource = validateSource(source);

    // Validate target shape first: exactly one of flavourId or editionId must be present.
    boolean hasFlavour = flavourId != null && !flavourId.isBlank();
    boolean hasEdition = editionId != null && !editionId.isBlank();
    if (hasFlavour == hasEdition) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Exactly one of flavourId or editionId must be provided");
    }

    Instant now = clock.instant();

    // Validate that the target exists and is visible, including its brand/flavour ancestors. A
    // merged edition resolves to its canonical edition (E3-S3): the EAN row is attached to the
    // canonical edition id.
    if (hasFlavour) {
      requireActiveFlavour(flavourId);
    } else {
      editionId = requireActiveEdition(editionId).id();
    }

    // Idempotency (E11-S5): if this exact canonical target already exists for the code, keep the
    // original row untouched and report it as existing. Other targets on the same code are allowed
    // and do not block this insert.
    List<EanRepository.EanRecord> rows = eanRepository.findByCode(validatedCode);
    Optional<EanRepository.EanRecord> matching =
        findMatchingTarget(rows, hasFlavour, flavourId, editionId);
    if (matching.isPresent()) {
      achievementService.evaluateAfterMutation();
      feedService.afterMutation();
      return eanLookupMap(matching.get(), true);
    }

    try {
      eanRepository.insert(
          validatedCode,
          hasFlavour ? flavourId : null,
          hasEdition ? editionId : null,
          validatedSource,
          createdBy,
          now);
      changeRecorder.recordEan(validatedCode);
      if (hasEdition) {
        changeRecorder.recordEdition(editionId);
      }
      // Legacy top-level fields mirror the newly created target; targets lists all visible rows.
      EanRepository.EanRecord created =
          readBackCreatedRow(validatedCode, hasFlavour, flavourId, editionId);
      achievementService.evaluateAfterMutation();
      feedService.afterMutation();
      return eanLookupMap(created, false);
    } catch (DataIntegrityViolationException e) {
      // Race condition: another request inserted the same canonical target concurrently. Re-read
      // the rows; if the matching target now exists it is an idempotent no-op, otherwise rethrow.
      List<EanRepository.EanRecord> raced = eanRepository.findByCode(validatedCode);
      Optional<EanRepository.EanRecord> racedMatch =
          findMatchingTarget(raced, hasFlavour, flavourId, editionId);
      if (racedMatch.isPresent()) {
        achievementService.evaluateAfterMutation();
        feedService.afterMutation();
        return eanLookupMap(racedMatch.get(), true);
      }
      // Not a duplicate target after all (e.g. FK violation): rethrow the original error.
      throw e;
    }
  }

  /**
   * Reassigns every target row of one code to exactly one requested target (E11-S5). Any member may
   * call this. The code must already exist; all rows for the code are replaced by a single new row
   * for the requested target, so the code never has zero targets afterwards.
   */
  @Transactional
  public Map<String, Object> reassignEan(
      String code, String flavourId, String editionId, String source, String userId) {
    feedService.beforeMutation();
    String validatedCode = validateEanCode(code);
    String validatedSource = validateSource(source);

    // Validate target shape first: exactly one of flavourId or editionId must be present.
    boolean hasFlavour = flavourId != null && !flavourId.isBlank();
    boolean hasEdition = editionId != null && !editionId.isBlank();
    if (hasFlavour == hasEdition) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Exactly one of flavourId or editionId must be provided");
    }

    List<EanRepository.EanRecord> rows = eanRepository.findByCode(validatedCode);
    if (rows.isEmpty()) {
      throw new ApiException(HttpStatus.NOT_FOUND, "EAN_NOT_FOUND", "EAN not found");
    }

    // Validate that the requested target exists and is visible, including its brand/flavour
    // ancestors; canonicalise merged editions. This runs before any delete/insert, so an invalid
    // request leaves all rows for the code untouched.
    if (hasFlavour) {
      requireActiveFlavour(flavourId);
    } else {
      editionId = requireActiveEdition(editionId).id();
    }

    // No-op: the code already has exactly one row and it is the requested target.
    Optional<EanRepository.EanRecord> matching =
        findMatchingTarget(rows, hasFlavour, flavourId, editionId);
    if (matching.isPresent() && rows.size() == 1) {
      achievementService.evaluateAfterMutation();
      feedService.afterMutation();
      return eanLookupMap(matching.get(), true);
    }

    // Collect the distinct canonical edition ids affected by the rows being removed so their sync
    // deltas are recorded before they disappear.
    Set<String> oldEditionIds = new java.util.LinkedHashSet<>();
    for (EanRepository.EanRecord row : rows) {
      if (row.editionId() != null) {
        oldEditionIds.add(canonicalResolver.resolveCanonicalId(row.editionId()));
      }
    }

    eanRepository.deleteByCode(validatedCode);
    Instant now = clock.instant();
    eanRepository.insert(
        validatedCode,
        hasFlavour ? flavourId : null,
        hasEdition ? editionId : null,
        validatedSource,
        userId,
        now);

    changeRecorder.recordEan(validatedCode);
    for (String oldEditionId : oldEditionIds) {
      changeRecorder.recordEdition(oldEditionId);
    }
    // The new target edition may already be among the removed rows' editions; record it only once.
    if (hasEdition && !oldEditionIds.contains(editionId)) {
      changeRecorder.recordEdition(editionId);
    }

    EanRepository.EanRecord created =
        readBackCreatedRow(validatedCode, hasFlavour, flavourId, editionId);
    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    return eanLookupMap(created, false);
  }

  public Map<String, Object> lookupEan(String code) {
    String validatedCode = validateEanCode(code);
    List<EanRepository.EanRecord> visible = visibleTargetsForCode(validatedCode);
    if (visible.isEmpty()) {
      throw new ApiException(HttpStatus.NOT_FOUND, "EAN_NOT_FOUND", "EAN not found");
    }
    return eanLookupMap(visible.get(0), true);
  }

  /**
   * Visible, canonicalised and deduplicated target rows for one code, deterministically ordered:
   * created_at ASC, flavour targets before edition targets, then target id/code. Rows whose flavour
   * or canonical edition, or any brand/flavour ancestor, is missing or soft-deleted are filtered
   * out (E3-S5): deleted targets never leak to clients. Edition targets are canonicalised via
   * {@link CanonicalResolver}.
   */
  private List<EanRepository.EanRecord> visibleTargetsForCode(String code) {
    List<EanRepository.EanRecord> rows = eanRepository.findByCode(code);
    Map<String, EanRepository.EanRecord> byTarget = new LinkedHashMap<>();
    for (EanRepository.EanRecord row : rows) {
      EanRepository.EanRecord canonicalRow = canonicaliseRow(row);
      if (canonicalRow == null) {
        continue;
      }
      String targetKey = targetKey(canonicalRow);
      EanRepository.EanRecord existing = byTarget.get(targetKey);
      // Prefer the earliest createdAt deterministically for semantically equal targets.
      if (existing == null || canonicalRow.createdAt().isBefore(existing.createdAt())) {
        byTarget.put(targetKey, canonicalRow);
      }
    }
    List<EanRepository.EanRecord> result = new java.util.ArrayList<>(byTarget.values());
    result.sort(
        Comparator.comparing(EanRepository.EanRecord::createdAt)
            .thenComparing(row -> row.flavourId() != null ? 0 : 1)
            .thenComparing(CatalogService::targetSortKey));
    return result;
  }

  /**
   * Canonicalises one row: resolves a merged edition to its canonical id and returns the row with
   * that id, or {@code null} when the target or any of its brand/flavour ancestors is missing or
   * soft-deleted (never leaks deleted data).
   */
  private EanRepository.EanRecord canonicaliseRow(EanRepository.EanRecord row) {
    if (row.flavourId() != null) {
      try {
        requireActiveFlavour(row.flavourId());
      } catch (ApiException e) {
        return null;
      }
      return row;
    }
    if (row.editionId() == null) {
      return null;
    }
    try {
      EditionRepository.EditionRecord canonical =
          requireActiveCanonicalEdition(canonicalResolver.resolveCanonicalId(row.editionId()));
      return new EanRepository.EanRecord(
          row.code(),
          row.flavourId(),
          canonical.id(),
          row.source(),
          row.createdBy(),
          row.createdAt());
    } catch (ApiException e) {
      return null;
    }
  }

  /** Semantic identity of a target: the flavour id or the canonical edition id. */
  private static String targetKey(EanRepository.EanRecord row) {
    return row.flavourId() != null ? "F:" + row.flavourId() : "E:" + row.editionId();
  }

  /** Deterministic tie-breaker after createdAt and target kind: flavour id or edition id. */
  private static String targetSortKey(EanRepository.EanRecord row) {
    return row.flavourId() != null ? row.flavourId() : row.editionId();
  }

  /**
   * Finds the row among {@code rows} whose canonical target equals the requested target (same
   * flavour id, or same canonical edition id including alias matches).
   */
  private Optional<EanRepository.EanRecord> findMatchingTarget(
      List<EanRepository.EanRecord> rows, boolean hasFlavour, String flavourId, String editionId) {
    for (EanRepository.EanRecord row : rows) {
      EanRepository.EanRecord canonicalRow = canonicaliseRow(row);
      if (canonicalRow == null) {
        continue;
      }
      if (hasFlavour && flavourId.equals(canonicalRow.flavourId())) {
        return Optional.of(canonicalRow);
      }
      if (!hasFlavour && editionId.equals(canonicalRow.editionId())) {
        return Optional.of(canonicalRow);
      }
    }
    return Optional.empty();
  }

  /**
   * Reads back the row just inserted for the requested target (the only row matching it), so the
   * response mirrors the stored row including its real created_at.
   */
  private EanRepository.EanRecord readBackCreatedRow(
      String code, boolean hasFlavour, String flavourId, String editionId) {
    for (EanRepository.EanRecord row : eanRepository.findByCode(code)) {
      if (hasFlavour && flavourId.equals(row.flavourId())) {
        return row;
      }
      if (!hasFlavour && editionId.equals(row.editionId())) {
        return row;
      }
    }
    throw new IllegalStateException("EAN target row missing after insert");
  }

  private Map<String, Object> brandMap(BrandRepository.BrandRecord brand) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", brand.id());
    map.put("name", brand.name());
    map.put("normalizedName", brand.normalizedName());
    map.put("source", brand.source());
    map.put("createdBy", brand.createdBy());
    map.put("createdAt", Timestamps.format(brand.createdAt()));
    map.put("updatedAt", Timestamps.format(brand.updatedAt()));
    return map;
  }

  private Map<String, Object> flavourMap(FlavourRepository.FlavourRecord flavour) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", flavour.id());
    map.put("brandId", flavour.brandId());
    map.put("name", flavour.name());
    map.put("normalizedName", flavour.normalizedName());
    map.put("source", flavour.source());
    map.put("createdBy", flavour.createdBy());
    map.put("createdAt", Timestamps.format(flavour.createdAt()));
    map.put("updatedAt", Timestamps.format(flavour.updatedAt()));
    return map;
  }

  private Map<String, Object> editionSummaryMap(EditionRepository.EditionRecord edition) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", edition.id());
    map.put("flavourId", edition.flavourId());
    map.put("name", edition.name());
    map.put("normalizedName", edition.normalizedName());
    map.put("editionType", edition.editionType());
    map.put("source", edition.source());
    map.put("createdBy", edition.createdBy());
    map.put("createdAt", Timestamps.format(edition.createdAt()));
    map.put("updatedAt", Timestamps.format(edition.updatedAt()));
    return map;
  }

  private Map<String, Object> eanLookupMap(EanRepository.EanRecord ean, boolean existing) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("code", ean.code());
    // A merged edition resolves to its canonical edition (E3-S3).
    String resolvedEditionId =
        ean.editionId() != null ? canonicalResolver.resolveCanonicalId(ean.editionId()) : null;
    map.put("flavourId", ean.flavourId());
    map.put("editionId", resolvedEditionId);
    map.put("source", ean.source());
    map.put("createdBy", ean.createdBy());
    map.put("createdAt", Timestamps.format(ean.createdAt()));
    map.put("existing", existing);

    // Nested flavour summary if present.
    if (ean.flavourId() != null) {
      FlavourRepository.FlavourRecord flavour =
          flavourRepository.findById(ean.flavourId()).orElseThrow();
      BrandRepository.BrandRecord brand = brandRepository.findById(flavour.brandId()).orElseThrow();

      Map<String, Object> flavourSummary = new LinkedHashMap<>();
      flavourSummary.put("id", flavour.id());
      flavourSummary.put("brandId", brand.id());
      flavourSummary.put("brandName", brand.name());
      flavourSummary.put("name", flavour.name());
      flavourSummary.put("normalizedName", flavour.normalizedName());
      map.put("flavour", flavourSummary);
    } else {
      map.put("flavour", null);
    }

    // Nested edition summary if present.
    if (resolvedEditionId != null) {
      EditionRepository.EditionRecord edition =
          editionRepository.findById(resolvedEditionId).orElseThrow();
      FlavourRepository.FlavourRecord flavour =
          flavourRepository.findById(edition.flavourId()).orElseThrow();
      BrandRepository.BrandRecord brand = brandRepository.findById(flavour.brandId()).orElseThrow();

      Map<String, Object> editionSummary = new LinkedHashMap<>();
      editionSummary.put("id", edition.id());
      editionSummary.put("flavourId", flavour.id());
      editionSummary.put("brandId", brand.id());
      editionSummary.put("brandName", brand.name());
      editionSummary.put("flavourName", flavour.name());
      editionSummary.put("name", edition.name());
      editionSummary.put("normalizedName", edition.normalizedName());
      editionSummary.put("editionType", edition.editionType());
      map.put("edition", editionSummary);
    } else {
      map.put("edition", null);
    }

    // All visible canonicalised deduped targets for this code (E11-S5), in the same deterministic
    // order as lookupEan. The legacy top-level fields above mirror one target only.
    List<Map<String, Object>> targets = new java.util.ArrayList<>();
    for (EanRepository.EanRecord target : visibleTargetsForCode(ean.code())) {
      targets.add(eanTargetMap(target));
    }
    map.put("targets", targets);

    return map;
  }

  /** One entry of the {@code targets} array: same nested summary shapes as the legacy fields. */
  private Map<String, Object> eanTargetMap(EanRepository.EanRecord target) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("flavourId", target.flavourId());
    String resolvedEditionId =
        target.editionId() != null
            ? canonicalResolver.resolveCanonicalId(target.editionId())
            : null;
    map.put("editionId", resolvedEditionId);
    map.put("source", target.source());
    map.put("createdBy", target.createdBy());
    map.put("createdAt", Timestamps.format(target.createdAt()));

    if (target.flavourId() != null) {
      FlavourRepository.FlavourRecord flavour =
          flavourRepository.findById(target.flavourId()).orElseThrow();
      BrandRepository.BrandRecord brand = brandRepository.findById(flavour.brandId()).orElseThrow();

      Map<String, Object> flavourSummary = new LinkedHashMap<>();
      flavourSummary.put("id", flavour.id());
      flavourSummary.put("brandId", brand.id());
      flavourSummary.put("brandName", brand.name());
      flavourSummary.put("name", flavour.name());
      flavourSummary.put("normalizedName", flavour.normalizedName());
      map.put("flavour", flavourSummary);
    } else {
      map.put("flavour", null);
    }

    if (resolvedEditionId != null) {
      EditionRepository.EditionRecord edition =
          editionRepository.findById(resolvedEditionId).orElseThrow();
      FlavourRepository.FlavourRecord flavour =
          flavourRepository.findById(edition.flavourId()).orElseThrow();
      BrandRepository.BrandRecord brand = brandRepository.findById(flavour.brandId()).orElseThrow();

      Map<String, Object> editionSummary = new LinkedHashMap<>();
      editionSummary.put("id", edition.id());
      editionSummary.put("flavourId", flavour.id());
      editionSummary.put("brandId", brand.id());
      editionSummary.put("brandName", brand.name());
      editionSummary.put("flavourName", flavour.name());
      editionSummary.put("name", edition.name());
      editionSummary.put("normalizedName", edition.normalizedName());
      editionSummary.put("editionType", edition.editionType());
      map.put("edition", editionSummary);
    } else {
      map.put("edition", null);
    }

    return map;
  }
}
