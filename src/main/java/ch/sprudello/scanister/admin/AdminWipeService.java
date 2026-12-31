package ch.sprudello.scanister.admin;

import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.photos.PhotoRepository;
import ch.sprudello.scanister.photos.PhotoService;
import java.time.Clock;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Admin wipe of all catalogue/content/activity data (E9-S3). User accounts and sign-in data, push
 * subscriptions, notification preferences and system/reference data are preserved. Photo files are
 * deleted only after the transaction commits, so a rollback never removes files whose rows still
 * exist.
 */
@Service
public class AdminWipeService {

  private static final Logger log = LoggerFactory.getLogger(AdminWipeService.class);

  private final JdbcTemplate jdbcTemplate;
  private final PhotoRepository photoRepository;
  private final PhotoService photoService;
  private final Clock clock;

  public AdminWipeService(
      JdbcTemplate jdbcTemplate,
      PhotoRepository photoRepository,
      PhotoService photoService,
      Clock clock) {
    this.jdbcTemplate = jdbcTemplate;
    this.photoRepository = photoRepository;
    this.photoService = photoService;
    this.clock = clock;
  }

  @Transactional
  public void wipe(String actorUserId) {
    String now = Timestamps.format(clock.instant());

    List<PhotoRepository.PhotoRecord> photos = photoRepository.findAll();

    // FK-safe child-first order.
    jdbcTemplate.update("DELETE FROM feed_events");
    // feed_events has no AUTOINCREMENT, so its rowids restart at 1 after the delete.
    // Reset only the dispatch bookkeeping (category flags are preserved) so a kept
    // last_notified_rowid watermark cannot hide all new events forever.
    jdbcTemplate.update(
        "UPDATE notification_preferences SET last_notified_at = NULL, last_notified_rowid = NULL");
    jdbcTemplate.update("DELETE FROM wrapped_snapshots");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM edition_standard_migration_report");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM client_mutations");

    // Sync fence: with all old rows deleted, AUTOINCREMENT still hands out seqs above the
    // previous high-water mark. A dummy row consumes oldHigh + 1 and the real fence row
    // gets oldHigh + 2, so every old cursor (<= oldHigh) is older than minSeq - 1 and
    // receives a fullReset snapshot. Deleting the dummy leaves exactly one fence row.
    jdbcTemplate.update(
        "INSERT INTO sync_changes (entity_type, entity_id, changed_at) VALUES ('USER', ?, ?)",
        actorUserId,
        now);
    jdbcTemplate.update(
        "INSERT INTO sync_changes (entity_type, entity_id, changed_at) VALUES ('USER', ?, ?)",
        actorUserId,
        now);
    jdbcTemplate.update("DELETE FROM sync_changes WHERE seq < (SELECT MAX(seq) FROM sync_changes)");

    schedulePhotoFileDeletion(photos);
  }

  private void schedulePhotoFileDeletion(List<PhotoRepository.PhotoRecord> photos) {
    if (photos.isEmpty()) {
      return;
    }
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              deletePhotoFiles(photos);
            }
          });
    } else {
      deletePhotoFiles(photos);
    }
  }

  private void deletePhotoFiles(List<PhotoRepository.PhotoRecord> photos) {
    for (PhotoRepository.PhotoRecord photo : photos) {
      try {
        photoService.discardUploadedFiles(photo);
      } catch (Exception e) {
        log.warn("Failed to delete photo files after admin wipe: {}", e.getClass().getName());
      }
    }
  }
}
