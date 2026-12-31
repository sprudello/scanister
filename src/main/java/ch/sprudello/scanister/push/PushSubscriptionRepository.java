package ch.sprudello.scanister.push;

import ch.sprudello.scanister.auth.Timestamps;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class PushSubscriptionRepository {

  private final JdbcTemplate jdbcTemplate;

  public PushSubscriptionRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public record PushSubscription(
      String id,
      String userId,
      String endpoint,
      String p256dh,
      String auth,
      int failureCount,
      Instant disabledAt,
      Instant lastSuccessAt,
      Instant createdAt) {}

  private static final RowMapper<PushSubscription> ROW_MAPPER =
      (ResultSet rs, int rowNum) ->
          new PushSubscription(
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

  /**
   * Insert a new subscription, or update the existing row for {@code endpoint} only when the
   * existing row belongs to the same user or carries identical {@code p256dh}/{@code auth} keys.
   * Returns the number of rows affected: 1 on insert or allowed update, 0 when the existing row
   * belongs to another user with different keys (row left untouched).
   */
  public int upsertIfAllowed(PushSubscription s) {
    return jdbcTemplate.update(
        "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, failure_count, disabled_at, last_success_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, failure_count = 0, disabled_at = NULL, last_success_at = NULL WHERE push_subscriptions.user_id = excluded.user_id OR (push_subscriptions.p256dh = excluded.p256dh AND push_subscriptions.auth = excluded.auth)",
        s.id(),
        s.userId(),
        s.endpoint(),
        s.p256dh(),
        s.auth(),
        s.failureCount(),
        s.disabledAt() != null ? Timestamps.format(s.disabledAt()) : null,
        s.lastSuccessAt() != null ? Timestamps.format(s.lastSuccessAt()) : null,
        Timestamps.format(s.createdAt()));
  }

  public int countByUserId(String userId) {
    Integer count =
        jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?", Integer.class, userId);
    return count == null ? 0 : count;
  }

  public Optional<PushSubscription> findByEndpoint(String endpoint) {
    List<PushSubscription> results =
        jdbcTemplate.query(
            "SELECT * FROM push_subscriptions WHERE endpoint = ?", ROW_MAPPER, endpoint);
    return results.stream().findFirst();
  }

  public List<PushSubscription> findActiveByUserId(String userId) {
    return jdbcTemplate.query(
        "SELECT * FROM push_subscriptions WHERE user_id = ? AND disabled_at IS NULL ORDER BY created_at",
        ROW_MAPPER,
        userId);
  }

  public Optional<PushSubscription> findById(String id) {
    List<PushSubscription> results =
        jdbcTemplate.query("SELECT * FROM push_subscriptions WHERE id = ?", ROW_MAPPER, id);
    return results.stream().findFirst();
  }

  public int deleteByEndpointAndUserId(String endpoint, String userId) {
    return jdbcTemplate.update(
        "DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?", endpoint, userId);
  }

  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM push_subscriptions WHERE user_id = ?", userId);
  }

  public int deleteByIdAndUserId(String id, String userId) {
    return jdbcTemplate.update(
        "DELETE FROM push_subscriptions WHERE id = ? AND user_id = ?", id, userId);
  }

  public void updateSuccess(String id, Instant now) {
    jdbcTemplate.update(
        "UPDATE push_subscriptions SET last_success_at = ?, failure_count = 0 WHERE id = ?",
        Timestamps.format(now),
        id);
  }

  public void incrementFailure(String id) {
    jdbcTemplate.update(
        "UPDATE push_subscriptions SET failure_count = failure_count + 1 WHERE id = ?", id);
  }

  public void disable(String id, Instant now) {
    jdbcTemplate.update(
        "UPDATE push_subscriptions SET disabled_at = ?, failure_count = failure_count + 1 WHERE id = ?",
        Timestamps.format(now),
        id);
  }
}
