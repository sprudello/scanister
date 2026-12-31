package ch.sprudello.scanister.account;

import ch.sprudello.scanister.achievement.AchievementRepository;
import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.ChallengeRepository;
import ch.sprudello.scanister.auth.PasskeyRepository;
import ch.sprudello.scanister.auth.RecoveryTokenRepository;
import ch.sprudello.scanister.auth.SessionRepository;
import ch.sprudello.scanister.auth.UserRepository;
import ch.sprudello.scanister.catalog.CanonicalResolver;
import ch.sprudello.scanister.collection.FindRepository;
import ch.sprudello.scanister.collection.WishlistRepository;
import ch.sprudello.scanister.feed.FeedService;
import ch.sprudello.scanister.photos.PhotoRepository;
import ch.sprudello.scanister.photos.PhotoService;
import ch.sprudello.scanister.push.NotificationPreferencesRepository;
import ch.sprudello.scanister.push.PushSubscriptionRepository;
import ch.sprudello.scanister.sync.MutationRepository;
import ch.sprudello.scanister.sync.SyncChangeRecorder;
import ch.sprudello.scanister.wrapped.WrappedRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Shared account deletion (E9-S1, ADR-014) used by self-delete ({@code DELETE /api/account}) and
 * admin delete ({@code DELETE /api/admin/users/{id}}). Keeps discoverer finds (earliest find with a
 * photo per active canonical cluster) with their title photo, removes every other find and extra
 * photo, deletes sessions/passkeys/push/wishlist/achievements/preferences/Wrapped snapshots, and
 * anonymises the user row to "Former member". Points, rarity and ranking are computed read-time, so
 * they recompute automatically once the user is inactive.
 */
@Service
public class AccountDeletionService {

  private static final Logger log = LoggerFactory.getLogger(AccountDeletionService.class);

  private final UserRepository userRepository;
  private final SessionRepository sessionRepository;
  private final PasskeyRepository passkeyRepository;
  private final WishlistRepository wishlistRepository;
  private final AchievementRepository achievementRepository;
  private final AchievementService achievementService;
  private final FeedService feedService;
  private final FindRepository findRepository;
  private final PhotoRepository photoRepository;
  private final PhotoService photoService;
  private final CanonicalResolver canonicalResolver;
  private final PushSubscriptionRepository pushSubscriptionRepository;
  private final NotificationPreferencesRepository notificationPreferencesRepository;
  private final WrappedRepository wrappedRepository;
  private final MutationRepository mutationRepository;
  private final RecoveryTokenRepository recoveryTokenRepository;
  private final ChallengeRepository challengeRepository;
  private final SyncChangeRecorder changeRecorder;
  private final Clock clock;

  public AccountDeletionService(
      UserRepository userRepository,
      SessionRepository sessionRepository,
      PasskeyRepository passkeyRepository,
      WishlistRepository wishlistRepository,
      AchievementRepository achievementRepository,
      AchievementService achievementService,
      FeedService feedService,
      FindRepository findRepository,
      PhotoRepository photoRepository,
      PhotoService photoService,
      CanonicalResolver canonicalResolver,
      PushSubscriptionRepository pushSubscriptionRepository,
      NotificationPreferencesRepository notificationPreferencesRepository,
      WrappedRepository wrappedRepository,
      MutationRepository mutationRepository,
      RecoveryTokenRepository recoveryTokenRepository,
      ChallengeRepository challengeRepository,
      SyncChangeRecorder changeRecorder,
      Clock clock) {
    this.userRepository = userRepository;
    this.sessionRepository = sessionRepository;
    this.passkeyRepository = passkeyRepository;
    this.wishlistRepository = wishlistRepository;
    this.achievementRepository = achievementRepository;
    this.achievementService = achievementService;
    this.feedService = feedService;
    this.findRepository = findRepository;
    this.photoRepository = photoRepository;
    this.photoService = photoService;
    this.canonicalResolver = canonicalResolver;
    this.pushSubscriptionRepository = pushSubscriptionRepository;
    this.notificationPreferencesRepository = notificationPreferencesRepository;
    this.wrappedRepository = wrappedRepository;
    this.mutationRepository = mutationRepository;
    this.recoveryTokenRepository = recoveryTokenRepository;
    this.challengeRepository = challengeRepository;
    this.changeRecorder = changeRecorder;
    this.clock = clock;
  }

