package ch.sprudello.scanister.feed;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.catalog.EditionRepository;
import ch.sprudello.scanister.catalog.FlavourRepository;
import ch.sprudello.scanister.collection.FindRepository;
import ch.sprudello.scanister.points.PointsService;
import ch.sprudello.scanister.push.PushDispatchSignal;
import com.webauthn4j.converter.util.ObjectConverter;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.datasource.DataSourceUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class FeedService {

  private static final Logger LOG = LoggerFactory.getLogger(FeedService.class);

  private static final String PREVIOUS_TOP_KEY = "scanister.feed.previousTopUserId";
  private static final String TAKEOVER_SCHEDULED_KEY = "scanister.feed.takeoverScheduled";

  private static final int DEFAULT_LIMIT = 20;
  private static final int MAX_LIMIT = 50;
  private static final int MAX_CURSOR_LENGTH = 512;
  private static final Pattern CURSOR_PATTERN = Pattern.compile("^[A-Za-z0-9_-]+$");

  private final FeedRepository feedRepository;
  private final PointsService pointsService;
  private final UserRepository userRepository;
  private final CanonicalResolver canonicalResolver;
  private final EditionRepository editionRepository;
  private final FlavourRepository flavourRepository;
  private final FindRepository findRepository;
  private final Clock clock;
  private final DataSource dataSource;
  private final PushDispatchSignal pushDispatchSignal;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public FeedService(
      FeedRepository feedRepository,
      PointsService pointsService,
      UserRepository userRepository,
      CanonicalResolver canonicalResolver,
      EditionRepository editionRepository,
      FlavourRepository flavourRepository,
      FindRepository findRepository,
      Clock clock,
      DataSource dataSource,
      PushDispatchSignal pushDispatchSignal) {
    this.feedRepository = feedRepository;
    this.pointsService = pointsService;
    this.userRepository = userRepository;
    this.canonicalResolver = canonicalResolver;
    this.editionRepository = editionRepository;
    this.flavourRepository = flavourRepository;
    this.findRepository = findRepository;
    this.clock = clock;
    this.dataSource = dataSource;
    this.pushDispatchSignal = pushDispatchSignal;
  }

  /**
   * Captures the current group #1 user id into a transaction resource, once per transaction. All
   * callers are transactional; without an active transaction synchronization this is a no-op.
   */
  public void beforeMutation() {
    // Clear any stale dispatch signal from a previous request on this thread.
    pushDispatchSignal.clear();
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      return;
    }
    if (TransactionSynchronizationManager.hasResource(PREVIOUS_TOP_KEY)) {
      return;
    }
    String previousTopId = null;
    try {
      List<Map<String, Object>> ranking = pointsService.ranking(null);
      if (ranking != null && !ranking.isEmpty()) {
        Object userId = ranking.get(0).get("userId");
        previousTopId = userId instanceof String s ? s : null;
      }
    } catch (RuntimeException e) {
      LOG.warn("Feed previous top capture failed: {}", e.getClass().getName());
    }
    // bindSynchronizedResource registers an afterCompletion synchronization that unbinds the
    // resource, so a mutation that throws after this call (before afterMutation) cannot leak a
    // stale previous leader onto the thread.
    TransactionSynchronizationManager.bindSynchronizedResource(
        PREVIOUS_TOP_KEY, new PreviousTop(previousTopId));
  }

  /**
   * Registers one {@code beforeCommit} per transaction that emits a FIRST_PLACE_TAKEOVER event when
   * the group leader changed and both leaders are still active. All callers are transactional;
   * without an active transaction synchronization this is a no-op.
   */
  public void afterMutation() {
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      return;
    }
    if (TransactionSynchronizationManager.hasResource(TAKEOVER_SCHEDULED_KEY)) {
      return;
    }
    TransactionSynchronizationManager.bindResource(TAKEOVER_SCHEDULED_KEY, Boolean.TRUE);
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void beforeCommit(boolean readOnly) {
            if (!readOnly) {
              emitTakeoverIfChanged();
            }
          }

          @Override
          public void afterCompletion(int status) {
            if (status == TransactionSynchronization.STATUS_COMMITTED) {
              // Only mark pending here: the dispatch filter runs after the transaction
              // completes and the pooled connection is released.
              pushDispatchSignal.markPending();
            }
            TransactionSynchronizationManager.unbindResourceIfPossible(TAKEOVER_SCHEDULED_KEY);
            TransactionSynchronizationManager.unbindResourceIfPossible(PREVIOUS_TOP_KEY);
          }
        });
  }

  private void emitTakeoverIfChanged() {
    Connection connection = null;
    Savepoint savepoint = null;
    try {
      connection = DataSourceUtils.getConnection(dataSource);
      savepoint = connection.setSavepoint();
      emitTakeover();
      connection.releaseSavepoint(savepoint);
    } catch (RuntimeException | SQLException e) {
      rollbackQuietly(connection, savepoint);
      LOG.warn("Feed takeover emission failed: {}", e.getClass().getName());
    } finally {
      if (connection != null) {
        DataSourceUtils.releaseConnection(connection, dataSource);
      }
    }
  }

  private void rollbackQuietly(Connection connection, Savepoint savepoint) {
    if (connection == null || savepoint == null) {
      return;
    }
    try {
      connection.rollback(savepoint);
      try {
        connection.releaseSavepoint(savepoint);
      } catch (SQLException ignored) {
        // Release after rollback is best-effort; swallow quietly.
      }
    } catch (SQLException ignored) {
      // Rollback failure is swallowed quietly; the core mutation must still commit.
    }
  }

  private void emitTakeover() {
    Object resource = TransactionSynchronizationManager.getResource(PREVIOUS_TOP_KEY);
    if (!(resource instanceof PreviousTop previous)) {
      return;
    }
    String previousTopId = previous.userId();
    if (previousTopId == null) {
      return;
    }
    List<Map<String, Object>> ranking = pointsService.ranking(null);
    if (ranking == null || ranking.isEmpty()) {
      return;
    }
    Map<String, Object> newTop = ranking.get(0);
    Object newTopIdValue = newTop.get("userId");
    if (!(newTopIdValue instanceof String newTopId) || newTopId.equals(previousTopId)) {
      return;
    }
    if (!isActiveUser(previousTopId) || !isActiveUser(newTopId)) {
      return;
    }
    Object displayName = newTop.get("displayName");
    Object pointsValue = newTop.get("points");
    int points = pointsValue instanceof Number number ? number.intValue() : 0;
    Map<String, Object> meta = new LinkedHashMap<>();
    meta.put("points", points);
    String metaJson;
    try {
      metaJson = objectConverter.getJsonMapper().writeValueAsString(meta);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
    feedRepository.insert(
        new FeedEvent(
            UUID.randomUUID().toString(),
            "FIRST_PLACE_TAKEOVER",
            newTopId,
            displayName instanceof String s ? s : "",
            null,
            null,
            metaJson,
            clock.instant()));
  }

  private boolean isActiveUser(String userId) {
    return userRepository
        .findById(userId)
        .filter(user ->
            user.disabledAt() == null
                && user.deletedAt() == null
                && ("ADMIN".equals(user.role()) || "MEMBER".equals(user.role())))
        .isPresent();
  }

  public void recordFindEvent(AuthUser actor, String editionId, String findId) {
    List<String> clusterIds = canonicalResolver.clusterIds(editionId);
    String canonicalId = canonicalResolver.resolveCanonicalId(editionId);
    List<FindRepository.FindRecord> finds = findRepository.findByEditionIdsOrdered(clusterIds);
    String discovererFindId = null;
    for (FindRepository.FindRecord find : finds) {
      if (find.photoId() != null) {
        discovererFindId = find.id();
        break;
      }
    }
    String type = findId != null && findId.equals(discovererFindId) ? "DISCOVERY" : "FIND";
    String editionName = editionDisplayName(canonicalId, editionId);
    feedRepository.insert(
        new FeedEvent(
            UUID.randomUUID().toString(),
            type,
            actor.id(),
            actor.displayName(),
            canonicalId,
            editionName,
            "{}",
            clock.instant()));
  }

  private String editionDisplayName(String canonicalId, String fallbackEditionId) {
    var edition =
        editionRepository
            .findById(canonicalId)
            .orElseGet(() -> editionRepository.findById(fallbackEditionId).orElse(null));
    if (edition == null) {
      return null;
    }
    if (EditionRepository.TYPE_STANDARD.equals(edition.editionType())) {
      String flavourName =
          flavourRepository
              .findById(edition.flavourId())
              .map(FlavourRepository.FlavourRecord::name)
              .orElse(null);
      if (flavourName != null && !flavourName.trim().isEmpty()) {
        return flavourName.trim();
      }
      return edition.name();
    }
    return edition.name();
  }

  public void anonymizeActor(String userId) {
    feedRepository.anonymizeActor(userId);
  }

  public Map<String, Object> page(String beforeCursor, String limitRaw, String viewerUserId) {
    int limit = parseLimit(limitRaw);
    String beforeCreatedAt = null;
    String beforeId = null;
    if (beforeCursor != null) {
      String[] parts = decodeCursor(beforeCursor);
      beforeCreatedAt = parts[0];
      beforeId = parts[1];
    }

    List<FeedEvent> fetched = feedRepository.findNewest(beforeCreatedAt, beforeId, limit + 1);
    boolean hasMore = fetched.size() > limit;
    List<FeedEvent> events = hasMore ? new ArrayList<>(fetched.subList(0, limit)) : fetched;

    Set<String> editionIds = new LinkedHashSet<>();
    for (FeedEvent event : events) {
      if (event.editionId() != null) {
        editionIds.add(event.editionId());
      }
    }
    Map<String, Boolean> availability = feedRepository.editionAvailability(editionIds);

    List<Map<String, Object>> parsedMetas = new ArrayList<>();
    Set<String> achievementCodes = new LinkedHashSet<>();
    for (FeedEvent event : events) {
      Map<String, Object> parsedMeta = parseMeta(event.metaJson());
      parsedMetas.add(parsedMeta);
      if ("ACHIEVEMENT".equals(event.type())
          && parsedMeta.get("code") instanceof String code
          && !code.isBlank()) {
        achievementCodes.add(code);
      }
    }
    Map<String, Boolean> secretFlags = feedRepository.achievementSecretFlags(achievementCodes);
    Set<String> secretCodes = new LinkedHashSet<>();
    for (Map.Entry<String, Boolean> entry : secretFlags.entrySet()) {
      if (Boolean.TRUE.equals(entry.getValue())) {
        secretCodes.add(entry.getKey());
      }
    }
    Set<String> viewerEarnedCodes =
        secretCodes.isEmpty()
            ? Set.of()
            : feedRepository.earnedAchievementCodes(viewerUserId, secretCodes);

    List<Map<String, Object>> eventDtos = new ArrayList<>();
    for (int i = 0; i < events.size(); i++) {
      FeedEvent event = events.get(i);
      Map<String, Object> parsedMeta = parsedMetas.get(i);
      Map<String, Object> dto = new LinkedHashMap<>();
      dto.put("id", event.id());
      dto.put("type", event.type());
      dto.put("actorUserId", event.actorUserId());
      dto.put("actorName", event.actorName());
      dto.put("editionId", event.editionId());
      dto.put("editionName", event.editionName());
      dto.put(
          "editionAvailable",
          event.editionId() != null && Boolean.TRUE.equals(availability.get(event.editionId())));
      dto.put("meta", maskedMeta(event, parsedMeta, secretFlags, viewerEarnedCodes));
      dto.put("createdAt", Timestamps.format(event.createdAt()));
      eventDtos.add(dto);
    }

    String nextCursor = null;
    if (hasMore && !events.isEmpty()) {
      FeedEvent last = events.get(events.size() - 1);
      nextCursor = encodeCursor(Timestamps.format(last.createdAt()) + "|" + last.id());
    }

    Map<String, Object> result = new LinkedHashMap<>();
    result.put("events", eventDtos);
    result.put("nextCursor", nextCursor);
    return result;
  }

  private Map<String, Object> maskedMeta(
      FeedEvent event,
      Map<String, Object> parsedMeta,
      Map<String, Boolean> secretFlags,
      Set<String> viewerEarnedCodes) {
    if (!"ACHIEVEMENT".equals(event.type())) {
      return parsedMeta;
    }
    // Fail closed: mask when the meta has no non-blank String code, when the code has no known
    // definition, or when the definition is secret and the viewer has not earned it.
    if (!(parsedMeta.get("code") instanceof String code) || code.isBlank()) {
      return secretOnlyMeta();
    }
    Boolean secret = secretFlags.get(code);
    if (secret == null) {
      return secretOnlyMeta();
    }
    if (Boolean.TRUE.equals(secret) && !viewerEarnedCodes.contains(code)) {
      return secretOnlyMeta();
    }
    return parsedMeta;
  }

  private Map<String, Object> secretOnlyMeta() {
    Map<String, Object> masked = new LinkedHashMap<>();
    masked.put("secret", true);
    return masked;
  }

  private int parseLimit(String limitRaw) {
    if (limitRaw == null) {
      return DEFAULT_LIMIT;
    }
    if (limitRaw.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid limit");
    }
    int limit;
    try {
      limit = Integer.parseInt(limitRaw.trim());
    } catch (NumberFormatException e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid limit");
    }
    if (limit < 1 || limit > MAX_LIMIT) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid limit");
    }
    return limit;
  }

  private String[] decodeCursor(String cursor) {
    try {
      if (cursor.length() > MAX_CURSOR_LENGTH || !CURSOR_PATTERN.matcher(cursor).matches()) {
        throw new IllegalArgumentException("Invalid cursor");
      }
      String decoded = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
      String[] parts = decoded.split("\\|", -1);
      if (parts.length != 2 || parts[0].isBlank() || parts[1].isBlank()) {
        throw new IllegalArgumentException("Invalid cursor");
      }
      // Validate and normalize the timestamp to the stored millisecond format so a
      // valid cursor without millis still paginates correctly.
      Instant parsed = Timestamps.parse(parts[0]);
      return new String[] {Timestamps.format(parsed), parts[1]};
    } catch (RuntimeException e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid cursor");
    }
  }

  private String encodeCursor(String raw) {
    return Base64.getUrlEncoder()
        .withoutPadding()
        .encodeToString(raw.getBytes(StandardCharsets.UTF_8));
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> parseMeta(String metaJson) {
    if (metaJson == null || metaJson.isBlank()) {
      return new LinkedHashMap<>();
    }
    try {
      Object parsed = objectConverter.getJsonMapper().readValue(metaJson, Object.class);
      if (parsed instanceof Map<?, ?> map) {
        return (Map<String, Object>) map;
      }
      return new LinkedHashMap<>();
    } catch (Exception e) {
      return new LinkedHashMap<>();
    }
  }

  private record PreviousTop(String userId) {}
}
