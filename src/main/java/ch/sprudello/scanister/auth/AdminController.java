package ch.sprudello.scanister.auth;

import ch.sprudello.scanister.achievement.AchievementRepository;
import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.collection.WishlistRepository;
import ch.sprudello.scanister.feed.FeedService;
import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/users")
public class AdminController {

  private final UserRepository userRepository;
  private final SessionRepository sessionRepository;
  private final PasskeyRepository passkeyRepository;
  private final InviteRepository inviteRepository;
  private final InviteService inviteService;
  private final RecoveryTokenService recoveryTokenService;
  private final WishlistRepository wishlistRepository;
  private final Clock clock;
  private final AchievementService achievementService;
  private final AchievementRepository achievementRepository;
  private final FeedService feedService;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public AdminController(
      UserRepository userRepository,
      SessionRepository sessionRepository,
      PasskeyRepository passkeyRepository,
      InviteRepository inviteRepository,
      InviteService inviteService,
      RecoveryTokenService recoveryTokenService,
      WishlistRepository wishlistRepository,
      Clock clock,
      AchievementService achievementService,
      AchievementRepository achievementRepository,
      FeedService feedService) {
    this.userRepository = userRepository;
    this.sessionRepository = sessionRepository;
    this.passkeyRepository = passkeyRepository;
    this.inviteRepository = inviteRepository;
    this.inviteService = inviteService;
    this.recoveryTokenService = recoveryTokenService;
    this.wishlistRepository = wishlistRepository;
    this.clock = clock;
    this.achievementService = achievementService;
    this.achievementRepository = achievementRepository;
    this.feedService = feedService;
  }

  @GetMapping({"", "/"})
  public ResponseEntity<List<Map<String, Object>>> listUsers(HttpServletRequest request) {
    AuthContext.requireAdmin(request);
    List<UserRepository.UserRecord> users = userRepository.findAll();
    List<Map<String, Object>> body = users.stream().map(this::userMap).toList();
    return ResponseEntity.ok(body);
  }

  @GetMapping("/invites")
  public ResponseEntity<List<Map<String, Object>>> listInvites(HttpServletRequest request) {
    AuthContext.requireAdmin(request);
    Instant now = clock.instant();
    List<InviteRepository.InviteRecord> invites = inviteRepository.findAll();
    List<Map<String, Object>> body =
        invites.stream().map(invite -> inviteMap(invite, now)).toList();
    return ResponseEntity.ok(body);
  }

  @PostMapping("/invites")
  public ResponseEntity<Map<String, Object>> createInvite(HttpServletRequest request) {
    AuthUser admin = AuthContext.requireAdmin(request);
    InviteService.CreatedInvite created =
        inviteService.create(admin.id(), inviteService.baseUrl(request));

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("id", created.id());
    body.put("token", created.token());
    body.put("url", created.url());
    body.put("expiresAt", Timestamps.format(created.expiresAt()));
    return ResponseEntity.ok(body);
  }

