package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import ch.sprudello.scanister.catalog.BrandRepository;
import ch.sprudello.scanister.catalog.EanRepository;
import ch.sprudello.scanister.catalog.EditionRepository;
import ch.sprudello.scanister.catalog.FlavourRepository;
import ch.sprudello.scanister.collection.FindRepository;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Snapshot/delta sync for the catalogue (E2-S1). A blank or absent cursor returns a full snapshot;
 * a numeric cursor returns only the changes recorded after it, bounded to {@link #MAX_CHANGES} rows
 * per page. The response always carries the caller's personal state ({@code myFinds}, {@code
 * wishlist}) so one request keeps the phone fully up to date.
 */
@Service
public class SyncService {

  /** Maximum number of change-log rows returned per delta page. */
  static final int MAX_CHANGES = 500;

  private static final String FORMER_MEMBER = "Former member";

  private final SyncRepository syncRepository;
  private final BrandRepository brandRepository;
  private final FlavourRepository flavourRepository;
  private final EditionRepository editionRepository;
  private final EanRepository eanRepository;
  private final FindRepository findRepository;
  private final UserRepository userRepository;
  private final Clock clock;

  public SyncService(
      SyncRepository syncRepository,
      BrandRepository brandRepository,
      FlavourRepository flavourRepository,
      EditionRepository editionRepository,
      EanRepository eanRepository,
      FindRepository findRepository,
      UserRepository userRepository,
      Clock clock) {
    this.syncRepository = syncRepository;
    this.brandRepository = brandRepository;
    this.flavourRepository = flavourRepository;
    this.editionRepository = editionRepository;
    this.eanRepository = eanRepository;
    this.findRepository = findRepository;
    this.userRepository = userRepository;
    this.clock = clock;
  }

  /**
   * Returns the catalogue snapshot or delta for the caller. A null/blank cursor, a cursor beyond
   * the newest change, or a cursor older than the oldest retained change forces a full snapshot;
   * otherwise only changes after the cursor are returned.
   */
  @Transactional(readOnly = true)
  public Map<String, Object> syncCatalog(AuthUser user, String cursorRaw) {
    long maxSeq = syncRepository.maxSeq();

    if (cursorRaw == null || cursorRaw.isBlank()) {
      return snapshot(user, maxSeq);
    }

    long cursor = parseCursor(cursorRaw);
    Long minSeq = syncRepository.minSeq();
    boolean pruned = minSeq != null && cursor < minSeq - 1;
    if (cursor > maxSeq || pruned) {
      return snapshot(user, maxSeq);
    }
    return delta(user, cursor, maxSeq);
  }

