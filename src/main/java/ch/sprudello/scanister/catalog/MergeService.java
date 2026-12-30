package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.collection.FindRepository;
import ch.sprudello.scanister.sync.SyncChangeRecorder;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Reversible edition merges (E3-S3): a merged edition keeps its row and all finds, but resolves to
 * the canonical edition cluster. Every member may merge; merges are recorded in {@code
 * edition_merges} for audit and future undo.
 */
@Service
public class MergeService {

  private final EditionRepository editionRepository;
  private final EditionMergeRepository mergeRepository;
  private final FindRepository findRepository;
  private final CanonicalResolver canonicalResolver;
  private final SyncChangeRecorder changeRecorder;
  private final Clock clock;

  public MergeService(
      EditionRepository editionRepository,
      EditionMergeRepository mergeRepository,
      FindRepository findRepository,
      CanonicalResolver canonicalResolver,
      SyncChangeRecorder changeRecorder,
      Clock clock) {
    this.editionRepository = editionRepository;
    this.mergeRepository = mergeRepository;
    this.findRepository = findRepository;
    this.canonicalResolver = canonicalResolver;
    this.changeRecorder = changeRecorder;
    this.clock = clock;
  }

  /**
   * Merges the source edition into the target edition. All finds of both editions stay in place;
   * the cluster's discoverer, title photo and discovery bonuses are recomputed afterwards.
   */
  @Transactional
  public Map<String, Object> merge(String sourceId, String rawTargetId, String mergedBy) {
    if (rawTargetId == null || rawTargetId.isBlank()) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "targetEditionId must not be empty");
    }
    String targetId = rawTargetId.strip();

    EditionRepository.EditionRecord source = requireActiveEdition(sourceId);
    EditionRepository.EditionRecord target = requireActiveEdition(targetId);

    if (source.id().equals(target.id())) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Cannot merge an edition into itself");
    }

    // Only editions of the same flavour can be merged. Checked before already-merged conflicts so
    // validation order matches docs: blank/missing target -> source/target missing/deleted -> self
    // -> cross-flavour 400 -> already-merged conflicts.
    if (!source.flavourId().equals(target.flavourId())) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Cannot merge editions of different flavours");
    }

    // No-op: the source is already merged into this exact target. A source whose chain resolves to
    // the given target is also a no-op; otherwise report the final canonical edition (409).
    Optional<EditionMergeRepository.MergeRecord> existing =
        mergeRepository.findActiveBySource(source.id());
    if (existing.isPresent()) {
      String canonicalSource = canonicalResolver.resolveCanonicalId(source.id());
      if (targetId.equals(existing.get().targetEditionId()) || targetId.equals(canonicalSource)) {
        return mergeMap(existing.get());
      }
      throw mergedEditionException(canonicalSource);
    }

    // The target must not itself be merged away: merges always point at a canonical edition.
    if (target.mergedIntoId() != null) {
      throw mergedEditionException(canonicalResolver.resolveCanonicalId(target.id()));
    }

    Instant now = clock.instant();
    editionRepository.markMerged(source.id(), target.id(), now);
    String recordId = mergeRepository.insert(source.id(), target.id(), mergedBy, now);

    recomputeCluster(target.id());

    return mergeMap(mergeRepository.findById(recordId).orElseThrow());
  }

  /** Full merge history (active and undone), newest first. */
  public List<Map<String, Object>> history() {
    return mergeRepository.findAllHistory().stream().map(this::mergeMap).toList();
  }

  // --- Helpers ---

  private EditionRepository.EditionRecord requireActiveEdition(String id) {
    return editionRepository
        .findById(id)
        .filter(e -> e.deletedAt() == null)
        .orElseThrow(
            () -> new ApiException(HttpStatus.NOT_FOUND, "EDITION_NOT_FOUND", "Edition not found"));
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

  /**
   * Recomputes the cluster state after a merge: discoverer is the earliest find with a photo across
   * the cluster, its photo becomes the title photo, and discovery bonuses are reset (earliest find
   * with photo keeps 10, all others 0). Sync changes are recorded for every affected edition and
   * find.
   */
  private void recomputeCluster(String canonicalId) {
    List<String> clusterIds = canonicalResolver.clusterIds(canonicalId);

    List<FindRepository.FindRecord> finds = findRepository.findByEditionIdsOrdered(clusterIds);
    FindRepository.FindRecord discoverer =
        finds.stream().filter(f -> f.photoId() != null).findFirst().orElse(null);

    // Title photo: the discoverer's photo, else none.
    findRepository.clearTitlePhotosForEditionIds(clusterIds);
    if (discoverer != null) {
      findRepository.setTitlePhoto(discoverer.photoId());
    }

    // Bonuses: earliest find with photo keeps 10, all others 0.
    for (FindRepository.FindRecord find : finds) {
      int bonus = discoverer != null && find.id().equals(discoverer.id()) ? 10 : 0;
      findRepository.updateDiscoveryBonus(find.id(), bonus);
      changeRecorder.recordFind(find.id());
    }

    // Every edition in the cluster changed (owner counts, title photo, bonuses).
    for (String editionId : clusterIds) {
      changeRecorder.recordEdition(editionId);
    }
  }

  private Map<String, Object> mergeMap(EditionMergeRepository.MergeRecord record) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", record.id());
    map.put("sourceEditionId", record.sourceEditionId());
    map.put("sourceEditionName", record.sourceEditionName());
    map.put("targetEditionId", record.targetEditionId());
    map.put("targetEditionName", record.targetEditionName());
    // The target may itself have been merged away since: report the final canonical edition.
    map.put("canonicalEditionId", canonicalResolver.resolveCanonicalId(record.targetEditionId()));
    map.put("mergedBy", record.mergedBy());
    map.put("mergedByName", record.mergedByName());
    map.put("mergedAt", Timestamps.format(record.mergedAt()));
    map.put("undoneAt", record.undoneAt() != null ? Timestamps.format(record.undoneAt()) : null);
    return map;
  }
}