  @DeleteMapping("/{id}/invite")
  public ResponseEntity<Void> revokeInvite(@PathVariable String id, HttpServletRequest request) {
    AuthContext.requireAdmin(request);
    Instant now = clock.instant();
    int revoked = inviteRepository.revoke(id, now);
    if (revoked == 0) {
      throw new ApiException(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND", "Invite not found");
    }
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/{id}/recovery")
  public ResponseEntity<Map<String, Object>> createRecovery(
      @PathVariable String id, HttpServletRequest request) {
    AuthUser admin = AuthContext.requireAdmin(request);
    UserRepository.UserRecord target =
        userRepository
            .findById(id)
            .filter(user -> user.deletedAt() == null)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

    if (target.disabledAt() != null) {
      throw new ApiException(
          HttpStatus.CONFLICT,
          "USER_DISABLED",
          "Re-enable the user before creating a recovery link");
    }

    String baseUrl = inviteService.baseUrl(request);
    RecoveryTokenService.CreatedToken created =
        recoveryTokenService.create(target.id(), admin.id(), baseUrl);

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("token", created.token());
    body.put("url", created.url());
    body.put("expiresAt", Timestamps.format(created.expiresAt()));
    return ResponseEntity.ok(body);
  }

  @PutMapping("/{id}")
  @Transactional
  public ResponseEntity<Map<String, Object>> updateUser(
      @PathVariable String id,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser admin = AuthContext.requireAdmin(request);
    Map<String, Object> body = parseBody(rawBody);

    String role = getString(body, "role");
    if (role != null && !"ADMIN".equals(role) && !"MEMBER".equals(role)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid role");
    }

    Object disabledValue = body.get("disabled");
    Boolean disabled = null;
    if (disabledValue != null) {
      if (!(disabledValue instanceof Boolean b)) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid disabled value");
      }
      disabled = b;
    }

    UserRepository.UserRecord target =
        userRepository
            .findById(id)
            .filter(user -> user.deletedAt() == null)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

    if (target.id().equals(admin.id())) {
      throw new ApiException(
          HttpStatus.FORBIDDEN, "CANNOT_MODIFY_SELF", "You cannot modify your own account here");
    }

    boolean currentlyActiveAdmin =
        "ADMIN".equals(target.role()) && target.disabledAt() == null && target.deletedAt() == null;

    if (currentlyActiveAdmin && userRepository.countActiveAdmins() <= 1) {
      boolean demotingOrDisabling = (disabled != null && disabled) || ("MEMBER".equals(role));
      if (demotingOrDisabling) {
        throw new ApiException(
            HttpStatus.CONFLICT, "LAST_ADMIN", "Cannot demote or disable the last active admin");
      }
    }

    feedService.beforeMutation();
    Instant now = clock.instant();
    if (role != null && !role.equals(target.role())) {
      userRepository.updateRole(id, role);
    }
    if (disabled != null) {
      if (disabled) {
        userRepository.setDisabledAt(id, now);
        sessionRepository.deleteByUserId(id);
      } else {
        userRepository.setDisabledAt(id, null);
      }
    }

    UserRepository.UserRecord updated =
        userRepository
            .findById(id)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));
    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    return ResponseEntity.ok(userMap(updated));
  }

  @DeleteMapping("/{id}")
  @Transactional
  public ResponseEntity<Void> deleteUser(@PathVariable String id, HttpServletRequest request) {
    AuthUser admin = AuthContext.requireAdmin(request);

    UserRepository.UserRecord target =
        userRepository
            .findById(id)
            .filter(user -> user.deletedAt() == null)
            .orElseThrow(
                () -> new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "User not found"));

    if (target.id().equals(admin.id())) {
      throw new ApiException(
          HttpStatus.FORBIDDEN, "CANNOT_MODIFY_SELF", "You cannot modify your own account here");
    }

    boolean currentlyActiveAdmin =
        "ADMIN".equals(target.role()) && target.disabledAt() == null && target.deletedAt() == null;
    if (currentlyActiveAdmin && userRepository.countActiveAdmins() <= 1) {
      throw new ApiException(
          HttpStatus.CONFLICT, "LAST_ADMIN", "Cannot demote or disable the last active admin");
    }

    feedService.beforeMutation();
    Instant now = clock.instant();
    userRepository.markDeleted(id, now);
    sessionRepository.deleteByUserId(id);
    passkeyRepository.deleteByUserId(id);
    wishlistRepository.deleteByUserId(id);
    achievementRepository.deleteByUserId(id);
    feedService.anonymizeActor(id);

    achievementService.evaluateAfterMutation();
    feedService.afterMutation();
    return ResponseEntity.noContent().build();
  }

  private Map<String, Object> userMap(UserRepository.UserRecord user) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", user.id());
    map.put("displayName", user.displayName());
    map.put("role", user.role());
    map.put("createdAt", Timestamps.format(user.createdAt()));
    map.put("disabledAt", user.disabledAt() != null ? Timestamps.format(user.disabledAt()) : null);
    map.put("deletedAt", user.deletedAt() != null ? Timestamps.format(user.deletedAt()) : null);
    return map;
  }

  private Map<String, Object> inviteMap(InviteRepository.InviteRecord invite, Instant now) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", invite.id());
    map.put("createdAt", Timestamps.format(invite.createdAt()));
    map.put("expiresAt", Timestamps.format(invite.expiresAt()));
    map.put("usedAt", invite.usedAt() != null ? Timestamps.format(invite.usedAt()) : null);
    map.put("revokedAt", invite.revokedAt() != null ? Timestamps.format(invite.revokedAt()) : null);

    String status;
    if (invite.usedAt() != null) {
      status = "USED";
    } else if (invite.revokedAt() != null) {
      status = "REVOKED";
    } else if (!invite.expiresAt().isAfter(now)) {
      status = "EXPIRED";
    } else {
      status = "PENDING";
    }
    map.put("status", status);

    return map;
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> parseBody(String raw) {
    if (raw == null || raw.isBlank()) {
      return Map.of();
    }
    try {
      Object parsed = objectConverter.getJsonMapper().readValue(raw, Object.class);
      if (parsed instanceof Map<?, ?> map) {
        return (Map<String, Object>) map;
      }
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body must be a JSON object");
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid JSON body");
    }
  }

  private String getString(Map<String, Object> body, String key) {
    Object value = body.get(key);
    return value instanceof String s ? s : null;
  }
}
