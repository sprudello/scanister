package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.sync.SyncChangeRecorder;
import java.time.Clock;
import java.time.Instant;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Typo corrections for catalogue names with revision history (E3-S2). */
@Service
public class CorrectionService {

  private final BrandRepository brandRepository;
  private final FlavourRepository flavourRepository;
  private final EditionRepository editionRepository;
  private final ContentRevisionRepository revisionRepository;
  private final CanonicalResolver canonicalResolver;
  private final Clock clock;
  private final SyncChangeRecorder changeRecorder;
  private final AchievementService achievementService;

  public CorrectionService(
      BrandRepository brandRepository,
      FlavourRepository flavourRepository,
      EditionRepository editionRepository,
      ContentRevisionRepository revisionRepository,
      CanonicalResolver canonicalResolver,
      Clock clock,
      SyncChangeRecorder changeRecorder,
      AchievementService achievementService) {
    this.brandRepository = brandRepository;
    this.flavourRepository = flavourRepository;
    this.editionRepository = editionRepository;
    this.revisionRepository = revisionRepository;
    this.canonicalResolver = canonicalResolver;
    this.clock = clock;
    this.changeRecorder = changeRecorder;
    this.achievementService = achievementService;
  }

  @Transactional
  public Map<String, Object> correctBrand(String id, String rawName, String editorId) {
    String trimmedName = CatalogService.validateName(rawName);
    String normalizedName = NameNormalizer.normalize(trimmedName);

    BrandRepository.BrandRecord brand = requireActiveBrand(id);

    // No-op: same trimmed name; nothing is updated, recorded or synced.
    if (trimmedName.equals(brand.name())) {
      achievementService.evaluateAfterMutation();
      return brandMap(brand);
    }

    Optional<BrandRepository.BrandRecord> existing =
        brandRepository.findByNormalizedName(normalizedName);
    if (existing.isPresent() && !existing.get().id().equals(id)) {
      throw new ApiException(
          HttpStatus.CONFLICT, "DUPLICATE_BRAND", "Brand with this name already exists");
    }

    Instant now = clock.instant();
    try {
      brandRepository.updateName(id, trimmedName, normalizedName, now);
    } catch (DataIntegrityViolationException e) {
      // Race condition: another request renamed a brand to the same normalized name. Requery for
      // details; if it is not a duplicate after all (e.g. FK violation), rethrow the original.
      Optional<BrandRepository.BrandRecord> raced =
          brandRepository.findByNormalizedName(normalizedName);
      if (raced.isPresent() && !raced.get().id().equals(id)) {
        throw new ApiException(
            HttpStatus.CONFLICT, "DUPLICATE_BRAND", "Brand with this name already exists");
      }
      throw e;
    }

    revisionRepository.insert(
        SyncChangeRecorder.BRAND, id, "name", brand.name(), trimmedName, editorId, now);

    changeRecorder.recordBrand(id);
    for (String editionId : editionRepository.findIdsByBrandId(id)) {
      changeRecorder.recordEdition(editionId);
    }

    achievementService.evaluateAfterMutation();
    return brandMap(brandRepository.findById(id).orElseThrow());
  }

  @Transactional
  public Map<String, Object> correctFlavour(String id, String rawName, String editorId) {
    String trimmedName = CatalogService.validateName(rawName);
    String normalizedName = NameNormalizer.normalize(trimmedName);

    FlavourRepository.FlavourRecord flavour = requireActiveFlavour(id);

    // No-op: same trimmed name; nothing is updated, recorded or synced.
    if (trimmedName.equals(flavour.name())) {
      achievementService.evaluateAfterMutation();
      return flavourMap(flavour);
    }

    Optional<FlavourRepository.FlavourRecord> existing =
        flavourRepository.findByBrandAndNormalizedName(flavour.brandId(), normalizedName);
    if (existing.isPresent() && !existing.get().id().equals(id)) {
      throw new ApiException(
          HttpStatus.CONFLICT,
          "DUPLICATE_FLAVOUR",
          "Flavour with this name already exists under this brand");
    }

    Instant now = clock.instant();
    try {
      flavourRepository.updateName(id, trimmedName, normalizedName, now);
    } catch (DataIntegrityViolationException e) {
      // Race condition: another request renamed a flavour to the same normalized name. Requery
      // for details; if it is not a duplicate after all (e.g. FK violation), rethrow the original.
      Optional<FlavourRepository.FlavourRecord> raced =
          flavourRepository.findByBrandAndNormalizedName(flavour.brandId(), normalizedName);
      if (raced.isPresent() && !raced.get().id().equals(id)) {
        throw new ApiException(
            HttpStatus.CONFLICT,
            "DUPLICATE_FLAVOUR",
            "Flavour with this name already exists under this brand");
      }
      throw e;
    }

    revisionRepository.insert(
        SyncChangeRecorder.FLAVOUR, id, "name", flavour.name(), trimmedName, editorId, now);

    changeRecorder.recordFlavour(id);
    for (String editionId : editionRepository.findIdsByFlavourId(id)) {
      changeRecorder.recordEdition(editionId);
    }

    achievementService.evaluateAfterMutation();
    return flavourMap(flavourRepository.findById(id).orElseThrow());
  }

