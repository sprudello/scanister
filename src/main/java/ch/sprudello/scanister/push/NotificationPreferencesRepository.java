package ch.sprudello.scanister.push;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class NotificationPreferencesRepository {

  private final JdbcTemplate jdbcTemplate;

  public NotificationPreferencesRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** Stored row including the dispatch bookkeeping instant (never exposed via the API). */
  public record StoredPreferences(
      String userId,
      NotificationPreferences preferences,
      Instant lastNotifiedAt,
      Long lastNotifiedRowid) {}

  /** A dispatch recipient: an active user with enabled preferences and active subscriptions. */
  public record Recipient(
      String userId,
      Instant createdAt,
      NotificationPreferences preferences,
      Instant lastNotifiedAt,
      Long lastNotifiedRowid) {}

  private static final RowMapper<StoredPreferences> STORED_MAPPER =
      (ResultSet rs, int rowNum) ->
          new StoredPreferences(
              rs.getString("user_id"),
              new NotificationPreferences(
                  rs.getInt("discoveries") == 1,
                  rs.getInt("finds") == 1,
                  rs.getInt("achievements") == 1,
                  rs.getInt("ranking") == 1),
              parseNullableInstant(rs.getString("last_notified_at")),
              parseNullableLong(rs.getObject("last_notified_rowid")));

  private static final RowMapper<PushSubscriptionRepository.PushSubscription> SUBSCRIPTION_MAPPER =
      (ResultSet rs, int rowNum) ->
          new PushSubscriptionRepository.PushSubscription(
              rs.getString("id"),
              rs.getString("user_id"),
              rs.getString("endpoint"),
              rs.getString("p256dh"),
              rs.getString("auth"),
              rs.getInt("failure_count"),
              parseNullableInstant(rs.getString("disabled_at")),
              parseNullableInstant(rs.getString("last_success_at")),
              Timestamps.parse(rs.getString("created_at")));

  private static Instant parseNullableInstant(String value) {
    return value == null ? null : Timestamps.parse(value);
  }

  private static Long parseNullableLong(Object value) {
    return value == null ? null : ((Number) value).longValue();
  }

  public Optional<StoredPreferences> findByUserId(String userId) {
    List<StoredPreferences> results =
        jdbcTemplate.query(
            "SELECT user_id, discoveries, finds, achievements, ranking, last_notified_at,"
                + " last_notified_rowid FROM notification_preferences WHERE user_id = ?",
            STORED_MAPPER,
            userId);
    return results.stream().findFirst();
  }

  /** Deletes a user's notification preferences row (account deletion). */
  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM notification_preferences WHERE user_id = ?", userId);
  }

  /**
   * Insert or update only the supplied (non-null) columns, preserving unspecified columns. A new
   * row gets defaults (0) for absent columns. Runs as a single statement.
   */
  public void upsertPartial(
      String userId, Boolean discoveries, Boolean finds, Boolean achievements, Boolean ranking) {
    jdbcTemplate.update(
        "INSERT INTO notification_preferences (user_id, discoveries, finds, achievements, ranking)"
            + " VALUES (?, COALESCE(?, 0), COALESCE(?, 0), COALESCE(?, 0), COALESCE(?, 0))"
            + " ON CONFLICT(user_id) DO UPDATE SET discoveries = COALESCE(?, discoveries),"
            + " finds = COALESCE(?, finds), achievements = COALESCE(?, achievements),"
            + " ranking = COALESCE(?, ranking)",
        userId,
        toInt(discoveries),
        toInt(finds),
        toInt(achievements),
        toInt(ranking),
        toInt(discoveries),
        toInt(finds),
        toInt(achievements),
        toInt(ranking));
  }

  private static Integer toInt(Boolean value) {
    return value == null ? null : (value ? 1 : 0);
  }

  /**
   * Atomically claim a dispatch attempt for a recipient: set {@code last_notified_at} and the
   * {@code last_notified_rowid} watermark only when the stored instant is still eligible (null, or
   * at or before {@code now - cooldown}) and never moves backwards (at or before {@code now}), and
   * only when the stored watermark still equals {@code expectedLastRowid} — the snapshot read by
   * this dispatch (SQLite {@code IS} matches {@code NULL} as well as values). The snapshot guard
   * ensures only one dispatch from a given snapshot can claim, even with a zero cooldown where the
   * instant checks alone would let a second dispatch from the same snapshot claim again and rewind
   * the watermark. Returns the number of rows updated: 1 when this caller claimed the attempt, 0
   * when another concurrent dispatch claimed first or the cooldown/backdate/snapshot guard rejected
   * it.
   */
  public int claimDispatch(
      String userId, Instant now, long cutoffRowId, Duration cooldown, Long expectedLastRowid) {
    return jdbcTemplate.update(
        "UPDATE notification_preferences SET last_notified_at = ?, last_notified_rowid = ?"
            + " WHERE user_id = ? AND last_notified_rowid IS ? AND (last_notified_at IS NULL"
            + " OR (last_notified_at <= ? AND last_notified_at <= ?))",
        Timestamps.format(now),
        cutoffRowId,
        userId,
        expectedLastRowid,
        Timestamps.format(now.minus(cooldown)),
        Timestamps.format(now));
  }

  /** Current maximum {@code feed_events} rowid (0 when empty): the dispatch insertion cutoff. */
  public long maxFeedEventRowid() {
    Long max =
        jdbcTemplate.queryForObject("SELECT COALESCE(MAX(rowid), 0) FROM feed_events", Long.class);
    return max == null ? 0L : max;
  }

  /**
   * Active users (not disabled/deleted, role ADMIN or MEMBER) with at least one enabled preference
   * and at least one active push subscription.
   */
  public List<Recipient> findRecipients() {
    return jdbcTemplate.query(
        "SELECT u.id AS user_id, u.created_at AS created_at, np.discoveries, np.finds,"
            + " np.achievements, np.ranking, np.last_notified_at, np.last_notified_rowid"
            + " FROM users u JOIN notification_preferences np ON np.user_id = u.id"
            + " WHERE u.disabled_at IS NULL AND u.deleted_at IS NULL"
            + " AND u.role IN ('ADMIN', 'MEMBER')"
            + " AND (np.discoveries = 1 OR np.finds = 1 OR np.achievements = 1 OR np.ranking = 1)"
            + " AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id"
            + " AND ps.disabled_at IS NULL)"
            + " ORDER BY u.created_at, u.id",
        (ResultSet rs, int rowNum) ->
            new Recipient(
                rs.getString("user_id"),
                Timestamps.parse(rs.getString("created_at")),
                new NotificationPreferences(
                    rs.getInt("discoveries") == 1,
                    rs.getInt("finds") == 1,
                    rs.getInt("achievements") == 1,
                    rs.getInt("ranking") == 1),
                parseNullableInstant(rs.getString("last_notified_at")),
                parseNullableLong(rs.getObject("last_notified_rowid"))));
  }

  /** Active subscriptions for the given user ids, grouped by user id, in one batch query. */
  public Map<String, List<PushSubscriptionRepository.PushSubscription>>
      findActiveSubscriptionsByUserIds(Collection<String> userIds) {
    Map<String, List<PushSubscriptionRepository.PushSubscription>> result = new LinkedHashMap<>();
    if (userIds == null || userIds.isEmpty()) {
      return result;
    }
    List<String> ids = new ArrayList<>(userIds);
    String placeholders = String.join(",", Collections.nCopies(ids.size(), "?"));
    jdbcTemplate.query(
        "SELECT * FROM push_subscriptions WHERE disabled_at IS NULL AND user_id IN ("
            + placeholders
            + ") ORDER BY user_id, created_at",
        (ResultSet rs, int rowNum) -> {
          PushSubscriptionRepository.PushSubscription sub = SUBSCRIPTION_MAPPER.mapRow(rs, rowNum);
          result.computeIfAbsent(sub.userId(), k -> new ArrayList<>()).add(sub);
          return null;
        },
        ids.toArray());
    return result;
  }

  /**
   * Counts of pending feed events per type for a recipient, bounded above by the dispatch {@code
   * cutoffRowId} (the {@code feed_events} rowid snapshot taken at dispatch start, so events
   * committed during sending stay pending for the next dispatch and same-millisecond events are
   * never dropped). Actor exclusion: own events excluded, former-member events with a null actor
   * included. Lower bound: when never notified ({@code lastNotifiedAt} null), {@code created_at >=}
   * the user's creation instant; otherwise {@code rowid > lastNotifiedRowid} when a rowid watermark
   * exists, falling back to {@code created_at > lastNotifiedAt} for rows written before the
   * watermark column existed. Only counts are returned; no meta or names are loaded.
   */
  public Map<String, Integer> countPendingByType(Recipient recipient, long cutoffRowId) {
    String userId = recipient.userId();
    String lowerBoundSql;
    Object[] params;
    if (recipient.lastNotifiedAt() == null) {
      lowerBoundSql = " AND created_at >= ?";
      params = new Object[] {cutoffRowId, userId, Timestamps.format(recipient.createdAt())};
    } else if (recipient.lastNotifiedRowid() != null) {
      lowerBoundSql = " AND rowid > ?";
      params = new Object[] {cutoffRowId, userId, recipient.lastNotifiedRowid()};
    } else {
      lowerBoundSql = " AND created_at > ?";
      params = new Object[] {cutoffRowId, userId, Timestamps.format(recipient.lastNotifiedAt())};
    }
    Map<String, Integer> counts = new LinkedHashMap<>();
    jdbcTemplate.query(
        "SELECT type, COUNT(*) AS cnt FROM feed_events"
            + " WHERE rowid <= ? AND (actor_user_id IS NULL OR actor_user_id <> ?)"
            + lowerBoundSql
            + " GROUP BY type",
        (ResultSet rs, int rowNum) -> {
          counts.put(rs.getString("type"), rs.getInt("cnt"));
          return null;
        },
        params);
    return counts;
  }
}
