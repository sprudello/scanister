package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.collection.FindRepository;
import ch.sprudello.scanister.feed.FeedService;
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
 * edition_merges} for audit and can be undone again (E3-S4), with the full history exposed via
 * {@link #history()}.
 */
@Service
public class MergeService {

  private final EditionRepository editionRepository;
  private final EditionMergeRepository mergeRepository;
  private final FindRepository findRepository;
  private final CanonicalResolver canonicalResolver;
  private final SyncChangeRecorder changeRecorder;
  private final Clock clock;
  private final AchievementService achievementService;
  private final FeedService feedService;

  public MergeService(
      EditionRepository editionRepository,
      EditionMergeRepository mergeRepository,
      FindRepository findRepository,
      CanonicalResolver canonicalResolver,
      SyncChangeRecorder changeRecorder,
      Clock clock,
      AchievementService achievementService,
      FeedService feedService) {
    this.editionRepository = editionRepository;
    this.mergeRepository = mergeRepository;
    this.findRepository = findRepository;
    this.canonicalResolver = canonicalResolver;
    this.changeRecorder = changeRecorder;
    this.clock = clock;
    this.achievementService = achievementService;
    this.feedService = feedService;
  }

  /**
   * Merges the source edition into the target edition. All finds of both editions stay in place;
   * the cluster's discoverer, title photo and discovery bonuses are recomputed afterwards. A
   * Standard source may only be merged into a Standard target (legacy duplicate cleanup); merging
   * it into a Special edition is rejected with 400 VALIDATION_ERROR to keep every flavour's usable
   * Standard edition intact.
   */
  @Transactional
  public Map<String, Object> merge(String sourceId, String rawTargetId, String mergedBy) {
    feedService.beforeMutation();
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
    // -> cross-flavour 400 -> standard-into-special 400 -> already-merged conflicts.
    if (!source.flavourId().equals(target.flavourId())) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Cannot merge editions of different flavours");
    }

    // Data integrity (E11-S3): merging a Standard source into a non-Standard target would leave
    // the flavour without a usable Standard edition while the merged Standard alias still blocks
    // creating or restoring one. Standard -> Standard (legacy duplicate cleanup), Special ->
    // Standard and Special -> Special remain allowed; a missing/null type is treated as SPECIAL.
    String sourceType =
        source.editionType() != null ? source.editionType() : EditionRepository.TYPE_SPECIAL;
    String targetType =
        target.editionType() != null ? target.editionType() : EditionRepository.TYPE_SPECIAL;
    if (EditionRepository.TYPE_STANDARD.equals(sourceType)
        && !EditionRepository.TYPE_STANDARD.equals(targetType)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Cannot merge a standard edition into a special edition");
    }

    // No-op: the source is already merged into this exact target. A source whose chain resolves to
    // the given target is also a no-op; otherwise report the final canonical edition (409).
    Optional<EditionMergeRepository.MergeRecord> existing =
        mergeRepository.findActiveBySource(source.id());
    if (existing.isPresent()) {
      String canonicalSource = canonicalResolver.resolveCanonicalId(source.id());
      if (targetId.equals(existing.get().targetEditionId()) || targetId.equals(canonicalSource)) {
        achievementService.evaluateAfterMutation();
        feedService.afterMutation();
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

    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    return mergeMap(mergeRepository.findById(recordId).orElseThrow());
  }

  /** Full merge history (active and undone), newest first. */
  public List<Map<String, Object>> history() {
    return mergeRepository.findAllHistory().stream().map(this::mergeMap).toList();
  }

  /**
   * Undoes a merge (E3-S4): clears the source's alias so both clusters become canonical again and
   * recomputes discoverer, title photo and bonuses for each resulting cluster. The undo is only
   * allowed when the merge is still the latest active link in its chain: the record is not undone
   * yet, both editions exist and are not deleted, the source still points at this target and the
   * target is still canonical. Side merges into the same target do not block an undo; earlier
   * merges that point at the source stay active.
   */
  @Transactional
  public Map<String, Object> undo(String mergeId, String undoneBy) {
    feedService.beforeMutation();
    EditionMergeRepository.MergeRecord record =
        mergeRepository
            .findById(mergeId)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "MERGE_NOT_FOUND", "Merge not found"));

    if (record.undoneAt() != null) {
      throw new ApiException(
          HttpStatus.CONFLICT, "MERGE_ALREADY_UNDONE", "Merge has already been undone");
    }

    EditionRepository.EditionRecord source =
        editionRepository
            .findById(record.sourceEditionId())
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(() ->
                notLatestException(canonicalResolver.resolveCanonicalId(record.targetEditionId())));
    EditionRepository.EditionRecord target =
        editionRepository
            .findById(record.targetEditionId())
            .filter(e -> e.deletedAt() == null)
            .orElseThrow(() ->
                notLatestException(canonicalResolver.resolveCanonicalId(record.targetEditionId())));

    // Undoable only while this merge is the latest active link of its chain: the source's alias
    // still points at this exact target and the target is still canonical.
    if (!record.targetEditionId().equals(source.mergedIntoId()) || target.mergedIntoId() != null) {
      throw notLatestException(canonicalResolver.resolveCanonicalId(target.id()));
    }

    Instant now = clock.instant();
    int marked = mergeRepository.markUndone(mergeId, undoneBy, now);
    if (marked == 0) {
      // Race: another request undid this merge between the check and the update.
      throw new ApiException(
          HttpStatus.CONFLICT, "MERGE_ALREADY_UNDONE", "Merge has already been undone");
    }

    int cleared = editionRepository.clearMerged(source.id(), target.id(), now);
    if (cleared == 0) {
      // Race: the source's alias changed between the check and the update. The transaction rolls
      // back, so markUndone above is reverted too.
      throw notLatestException(canonicalResolver.resolveCanonicalId(target.id()));
    }

    // Both clusters are disjoint after the split: recompute each from stored effective times.
    recomputeCluster(source.id());
    recomputeCluster(target.id());

    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    return mergeMap(mergeRepository.findById(mergeId).orElseThrow());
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

  private ApiException notLatestException(String canonicalEditionId) {
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("canonicalEditionId", canonicalEditionId);
    return ApiException.withDetails(
        HttpStatus.CONFLICT,
        "MERGE_NOT_LATEST",
        "Only the latest active merge in the chain can be undone",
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
    // Edition types (E11-S3): look up the current type from the editions table. Fall back to
    // SPECIAL
    // if the row is missing (should not happen in normal operation, but defensive).
    String sourceType =
        editionRepository
            .findById(record.sourceEditionId())
            .map(e -> e.editionType() != null ? e.editionType() : EditionRepository.TYPE_SPECIAL)
            .orElse(EditionRepository.TYPE_SPECIAL);
    map.put("sourceEditionType", sourceType);
    String targetType =
        editionRepository
            .findById(record.targetEditionId())
            .map(e -> e.editionType() != null ? e.editionType() : EditionRepository.TYPE_SPECIAL)
            .orElse(EditionRepository.TYPE_SPECIAL);
    map.put("targetEditionType", targetType);
    // The target may itself have been merged away since: report the final canonical edition.
    map.put("canonicalEditionId", canonicalResolver.resolveCanonicalId(record.targetEditionId()));
    map.put("mergedBy", record.mergedBy());
    map.put("mergedByName", record.mergedByName());
    map.put("mergedAt", Timestamps.format(record.mergedAt()));
    map.put("undoneAt", record.undoneAt() != null ? Timestamps.format(record.undoneAt()) : null);
    map.put("undoable", isUndoable(record));
    return map;
  }

  /**
   * True when the merge record can still be undone: not undone yet, both editions exist and are not
   * soft-deleted, the source's active alias still points at this exact target and the target is
   * still canonical (not merged into another edition). Side merges into the same target do not
   * block; earlier merges that point at the source stay active and do not block either.
   */
  private boolean isUndoable(EditionMergeRepository.MergeRecord record) {
    if (record.undoneAt() != null) {
      return false;
    }
    Optional<EditionRepository.EditionRecord> source =
        editionRepository.findById(record.sourceEditionId());
    Optional<EditionRepository.EditionRecord> target =
        editionRepository.findById(record.targetEditionId());
    if (source.isEmpty() || source.get().deletedAt() != null) {
      return false;
    }
    if (target.isEmpty() || target.get().deletedAt() != null) {
      return false;
    }
    return record.targetEditionId().equals(source.get().mergedIntoId())
        && target.get().mergedIntoId() == null;
  }
}