  @Transactional
  public Map<String, Object> correctEdition(String id, String rawName, String editorId) {
    String trimmedName = CatalogService.validateName(rawName);
    String normalizedName = NameNormalizer.normalize(trimmedName);

    EditionRepository.EditionRecord edition = requireActiveEdition(id);

    // Merged alias: edits must target the canonical edition.
    if (edition.mergedIntoId() != null) {
      throw mergedEditionException(resolveCanonicalEditionId(edition));
    }

    // The built-in Standard edition cannot be renamed (E11-S3): rejected before the no-op and
    // duplicate checks so even a same-name request is refused.
    if (EditionRepository.TYPE_STANDARD.equals(edition.editionType())) {
      throw new ApiException(
          HttpStatus.CONFLICT,
          "STANDARD_EDITION_NOT_RENAMEABLE",
          "The Standard edition cannot be renamed");
    }

    // A Special edition must not take the reserved built-in name "standard" (E11-S3).
    if ("standard".equals(normalizedName)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Standard is a built-in edition type; choose Standard instead of entering it as a name");
    }

    // No-op: same trimmed name; nothing is updated, recorded or synced.
    if (trimmedName.equals(edition.name())) {
      achievementService.evaluateAfterMutation();
      return editionMap(edition);
    }

    Optional<EditionRepository.EditionRecord> existing =
        editionRepository.findByFlavourAndNormalizedName(edition.flavourId(), normalizedName);
    if (existing.isPresent() && !existing.get().id().equals(id)) {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("existingEditionId", existing.get().id());
      throw ApiException.withDetails(
          HttpStatus.CONFLICT,
          "DUPLICATE_EDITION",
          "Edition with this name already exists under this flavour",
          details);
    }

    Instant now = clock.instant();
    try {
      editionRepository.updateName(id, trimmedName, normalizedName, now);
    } catch (DataIntegrityViolationException e) {
      // Race condition: another request renamed an edition to the same normalized name. Requery
      // for details; if it is not a duplicate after all (e.g. FK violation), rethrow the original.
      Optional<EditionRepository.EditionRecord> raced =
          editionRepository.findByFlavourAndNormalizedName(edition.flavourId(), normalizedName);
      if (raced.isPresent() && !raced.get().id().equals(id)) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("existingEditionId", raced.get().id());
        throw ApiException.withDetails(
            HttpStatus.CONFLICT,
            "DUPLICATE_EDITION",
            "Edition with this name already exists under this flavour",
            details);
      }
      throw e;
    }

    revisionRepository.insert(
        SyncChangeRecorder.EDITION, id, "name", edition.name(), trimmedName, editorId, now);

    changeRecorder.recordEdition(id);

