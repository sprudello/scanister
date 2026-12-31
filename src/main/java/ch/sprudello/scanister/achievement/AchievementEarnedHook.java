package ch.sprudello.scanister.achievement;

import java.util.List;

/**
 * Callback invoked when one or more achievements are newly earned for a user.
 *
 * <p>Contract for implementations:
 *
 * <ul>
 *   <li>Do plain database work through {@code JdbcTemplate}/JDBC that joins the caller's current
 *       transaction. Do <em>not</em> annotate the implementation (or its callback method) with
 *       {@code @Transactional}: a thrown exception from a participating {@code @Transactional}
 *       method marks the outer transaction rollback-only, which would roll back the core mutation
 *       instead of only the evaluation.
 *   <li>Do not perform external side effects (no HTTP calls, push notifications, file writes, or
 *       other I/O outside the database).
 *   <li>Hook invocation happens inside the evaluation savepoint. A failure therefore rolls back the
 *       evaluation part (the earned rows and the hook's database writes) while the core mutation
 *       commits; the next mutation or read retries the evaluation.
 * </ul>
 */
public interface AchievementEarnedHook {
  void onAchievementsEarned(String userId, List<EarnedAchievement> newlyEarned);
}
