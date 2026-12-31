package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.feed.FeedService;
import ch.sprudello.scanister.sync.SyncChangeRecorder;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Admin-only catalogue operations (E3-S5): soft delete and restore of editions plus the deleted
 * editions list. Deletion is blocked for merged editions and editions with active merged children;
 * restore can conflict with a concurrently recreated edition under the same flavour. Every delete
 * and restore writes an audit row to {@link CatalogAuditRepository}.
 */
@Service
public class AdminCatalogService {

  private final EditionRepository editionRepository;
  private final CanonicalResolver canonicalResolver;
  private final SyncChangeRecorder changeRecorder;
  private final CatalogAuditRepository auditRepository;
  private final Clock clock;
  private final AchievementService achievementService;
  private final FeedService feedService;

  public AdminCatalogService(
      EditionRepository editionRepository,
      CanonicalResolver canonicalResolver,
      SyncChangeRecorder changeRecorder,
      CatalogAuditRepository auditRepository,
      Clock clock,
      AchievementService achievementService,
      FeedService feedService) {
    this.editionRepository = editionRepository;
    this.canonicalResolver = canonicalResolver;
    this.changeRecorder = changeRecorder;
    this.auditRepository = auditRepository;
    this.clock = clock;
    this.achievementService = achievementService;
    this.feedService = feedService;
  }