    achievementService.evaluateAfterMutation();
    return editionMap(editionRepository.findById(id).orElseThrow());
  }

  public List<Map<String, Object>> brandRevisions(String id) {
    requireActiveBrand(id);
    return revisionMaps(revisionRepository.findByEntity(SyncChangeRecorder.BRAND, id));
  }

  public List<Map<String, Object>> flavourRevisions(String id) {
    requireActiveFlavour(id);
    return revisionMaps(revisionRepository.findByEntity(SyncChangeRecorder.FLAVOUR, id));
  }

  /**
   * Revision history of one edition. A merged alias resolves to its canonical edition and returns
   * the aggregated revision history of the whole merge cluster (canonical plus every non-deleted
   * alias), newest first; each revision keeps its own {@code entityId} (E3-S3).
   */
  public List<Map<String, Object>> editionRevisions(String id) {
    // Own deleted check first: a deleted edition is 404 even if it is also merged.
    EditionRepository.EditionRecord edition = requireActiveEdition(id);

    // Merged alias: resolve the canonical edition and serve the cluster history instead of 409.
    String canonicalId = canonicalResolver.resolveCanonicalId(edition.id());
    EditionRepository.EditionRecord canonical = requireActiveEdition(canonicalId);

    return revisionMaps(
        revisionRepository.findEditionClusterRevisions(
            canonicalResolver.clusterIds(canonical.id())));
  }

  // --- Helpers ---

  private BrandRepository.BrandRecord requireActiveBrand(String id) {
    return brandRepository
        .findById(id)
        .filter(b -> b.deletedAt() == null)
        .orElseThrow(
            () -> new ApiException(HttpStatus.NOT_FOUND, "BRAND_NOT_FOUND", "Brand not found"));
  }

  private FlavourRepository.FlavourRecord requireActiveFlavour(String id) {
    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(id)
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found"));
    // Parent brand must be active: corrections under a deleted brand are not allowed.
    requireActiveBrand(flavour.brandId());
    return flavour;
  }

  private EditionRepository.EditionRecord requireActiveEdition(String id) {
    EditionRepository.EditionRecord edition =
        editionRepository
            .findById(id)
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));
    // Parents must be active: corrections under a deleted flavour or brand are not allowed.
    FlavourRepository.FlavourRecord flavour =
        flavourRepository
            .findById(edition.flavourId())
            .filter(f -> f.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "FLAVOUR_NOT_FOUND", "Flavour not found"));
    requireActiveBrand(flavour.brandId());
    return edition;
  }

  /**
   * Follows the {@code merged_into_id} chain to the final non-merged edition (max 50 hops). A
   * missing target returns the last existing edition in the chain; a cycle or an exhausted hop
   * limit returns the original edition id deterministically.
   */
  private String resolveCanonicalEditionId(EditionRepository.EditionRecord edition) {
    Set<String> seen = new HashSet<>();
    seen.add(edition.id());
    String lastExisting = edition.id();
    String currentId = edition.id();
    for (int hop = 0; hop <= 50; hop++) {
      Optional<EditionRepository.EditionRecord> current = editionRepository.findById(currentId);
      if (current.isEmpty()) {
        // Target missing: report the last existing edition in the chain.
        return lastExisting;
      }
      lastExisting = currentId;
      String nextId = current.get().mergedIntoId();
      if (nextId == null) {
        return currentId;
      }
      if (!seen.add(nextId)) {
        // Cycle: fall back to the original edition id deterministically.
        return edition.id();
      }
      if (hop == 50) {
        break;
      }
      currentId = nextId;
    }
    return edition.id();
  }

  private ApiException mergedEditionException(String canonicalEditionId) {
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("canonicalEditionId", canonicalEditionId);
    return ApiException.withDetails(
        HttpStatus.CONFLICT,
        "EDITION_MERGED",
        "Edition has been merged into another edition",
        details);
  }

  private List<Map<String, Object>> revisionMaps(
      List<ContentRevisionRepository.RevisionRecord> revisions) {
    return revisions.stream().map(this::revisionMap).toList();
  }

  private Map<String, Object> revisionMap(ContentRevisionRepository.RevisionRecord revision) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", revision.id());
    map.put("entityType", revision.entityType());
    map.put("entityId", revision.entityId());
    map.put("fieldName", revision.fieldName());
    map.put("oldValue", revision.oldValue());
    map.put("newValue", revision.newValue());
    map.put("changedBy", revision.changedBy());
    map.put("changedByName", revision.changedByName());
    map.put("changedAt", Timestamps.format(revision.changedAt()));
    return map;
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

  private Map<String, Object> editionMap(EditionRepository.EditionRecord edition) {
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
}
