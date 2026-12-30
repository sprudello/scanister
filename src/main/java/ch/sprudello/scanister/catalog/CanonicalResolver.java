package ch.sprudello.scanister.catalog;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Resolves merged editions to their canonical edition and computes merge clusters (E3-S3). The
 * resolution follows the {@code merged_into_id} chain with the same semantics as typo corrections:
 * max 50 hops, a missing target returns the last existing edition in the chain, and a cycle or an
 * exhausted hop limit falls back to the original edition id deterministically.
 */
@Component
public class CanonicalResolver {

  private static final int MAX_HOPS = 50;

  private final EditionRepository editionRepository;

  public CanonicalResolver(EditionRepository editionRepository) {
    this.editionRepository = editionRepository;
  }

  /**
   * Follows the {@code merged_into_id} chain of the given edition to its canonical (non-merged)
   * edition. A missing target returns the last existing edition in the chain; a cycle or an
   * exhausted hop limit returns the original id deterministically.
   */
  public String resolveCanonicalId(String editionId) {
    Set<String> seen = new HashSet<>();
    seen.add(editionId);
    String lastExisting = editionId;
    String currentId = editionId;
    for (int hop = 0; hop <= MAX_HOPS; hop++) {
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
        return editionId;
      }
      if (hop == MAX_HOPS) {
        break;
      }
      currentId = nextId;
    }
    return editionId;
  }

  /**
   * All edition ids in the merge cluster of the given edition: the resolved canonical id first,
   * then every non-deleted edition (including merged-away aliases) whose chain resolves to it, each
   * group sorted by name (case-insensitive) then id. The parameter may be a canonical edition or a
   * merged alias; it is resolved via {@link #resolveCanonicalId(String)} first. An unknown or
   * unmerged edition yields a single-element list with its own id (itself when unknown).
   */
  public List<String> clusterIds(String editionId) {
    String canonicalId = resolveCanonicalId(editionId);
    LinkedHashSet<String> ids = new LinkedHashSet<>();
    ids.add(canonicalId);
    for (EditionRepository.EditionRecord edition :
        clustersFor().getOrDefault(canonicalId, Collections.emptyList())) {
      ids.add(edition.id());
    }
    return new ArrayList<>(ids);
  }

  /**
   * All non-deleted editions (including merged-away aliases) grouped by their canonical edition id.
   */
  private Map<String, List<EditionRepository.EditionRecord>> clustersFor() {
    Map<String, List<EditionRepository.EditionRecord>> result = new LinkedHashMap<>();
    for (EditionRepository.EditionRecord edition : editionRepository.findAll()) {
      if (edition.deletedAt() != null) {
        continue;
      }
      String canonicalId = resolveCanonicalId(edition.id());
      result.computeIfAbsent(canonicalId, k -> new ArrayList<>()).add(edition);
    }
    for (List<EditionRepository.EditionRecord> cluster : result.values()) {
      cluster.sort(
          Comparator.comparing(EditionRepository.EditionRecord::name, String.CASE_INSENSITIVE_ORDER)
              .thenComparing(EditionRepository.EditionRecord::id));
    }
    return result;
  }
}
