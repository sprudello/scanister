package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.auth.Timestamps;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Idempotency store for client mutations: one row per (user, clientMutationId) holding the JSON of
 * the original result so replays return the stored outcome without re-applying anything.
 */
@Repository
public class MutationRepository {

  private final JdbcTemplate jdbcTemplate;

  public MutationRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** Stored result JSON for a previously applied mutation, or empty when never seen. */
  public Optional<String> findResultJson(String userId, String clientMutationId) {
    List<String> results =
        jdbcTemplate.query(
            "SELECT result_json FROM client_mutations WHERE user_id = ? AND client_mutation_id = ?",
            (rs, rowNum) -> rs.getString("result_json"),
            userId,
            clientMutationId);
    return results.stream().findFirst();
  }

  /** Deletes all stored mutation results for a user (account deletion; result_json is personal). */
  public void deleteByUserId(String userId) {
    jdbcTemplate.update("DELETE FROM client_mutations WHERE user_id = ?", userId);
  }

  /** Records the result of a newly applied mutation. */
  public void insertResult(
      String userId, String clientMutationId, String resultJson, Instant createdAt) {
    jdbcTemplate.update(
        "INSERT INTO client_mutations (user_id, client_mutation_id, result_json, created_at)"
            + " VALUES (?, ?, ?, ?)",
        userId,
        clientMutationId,
        resultJson,
        Timestamps.format(createdAt));
  }
}