  /** Soft-deletes an edition (E3-S5). */
  @Transactional
  public Map<String, Object> deleteEdition(String id, String adminId) {
    feedService.beforeMutation();
    EditionRepository.EditionRecord edition =
        editionRepository
            .findById(id)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));

    if (edition.deletedAt() != null) {
      throw new ApiException(
          HttpStatus.CONFLICT, "EDITION_ALREADY_DELETED", "Edition is already deleted");
    }
    if (edition.mergedIntoId() != null) {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("canonicalEditionId", canonicalResolver.resolveCanonicalId(id));
      throw ApiException.withDetails(
          HttpStatus.CONFLICT, "EDITION_MERGED", "Cannot delete a merged edition", details);
    }
    if (editionRepository.countActiveMergedChildren(id) > 0) {
      throw new ApiException(
          HttpStatus.CONFLICT,
          "EDITION_HAS_MERGES",
          "Cannot delete an edition with active merged editions; undo merges first");
    }

    Instant now = clock.instant();
    int affected = editionRepository.markDeleted(id, adminId, now);
    if (affected == 0) {
      // Lost a race: re-read the row and map the current state to a precise error.
      EditionRepository.EditionRecord raced =
          editionRepository
              .findById(id)
              .orElseThrow(() ->
                  new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));
      if (raced.deletedAt() != null) {
        throw new ApiException(
            HttpStatus.CONFLICT, "EDITION_ALREADY_DELETED", "Edition is already deleted");
      }
      if (raced.mergedIntoId() != null) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("canonicalEditionId", canonicalResolver.resolveCanonicalId(id));
        throw ApiException.withDetails(
            HttpStatus.CONFLICT, "EDITION_MERGED", "Cannot delete a merged edition", details);
      }
      if (editionRepository.countActiveMergedChildren(id) > 0) {
        throw new ApiException(
            HttpStatus.CONFLICT,
            "EDITION_HAS_MERGES",
            "Cannot delete an edition with active merged editions; undo merges first");
      }
      throw new ApiException(
          HttpStatus.CONFLICT, "EDITION_ALREADY_DELETED", "Edition is already deleted");
    }
    changeRecorder.recordEdition(id);
    auditRepository.insert("EDITION_DELETE", id, adminId, now);

    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", edition.id());
    map.put("name", edition.name());
    map.put("flavourId", edition.flavourId());
    map.put("editionType", edition.editionType());
    map.put("deleted", true);
    map.put("deletedAt", Timestamps.format(now));
    map.put("deletedBy", adminId);
    return map;
  }

  /** Restores a soft-deleted edition (E3-S5). */
  @Transactional
  public Map<String, Object> restoreEdition(String id, String adminId) {
    feedService.beforeMutation();
    EditionRepository.EditionRecord edition =
        editionRepository
            .findById(id)
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));

    if (edition.deletedAt() == null) {
      throw new ApiException(HttpStatus.CONFLICT, "EDITION_NOT_DELETED", "Edition is not deleted");
    }
    if (edition.mergedIntoId() != null) {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("canonicalEditionId", canonicalResolver.resolveCanonicalId(id));
      throw ApiException.withDetails(
          HttpStatus.CONFLICT, "EDITION_MERGED", "Cannot restore a merged edition", details);
    }

    // A Standard edition cannot be restored while the flavour already has an active Standard
    // (E11-S3): at most one active Standard per flavour.
    boolean isStandard = EditionRepository.TYPE_STANDARD.equals(edition.editionType());
    if (isStandard) {
      Optional<EditionRepository.EditionRecord> existingStandard =
          editionRepository.findActiveStandardByFlavour(edition.flavourId());
      if (existingStandard.isPresent()) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("existingEditionId", existingStandard.get().id());
        throw ApiException.withDetails(
            HttpStatus.CONFLICT,
            "STANDARD_EDITION_EXISTS",
            "This flavour already has a Standard edition",
            details);
      }
    }

    Instant now = clock.instant();
    int affected;
    try {
      affected = editionRepository.restore(id, now);
    } catch (DataAccessException e) {
      if (isStandard) {
        // Race condition: another request restored or created the flavour's Standard edition.
        Optional<EditionRepository.EditionRecord> racedStandard =
            editionRepository.findActiveStandardByFlavour(edition.flavourId());
        if (racedStandard.isPresent() && !racedStandard.get().id().equals(id)) {
          Map<String, Object> details = new LinkedHashMap<>();
          details.put("existingEditionId", racedStandard.get().id());
          throw ApiException.withDetails(
              HttpStatus.CONFLICT,
              "STANDARD_EDITION_EXISTS",
              "This flavour already has a Standard edition",
              details);
        }
      } else {
        // Race condition: another request recreated the same normalized name under this flavour.
        Optional<EditionRepository.EditionRecord> raced =
            editionRepository.findByFlavourAndNormalizedName(
                edition.flavourId(), edition.normalizedName());
        if (raced.isPresent() && !raced.get().id().equals(id)) {
          Map<String, Object> details = new LinkedHashMap<>();
          details.put("existingEditionId", raced.get().id());
          throw ApiException.withDetails(
              HttpStatus.CONFLICT,
              "DUPLICATE_EDITION",
              "Edition with this name already exists under this flavour",
              details);
        }
      }
      // Not a duplicate after all (e.g. FK violation): rethrow the original error.
      throw e;
    }
    if (affected == 0) {
      // Lost a race: re-read the row and map the current state to a precise error.
      EditionRepository.EditionRecord raced =
          editionRepository
              .findById(id)
              .orElseThrow(() ->
                  new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));
      if (raced.mergedIntoId() != null) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("canonicalEditionId", canonicalResolver.resolveCanonicalId(id));
        throw ApiException.withDetails(
            HttpStatus.CONFLICT, "EDITION_MERGED", "Cannot restore a merged edition", details);
      }
      if (raced.deletedAt() == null) {
        throw new ApiException(
            HttpStatus.CONFLICT, "EDITION_NOT_DELETED", "Edition is not deleted");
      }
      throw new ApiException(HttpStatus.CONFLICT, "EDITION_NOT_DELETED", "Edition is not deleted");
    }
    changeRecorder.recordEdition(id);
    auditRepository.insert("EDITION_RESTORE", id, adminId, now);

    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", edition.id());
    map.put("name", edition.name());
    map.put("flavourId", edition.flavourId());
    map.put("editionType", edition.editionType());
    map.put("deleted", false);
    map.put("deletedAt", null);
    map.put("deletedBy", null);
    return map;
  }

  /** Soft-deleted editions with flavour/brand names, newest deletion first (E3-S5). */
  public List<Map<String, Object>> listDeleted() {
    return editionRepository.findDeletedWithNames().stream()
        .map(row -> {
          Map<String, Object> map = new LinkedHashMap<>();
          map.put("id", row.id());
          map.put("name", row.name());
          map.put("flavourId", row.flavourId());
          map.put("editionType", row.editionType());
          map.put("flavourName", row.flavourName());
          map.put("brandId", row.brandId());
          map.put("brandName", row.brandName());
          map.put("deleted", true);
          map.put("deletedAt", Timestamps.format(row.deletedAt()));
          map.put("deletedBy", row.deletedBy());
          map.put("deletedByName", row.deletedByName());
          return map;
        })
        .toList();
  }
}
