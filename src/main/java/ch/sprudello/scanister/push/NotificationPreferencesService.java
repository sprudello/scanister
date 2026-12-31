package ch.sprudello.scanister.push;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotificationPreferencesService {

  private final NotificationPreferencesRepository repository;

  public NotificationPreferencesService(NotificationPreferencesRepository repository) {
    this.repository = repository;
  }

  /** Current preferences, or all-off defaults when no row exists (no row is created). */
  @Transactional(readOnly = true)
  public NotificationPreferences get(String userId) {
    return repository
        .findByUserId(userId)
        .map(NotificationPreferencesRepository.StoredPreferences::preferences)
        .orElseGet(NotificationPreferences::defaults);
  }

  /**
   * Apply a partial update (null means "leave unchanged") and return the updated preferences. An
   * all-null update is a no-op: no row is created or modified.
   */
  @Transactional
  public NotificationPreferences update(
      String userId, Boolean discoveries, Boolean finds, Boolean achievements, Boolean ranking) {
    if (discoveries == null && finds == null && achievements == null && ranking == null) {
      return get(userId);
    }
    repository.upsertPartial(userId, discoveries, finds, achievements, ranking);
    return repository
        .findByUserId(userId)
        .map(NotificationPreferencesRepository.StoredPreferences::preferences)
        .orElseGet(NotificationPreferences::defaults);
  }
}