  /**
   * Deletes the account of {@code userId} in one transaction. Throws 404 when the user is unknown
   * or already deleted, and 409 {@code LAST_ADMIN} when the target is the last active admin.
   */
  @Transactional
  public void deleteUser(String userId) {
    UserRepository.UserRecord target =
        userRepository
            .findById(userId)
            .filter(user -> user.deletedAt() == null)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

    boolean currentlyActiveAdmin =
        "ADMIN".equals(target.role()) && target.disabledAt() == null && target.deletedAt() == null;
    if (currentlyActiveAdmin && userRepository.countActiveAdmins() <= 1) {
      throw new ApiException(
          HttpStatus.CONFLICT, "LAST_ADMIN", "Cannot demote or disable the last active admin");
    }

    feedService.beforeMutation();
    Instant now = clock.instant();

    List<FindRepository.FindRecord> userFinds = findRepository.findAllByUserId(userId);

    // Group the user's finds by canonical cluster; keep only the discoverer find of each cluster
    // (earliest find with a photo across the whole cluster, ordered effective_found_at,
    // received_at, id). Every other find of the user is removed.
    Map<String, List<String>> clustersByCanonical = new LinkedHashMap<>();
    for (FindRepository.FindRecord find : userFinds) {
      String canonicalId = canonicalResolver.resolveCanonicalId(find.editionId());
      clustersByCanonical.computeIfAbsent(canonicalId, k -> new ArrayList<>());
      List<String> clusterIds = canonicalResolver.clusterIds(find.editionId());
      for (String clusterId : clusterIds) {
        if (!clustersByCanonical.get(canonicalId).contains(clusterId)) {
          clustersByCanonical.get(canonicalId).add(clusterId);
        }
      }
    }

    Set<String> keptFindIds = new LinkedHashSet<>();
    Set<String> keptPhotoIds = new LinkedHashSet<>();
    for (List<String> clusterIds : clustersByCanonical.values()) {
      List<FindRepository.FindRecord> clusterFinds =
          findRepository.findByEditionIdsOrdered(clusterIds);
      for (FindRepository.FindRecord find : clusterFinds) {
        if (find.photoId() != null) {
          if (find.userId().equals(userId)) {
            keptFindIds.add(find.id());
            keptPhotoIds.add(find.photoId());
          }
          break;
        }
      }
    }

    // Remove non-discoverer finds first (photos may reference finds via find_id), recording
    // sync changes for them and their editions.
    Set<String> deletedEditionIds = new LinkedHashSet<>();
    for (FindRepository.FindRecord find : userFinds) {
      if (keptFindIds.contains(find.id())) {
        continue;
      }
      photoRepository.clearFindLink(find.id());
      findRepository.deleteById(find.id());
      changeRecorder.recordFind(find.id());
      deletedEditionIds.add(find.editionId());
      deletedEditionIds.add(canonicalResolver.resolveCanonicalId(find.editionId()));
    }
    for (String editionId : deletedEditionIds) {
      changeRecorder.recordEdition(editionId);
    }

    // Kept discoverer finds keep attribution/effective time/title photo, but their place
    // text/country are personal data and are cleared.
    for (FindRepository.FindRecord find : userFinds) {
      if (keptFindIds.contains(find.id())) {
        findRepository.clearPlace(find.id());
      }
    }

    // Extra photos: every photo uploaded by the user except the kept discoverer title photos.
    // Delete only the DB rows in the transaction; files are removed after commit so a rollback
    // never deletes files whose rows still exist.
    List<PhotoRepository.PhotoRecord> removedPhotos = new ArrayList<>();
    for (PhotoRepository.PhotoRecord photo : photoRepository.findByUserId(userId)) {
      if (keptPhotoIds.contains(photo.id())) {
        continue;
      }
      photoRepository.deleteById(photo.id());
      removedPhotos.add(photo);
    }

    // Recompute title photos for every touched cluster from the remaining finds: the discoverer
    // find's photo becomes the title photo (kept discoverer finds keep theirs).
    for (List<String> clusterIds : clustersByCanonical.values()) {
      List<FindRepository.FindRecord> remaining =
          findRepository.findByEditionIdsOrdered(clusterIds);
      String titlePhotoId = null;
      for (FindRepository.FindRecord find : remaining) {
        if (find.photoId() != null) {
          titlePhotoId = find.photoId();
          break;
        }
      }
      findRepository.clearTitlePhotosForEditionIds(clusterIds);
      if (titlePhotoId != null) {
        photoRepository
            .findById(titlePhotoId)
            .filter(photo -> photo.deletedAt() == null)
            .ifPresent(photo -> findRepository.setTitlePhoto(photo.id()));
      }
    }

    sessionRepository.deleteByUserId(userId);
    passkeyRepository.deleteByUserId(userId);
    pushSubscriptionRepository.deleteByUserId(userId);
    wishlistRepository.deleteByUserId(userId);
    achievementRepository.deleteByUserId(userId);
    notificationPreferencesRepository.deleteByUserId(userId);
    wrappedRepository.deleteByUserId(userId);
    mutationRepository.deleteByUserId(userId);
    recoveryTokenRepository.deleteByUserId(userId);
    challengeRepository.deleteByUserId(userId);

    // Anonymise last: records the USER change and EDITION changes for the kept discoverer finds.
    userRepository.anonymizeDeleted(userId, now);
    // Also record the canonical edition for kept finds on merged aliases, so other clients'
    // sync deltas refresh the canonical cluster state (owner count/discoverer/points/places).
    Set<String> keptEditionIds = new LinkedHashSet<>();
    for (FindRepository.FindRecord find : userFinds) {
      if (keptFindIds.contains(find.id())) {
        keptEditionIds.add(find.editionId());
        keptEditionIds.add(canonicalResolver.resolveCanonicalId(find.editionId()));
      }
    }
    for (String editionId : keptEditionIds) {
      changeRecorder.recordEdition(editionId);
    }
    feedService.anonymizeActor(userId);

    achievementService.evaluateAfterMutation();
    feedService.afterMutation();

    schedulePhotoFileDeletion(removedPhotos);
  }

  /**
   * Deletes removed photo files after the transaction commits (best effort, class-only logging).
   */
  private void schedulePhotoFileDeletion(List<PhotoRepository.PhotoRecord> removedPhotos) {
    if (removedPhotos.isEmpty()) {
      return;
    }
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              deletePhotoFiles(removedPhotos);
            }
          });
    } else {
      deletePhotoFiles(removedPhotos);
    }
  }

  private void deletePhotoFiles(List<PhotoRepository.PhotoRecord> removedPhotos) {
    for (PhotoRepository.PhotoRecord photo : removedPhotos) {
      try {
        photoService.discardUploadedFiles(photo);
      } catch (Exception e) {
        log.warn("Failed to delete photo files after account deletion: {}", e.getClass().getName());
      }
    }
  }
}
