package ch.sprudello.scanister.achievement;

import ch.sprudello.scanister.achievement.rules.GroupSnapshot;
import ch.sprudello.scanister.achievement.rules.GroupSnapshotLoader;
import ch.sprudello.scanister.achievement.rules.RuleContext;
import ch.sprudello.scanister.achievement.rules.RuleEngine;
import ch.sprudello.scanister.achievement.rules.RuleProgress;
import ch.sprudello.scanister.auth.Timestamps;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.datasource.DataSourceUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class AchievementService {

  private static final Logger LOG = LoggerFactory.getLogger(AchievementService.class);

  private static final Object EVALUATION_SCHEDULED_KEY =
      "scanister.achievement.evaluationScheduled";

  private final AchievementRepository repository;
  private final RuleEngine ruleEngine;
  private final GroupSnapshotLoader snapshotLoader;
  private final DataSource dataSource;
  private final Clock clock;
  private final ZoneId groupTimeZone;
  private final List<AchievementEarnedHook> hooks;
  private final PlatformTransactionManager transactionManager;

  public AchievementService(
      AchievementRepository repository,
      RuleEngine ruleEngine,
      GroupSnapshotLoader snapshotLoader,
      DataSource dataSource,
      Clock clock,
      ZoneId groupTimeZone,
      List<AchievementEarnedHook> hooks,
      PlatformTransactionManager transactionManager) {
    this.repository = repository;
    this.ruleEngine = ruleEngine;
    this.snapshotLoader = snapshotLoader;
    this.dataSource = dataSource;
    this.clock = clock;
    this.groupTimeZone = groupTimeZone;
    this.hooks = hooks == null ? List.of() : List.copyOf(hooks);
    this.transactionManager = transactionManager;
  }

  @Transactional
  public List<EarnedAchievement> evaluateUser(String userId) {
    return doEvaluateUser(userId);
  }

  @Transactional
  public List<EarnedAchievement> evaluateAllActiveUsers() {
    return doEvaluateAllActiveUsers();
  }

  @Transactional
  public void evaluateAfterMutation() {
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      if (TransactionSynchronizationManager.hasResource(EVALUATION_SCHEDULED_KEY)) {
        return;
      }
      TransactionSynchronizationManager.bindResource(EVALUATION_SCHEDULED_KEY, Boolean.TRUE);
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void beforeCommit(boolean readOnly) {
              if (!readOnly) {
                runEvaluationAfterMutationInSavepoint();
              }
            }

            @Override
            public void afterCompletion(int status) {
              TransactionSynchronizationManager.unbindResourceIfPossible(EVALUATION_SCHEDULED_KEY);
            }
          });
      return;
    }
    new TransactionTemplate(transactionManager)
        .executeWithoutResult(status -> runEvaluationAfterMutationInSavepoint());
  }

  private void runEvaluationAfterMutationInSavepoint() {
    Connection connection = null;
    Savepoint savepoint = null;
    try {
      connection = DataSourceUtils.getConnection(dataSource);
      savepoint = connection.setSavepoint();
      doEvaluateAllActiveUsers();
      connection.releaseSavepoint(savepoint);
    } catch (RuntimeException | SQLException e) {
      rollbackQuietly(connection, savepoint);
      LOG.warn("Achievement evaluation after mutation failed: {}", e.getClass().getName());
    } finally {
      if (connection != null) {
        DataSourceUtils.releaseConnection(connection, dataSource);
      }
    }
  }

  @Transactional
  public List<Map<String, Object>> listAll(String userId) {
    return loadDtoList(userId);
  }

  @Transactional
  public Map<String, Object> me(String userId) {
    List<Map<String, Object>> achievements = loadDtoList(userId);
    int earnedCount = 0;
    for (Map<String, Object> achievement : achievements) {
      if (Boolean.TRUE.equals(achievement.get("earned"))) {
        earnedCount++;
      }
    }
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("earnedCount", earnedCount);
    result.put("totalCount", achievements.size());
    result.put("achievements", achievements);
    return result;
  }

  private List<Map<String, Object>> loadDtoList(String userId) {
    List<AchievementDefinition> defs = repository.findActive();
    GroupSnapshot snapshot;
    try {
      snapshot = snapshotLoader.load();
    } catch (RuntimeException e) {
      LOG.warn("Achievement snapshot load for display failed: {}", e.getClass().getName());
      return buildDtoList(userId, defs, null, repository.findEarnedByUser(userId));
    }
    evaluateUserSafely(userId, defs, snapshot);
    return buildDtoList(userId, defs, snapshot, repository.findEarnedByUser(userId));
  }

  private void evaluateUserSafely(
      String userId, List<AchievementDefinition> defs, GroupSnapshot snapshot) {
    if (!isActiveMember(snapshot, userId)) {
      return;
    }
    Connection connection = null;
    Savepoint savepoint = null;
    try {
      connection = DataSourceUtils.getConnection(dataSource);
      savepoint = connection.setSavepoint();
      evaluateWithSnapshot(userId, defs, snapshot);
      connection.releaseSavepoint(savepoint);
    } catch (RuntimeException | SQLException e) {
      rollbackQuietly(connection, savepoint);
      LOG.warn("Achievement evaluation for read failed: {}", e.getClass().getName());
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
    } catch (SQLException rollbackException) {
      LOG.warn(
          "Achievement evaluation savepoint rollback failed: {}",
          rollbackException.getClass().getName());
    }
  }

  private List<EarnedAchievement> doEvaluateUser(String userId) {
    List<AchievementDefinition> defs = repository.findActive();
    GroupSnapshot snapshot = snapshotLoader.load();
    if (!isActiveMember(snapshot, userId)) {
      return List.of();
    }
    return evaluateWithSnapshot(userId, defs, snapshot);
  }

  private boolean isActiveMember(GroupSnapshot snapshot, String userId) {
    GroupSnapshot.Member member = snapshot.membersById().get(userId);
    return member != null && member.active();
  }

  private List<EarnedAchievement> doEvaluateAllActiveUsers() {
    List<AchievementDefinition> defs = repository.findActive();
    GroupSnapshot snapshot = snapshotLoader.load();
    Map<String, Set<String>> earnedByUser = repository.findEarnedCodesByAllUsers();
    List<EarnedAchievement> allNewly = new ArrayList<>();
    for (GroupSnapshot.Member member : snapshot.activeMembers()) {
      allNewly.addAll(
          evaluateWithSnapshot(
              member.id(), defs, snapshot, earnedByUser.getOrDefault(member.id(), Set.of())));
    }
    return allNewly;
  }

  private List<EarnedAchievement> evaluateWithSnapshot(
      String userId, List<AchievementDefinition> defs, GroupSnapshot snapshot) {
    return evaluateWithSnapshot(
        userId, defs, snapshot, repository.findEarnedByUser(userId).keySet());
  }

  private List<EarnedAchievement> evaluateWithSnapshot(
      String userId,
      List<AchievementDefinition> defs,
      GroupSnapshot snapshot,
      Set<String> earnedCodes) {
    RuleContext context = new RuleContext(snapshot, userId, clock.instant(), groupTimeZone);
    List<EarnedAchievement> newly = new ArrayList<>();
    for (AchievementDefinition def : defs) {
      if (earnedCodes.contains(def.code())) {
        continue;
      }
      boolean isEarned;
      try {
        isEarned = ruleEngine.isEarned(def, context);
      } catch (RuntimeException e) {
        LOG.warn(
            "Achievement rule evaluation failed for {}: {}",
            logIdentifier(def),
            e.getClass().getName());
        continue;
      }
      if (!isEarned) {
        continue;
      }
      if (repository.insertEarnedIfAbsent(userId, def.code(), clock.instant())) {
        newly.add(new EarnedAchievement(def.code(), def.name(), def.tier()));
      }
    }
    if (!newly.isEmpty()) {
      List<EarnedAchievement> newlyCopy = List.copyOf(newly);
      for (AchievementEarnedHook hook : hooks) {
        hook.onAchievementsEarned(userId, newlyCopy);
      }
    }
    return newly;
  }

  private List<Map<String, Object>> buildDtoList(
      String userId,
      List<AchievementDefinition> defs,
      GroupSnapshot snapshot,
      Map<String, Instant> earned) {
    RuleContext context =
        snapshot == null ? null : new RuleContext(snapshot, userId, clock.instant(), groupTimeZone);
    List<Map<String, Object>> result = new ArrayList<>();
    for (AchievementDefinition def : defs) {
      result.add(buildDto(def, earned.get(def.code()), context));
    }
    return result;
  }

  private String logIdentifier(AchievementDefinition def) {
    return def.secret() ? "a secret achievement" : def.code();
  }

  private Map<String, Object> buildDto(
      AchievementDefinition def, Instant earnedAt, RuleContext context) {
    Map<String, Object> dto = new LinkedHashMap<>();
    boolean isEarned = earnedAt != null;
    if (def.secret() && !isEarned) {
      dto.put("code", null);
      dto.put("name", null);
      dto.put("description", null);
      dto.put("icon", null);
      dto.put("tier", null);
      dto.put("secret", true);
      dto.put("ruleType", null);
      dto.put("sortOrder", null);
      dto.put("earned", false);
      dto.put("earnedAt", null);
      dto.put("locked", true);
      dto.put("progress", null);
      return dto;
    }
    dto.put("code", def.code());
    dto.put("name", def.name());
    dto.put("description", def.description());
    dto.put("icon", def.icon());
    dto.put("tier", def.tier());
    dto.put("secret", def.secret());
    dto.put("ruleType", def.ruleType());
    dto.put("sortOrder", def.sortOrder());
    dto.put("earned", isEarned);
    dto.put("earnedAt", isEarned ? Timestamps.format(earnedAt) : null);
    dto.put("locked", false);
    dto.put("progress", progressDto(def, isEarned, context));
    return dto;
  }

  private Map<String, Object> progressDto(
      AchievementDefinition def, boolean isEarned, RuleContext context) {
    if (isEarned || context == null || def.secret()) {
      return null;
    }
    RuleProgress progress;
    try {
      progress = ruleEngine.progress(def, context);
    } catch (RuntimeException e) {
      LOG.warn(
          "Achievement progress evaluation failed for {}: {}",
          logIdentifier(def),
          e.getClass().getName());
      return null;
    }
    if (progress == null || progress.target() <= 0) {
      return null;
    }
    Map<String, Object> progressDto = new LinkedHashMap<>();
    progressDto.put("current", progress.current());
    progressDto.put("target", progress.target());
    return progressDto;
  }
}