  private long parseCursor(String cursorRaw) {
    String trimmed = cursorRaw.trim();
    if (!trimmed.matches("^[0-9]+$")) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid cursor");
    }
    try {
      return Long.parseLong(trimmed);
    } catch (NumberFormatException e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid cursor");
    }
  }

  // --- Full snapshot ---

  private Map<String, Object> snapshot(AuthUser user, long maxSeq) {
    List<UserRepository.UserRecord> users = userRepository.findAll();
    List<BrandRepository.BrandRecord> brands = brandRepository.findAll();
    List<FlavourRepository.FlavourRecord> flavours = flavourRepository.findAll();
    List<EditionRepository.EditionRecord> editions = editionRepository.findAll();
    List<EanRepository.EanRecord> eans = eanRepository.findAll();

    Map<String, Object> body = baseBody(user, maxSeq, true, false);
    body.put("users", userMaps(users));
    body.put("brands", brandMaps(brands));
    body.put("flavours", flavourMaps(flavours));
    body.put("editions", editionMaps(editions, eans));
    body.put("eans", eanMaps(eans));
    body.put("myFinds", myFindMaps(user.id()));
    body.put("wishlist", List.of());
    return body;
  }

  // --- Delta ---

  private Map<String, Object> delta(AuthUser user, long cursor, long maxSeq) {
    // Fetch one extra row to detect whether more pages follow.
    List<SyncRepository.ChangeRow> rows = syncRepository.findChangesAfter(cursor, MAX_CHANGES + 1);

    if (rows.isEmpty()) {
      Map<String, Object> body = baseBody(user, cursor, false, false);
      body.put("users", List.of());
      body.put("brands", List.of());
      body.put("flavours", List.of());
      body.put("editions", List.of());
      body.put("eans", List.of());
      body.put("myFinds", myFindMaps(user.id()));
      body.put("wishlist", List.of());
      return body;
    }

    boolean hasMore = rows.size() > MAX_CHANGES;
    List<SyncRepository.ChangeRow> page = hasMore ? rows.subList(0, MAX_CHANGES) : rows;
    long newCursor = page.get(page.size() - 1).seq();

    // Distinct ids per entity type in change order (FIND ids only advance the cursor).
    Set<String> brandIds = distinctIds(page, SyncChangeRecorder.BRAND);
    Set<String> flavourIds = distinctIds(page, SyncChangeRecorder.FLAVOUR);
    Set<String> editionIds = distinctIds(page, SyncChangeRecorder.EDITION);
    Set<String> eanCodes = distinctIds(page, SyncChangeRecorder.EAN);

    List<BrandRepository.BrandRecord> brands = brandRepository.findByIds(brandIds);
    List<FlavourRepository.FlavourRecord> flavours = flavourRepository.findByIds(flavourIds);
    List<EditionRepository.EditionRecord> editions = editionRepository.findByIds(editionIds);
    List<EanRepository.EanRecord> eans = eanRepository.findByCodes(eanCodes);

    Map<String, Object> body = baseBody(user, newCursor, false, hasMore);
    body.put(
        "users", userMaps(userRepository.findByIds(distinctIds(page, SyncChangeRecorder.USER))));
    body.put("brands", brandMaps(brands));
    body.put("flavours", flavourMaps(flavours));
    body.put("editions", editionMaps(editions, eanRepository.findByEditionIds(editionIds)));
    body.put("eans", eanMaps(eans));
    body.put("myFinds", myFindMaps(user.id()));
    body.put("wishlist", List.of());
    return body;
  }

  private static Set<String> distinctIds(List<SyncRepository.ChangeRow> rows, String entityType) {
    Set<String> ids = new LinkedHashSet<>();
    for (SyncRepository.ChangeRow row : rows) {
      if (entityType.equals(row.entityType())) {
        ids.add(row.entityId());
      }
    }
    return ids;
  }

  // --- Response scaffolding ---

  private Map<String, Object> baseBody(
      AuthUser user, long cursor, boolean fullReset, boolean hasMore) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("cursor", cursor);
    body.put("serverTime", Timestamps.format(clock.instant()));
    body.put("fullReset", fullReset);
    body.put("hasMore", hasMore);

    Map<String, Object> currentUser = new LinkedHashMap<>();
    currentUser.put("id", user.id());
    currentUser.put("role", user.role());
    body.put("currentUser", currentUser);
    return body;
  }

  // --- DTO maps ---

  private List<Map<String, Object>> userMaps(List<UserRepository.UserRecord> users) {
    List<Map<String, Object>> result = new ArrayList<>();
    for (UserRepository.UserRecord user : users) {
      boolean deleted = user.deletedAt() != null;
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("id", user.id());
      map.put("displayName", deleted ? FORMER_MEMBER : user.displayName());
      map.put("role", user.role());
      map.put("active", user.disabledAt() == null && !deleted);
      map.put("formerMember", deleted);
      result.add(map);
    }
    return result;
  }

  private List<Map<String, Object>> brandMaps(List<BrandRepository.BrandRecord> brands) {
    List<Map<String, Object>> result = new ArrayList<>();
    for (BrandRepository.BrandRecord brand : brands) {
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("id", brand.id());
      map.put("name", brand.name());
      map.put("normalizedName", brand.normalizedName());
      map.put("source", brand.source());
      map.put("createdBy", brand.createdBy());
      map.put("createdAt", Timestamps.format(brand.createdAt()));
      map.put("updatedAt", Timestamps.format(brand.updatedAt()));
      map.put("deleted", brand.deletedAt() != null);
      map.put("deletedAt", brand.deletedAt() != null ? Timestamps.format(brand.deletedAt()) : null);
      result.add(map);
    }
    return result;
  }

  private List<Map<String, Object>> flavourMaps(List<FlavourRepository.FlavourRecord> flavours) {
    List<Map<String, Object>> result = new ArrayList<>();
    for (FlavourRepository.FlavourRecord flavour : flavours) {
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("id", flavour.id());
      map.put("brandId", flavour.brandId());
      map.put("name", flavour.name());
      map.put("normalizedName", flavour.normalizedName());
      map.put("source", flavour.source());
      map.put("createdBy", flavour.createdBy());
      map.put("createdAt", Timestamps.format(flavour.createdAt()));
      map.put("updatedAt", Timestamps.format(flavour.updatedAt()));
      map.put("deleted", flavour.deletedAt() != null);
      map.put(
          "deletedAt", flavour.deletedAt() != null ? Timestamps.format(flavour.deletedAt()) : null);
      result.add(map);
    }
    return result;
  }

  /**
   * Edition DTOs with batched EAN codes, owner counts, discoverer info and places. {@code eans}
   * holds every EAN pointing at each edition (for the snapshot all EANs are passed in).
   */
  private List<Map<String, Object>> editionMaps(
      List<EditionRepository.EditionRecord> editions, List<EanRepository.EanRecord> allEans) {
    if (editions.isEmpty()) {
      return List.of();
    }

    List<String> editionIds = editions.stream().map(EditionRepository.EditionRecord::id).toList();
    Map<String, Integer> ownerCounts = findRepository.countActiveOwnersByEditionIds(editionIds);
    Map<String, FindRepository.EditionFindInfo> infos =
        findRepository.findEditionInfoByEditionIds(editionIds);
    Map<String, List<FindRepository.PlaceRow>> places = findPlacesByEditionIds(editionIds);

    // EAN codes per edition id, sorted by code.
    Map<String, List<String>> eansByEdition = new HashMap<>();
    for (EanRepository.EanRecord ean : allEans) {
      if (ean.editionId() != null) {
        eansByEdition.computeIfAbsent(ean.editionId(), k -> new ArrayList<>()).add(ean.code());
      }
    }
    for (List<String> codes : eansByEdition.values()) {
      codes.sort(Comparator.naturalOrder());
    }

    // Edition lookup for the merge chain (canonical id resolution). Merge targets that are not
    // in the loaded set (e.g. a delta page with only the source edition) are preloaded in
    // batches so canonicalId never queries per id.
    Map<String, EditionRepository.EditionRecord> byId = new HashMap<>();
    for (EditionRepository.EditionRecord edition : editions) {
      byId.put(edition.id(), edition);
    }
    Set<String> missingTargets = new HashSet<>();
    for (EditionRepository.EditionRecord edition : editions) {
      String target = edition.mergedIntoId();
      if (target != null && !byId.containsKey(target)) {
        missingTargets.add(target);
      }
    }
    while (!missingTargets.isEmpty()) {
      List<EditionRepository.EditionRecord> loaded =
          editionRepository.findByIds(List.copyOf(missingTargets));
      missingTargets.clear();
      for (EditionRepository.EditionRecord record : loaded) {
        byId.put(record.id(), record);
        String target = record.mergedIntoId();
        if (target != null && !byId.containsKey(target)) {
          missingTargets.add(target);
        }
      }
    }

    List<Map<String, Object>> result = new ArrayList<>();
    for (EditionRepository.EditionRecord edition : editions) {
      FindRepository.EditionFindInfo info = infos.get(edition.id());
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("id", edition.id());
      map.put("flavourId", edition.flavourId());
      map.put("name", edition.name());
      map.put("normalizedName", edition.normalizedName());
      map.put("source", edition.source());
      map.put("createdBy", edition.createdBy());
      map.put("createdAt", Timestamps.format(edition.createdAt()));
      map.put("updatedAt", Timestamps.format(edition.updatedAt()));
      map.put("mergedIntoId", edition.mergedIntoId());
      map.put("deleted", edition.deletedAt() != null);
      map.put(
          "deletedAt", edition.deletedAt() != null ? Timestamps.format(edition.deletedAt()) : null);
      map.put("canonicalId", canonicalId(edition, byId));
      map.put("eans", eansByEdition.getOrDefault(edition.id(), List.of()));
      map.put("ownerCount", ownerCounts.getOrDefault(edition.id(), 0));
      map.put("discovererId", info != null ? info.discovererUserId() : null);
      map.put("discovererName", info != null ? info.discovererName() : null);
      map.put("titlePhotoId", info != null ? info.titlePhotoId() : null);
      map.put("places", placeMaps(places.getOrDefault(edition.id(), List.of())));
      result.add(map);
    }
    return result;
  }

  /**
   * Follows the {@code merged_into_id} chain to the final non-merged edition using only the
   * preloaded set (max 50 steps). A missing id, a null merge target or a cycle returns the current
   * id; exhausting the step limit returns the original edition id deterministically.
   */
  private String canonicalId(
      EditionRepository.EditionRecord edition, Map<String, EditionRepository.EditionRecord> byId) {
    Set<String> seen = new HashSet<>();
    seen.add(edition.id());
    String currentId = edition.id();
    for (int step = 0; step < 50; step++) {
      EditionRepository.EditionRecord current = byId.get(currentId);
      if (current == null) {
        return currentId;
      }
      String nextId = current.mergedIntoId();
      if (nextId == null) {
        return currentId;
      }
      if (!seen.add(nextId)) {
        // Cycle: fall back to the original edition id deterministically.
        return edition.id();
      }
      currentId = nextId;
    }
    return edition.id();
  }

  private List<Map<String, Object>> placeMaps(List<FindRepository.PlaceRow> places) {
    List<Map<String, Object>> result = new ArrayList<>();
    for (FindRepository.PlaceRow place : places) {
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("userId", place.userId());
      map.put("displayName", place.displayName());
      map.put("placeText", place.placeText());
      map.put("placeCountry", place.placeCountry());
      map.put("foundAt", Timestamps.format(place.foundAt()));
      result.add(map);
    }
    return result;
  }

  private List<Map<String, Object>> eanMaps(List<EanRepository.EanRecord> eans) {
    List<Map<String, Object>> result = new ArrayList<>();
    for (EanRepository.EanRecord ean : eans) {
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("code", ean.code());
      map.put("flavourId", ean.flavourId());
      map.put("editionId", ean.editionId());
      map.put("source", ean.source());
      map.put("createdBy", ean.createdBy());
      map.put("createdAt", Timestamps.format(ean.createdAt()));
      result.add(map);
    }
    return result;
  }

  /** All finds of the caller with batched discoverer flags (both snapshot and delta). */
  private List<Map<String, Object>> myFindMaps(String userId) {
    List<FindRepository.FindRecord> finds = findRepository.findAllByUserId(userId);
    if (finds.isEmpty()) {
      return List.of();
    }

    List<String> editionIds = finds.stream().map(FindRepository.FindRecord::editionId).toList();
    Map<String, FindRepository.EditionFindInfo> infos =
        findRepository.findEditionInfoByEditionIds(editionIds);

    List<Map<String, Object>> result = new ArrayList<>();
    for (FindRepository.FindRecord find : finds) {
      FindRepository.EditionFindInfo info = infos.get(find.editionId());
      String discovererFindId = info != null ? info.discovererFindId() : null;
      Map<String, Object> map = new LinkedHashMap<>();
      map.put("id", find.id());
      map.put("editionId", find.editionId());
      map.put("photoId", find.photoId());
      map.put(
          "clientFoundAt",
          find.clientFoundAt() != null ? Timestamps.format(find.clientFoundAt()) : null);
      map.put("effectiveFoundAt", Timestamps.format(find.effectiveFoundAt()));
      map.put("receivedAt", Timestamps.format(find.receivedAt()));
      map.put("placeText", find.placeText());
      map.put("placeCountry", find.placeCountry());
      map.put("discoveryBonus", find.discoveryBonus());
      map.put("isDiscoverer", find.id().equals(discovererFindId));
      map.put("createdAt", Timestamps.format(find.createdAt()));
      result.add(map);
    }
    return result;
  }

  /** Places per edition id for the given editions (batched, no N+1). */
  private Map<String, List<FindRepository.PlaceRow>> findPlacesByEditionIds(
      List<String> editionIds) {
    return findRepository.findPlacesByEditionIds(editionIds);
  }
}
