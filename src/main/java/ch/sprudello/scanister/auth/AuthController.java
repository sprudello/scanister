package ch.sprudello.scanister.auth;

import ch.sprudello.scanister.achievement.AchievementService;
import ch.sprudello.scanister.feed.FeedService;
import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

  private static final long CHALLENGE_TTL_SECONDS = 300L;
  private static final String DEFAULT_PASSKEY_LABEL = "Passkey";

  private final UserRepository userRepository;
  private final PasskeyRepository passkeyRepository;
  private final ChallengeRepository challengeRepository;
  private final SessionService sessionService;
  private final WebAuthnService webAuthnService;
  private final RateLimiter rateLimiter;
  private final InviteRepository inviteRepository;
  private final ClientIpResolver clientIpResolver;
  private final AuthProperties authProperties;
  private final Clock clock;
  private final AchievementService achievementService;
  private final FeedService feedService;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public AuthController(
      UserRepository userRepository,
      PasskeyRepository passkeyRepository,
      ChallengeRepository challengeRepository,
      SessionService sessionService,
      WebAuthnService webAuthnService,
      RateLimiter rateLimiter,
      InviteRepository inviteRepository,
      ClientIpResolver clientIpResolver,
      AuthProperties authProperties,
      Clock clock,
      AchievementService achievementService,
      FeedService feedService) {
    this.userRepository = userRepository;
    this.passkeyRepository = passkeyRepository;
    this.challengeRepository = challengeRepository;
    this.sessionService = sessionService;
    this.webAuthnService = webAuthnService;
    this.rateLimiter = rateLimiter;
    this.inviteRepository = inviteRepository;
    this.clientIpResolver = clientIpResolver;
    this.authProperties = authProperties;
    this.clock = clock;
    this.achievementService = achievementService;
    this.feedService = feedService;
  }

  @GetMapping("/status")
  public ResponseEntity<Map<String, Object>> status(HttpServletRequest request) {
    String token = sessionService.tokenFromRequest(request);
    AuthUser user = null;
    if (token != null) {
      Optional<AuthUser> validated = sessionService.validate(token);
      if (validated.isPresent()) {
        user = validated.get();
      }
    }

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("authenticated", user != null);
    body.put("setupRequired", userRepository.countAll() == 0);
    body.put("user", user == null ? null : userMap(user));
    return ResponseEntity.ok(body);
  }

  @PostMapping("/setup")
  public ResponseEntity<String> setup(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    Map<String, Object> body = parseBody(rawBody);
    String displayName = requireDisplayName(getString(body, "displayName"));

    if (userRepository.countAll() != 0) {
      throw new ApiException(HttpStatus.CONFLICT, "SETUP_COMPLETE", "Setup is already complete");
    }

    String key = rateLimitKey(request);
    checkRateLimit(key);

    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);
    WebAuthnService.OptionsPayload payload =
        webAuthnService.registrationOptions(
            settings, webAuthnService.newUserHandle(), displayName, List.of());

    Instant now = clock.instant();
    challengeRepository.insert(
        new ChallengeRepository.ChallengeRecord(
            UUID.randomUUID().toString(),
            null,
            null,
            null,
            Crypto.sha256Hex(payload.challenge()),
            "REGISTRATION",
            null,
            0,
            now,
            now.plusSeconds(CHALLENGE_TTL_SECONDS)));

    return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(payload.jsonBody());
  }

  @PostMapping("/passkeys/options")
  public ResponseEntity<String> passkeyOptions(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    Map<String, Object> body = parseBody(rawBody);
    String purpose = getString(body, "purpose");
    if (purpose == null || purpose.isBlank()) {
      purpose = "authentication";
    }

    // Throttle challenge issuance regardless of purpose; this only limits high-volume abuse.
    checkOptionsRateLimit(request);

    if ("registration".equals(purpose)) {
      AuthUser current = AuthContext.current(request);
      WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);

      String key = rateLimitKey(request);
      checkRateLimit(key);

      if (current != null) {
        WebAuthnService.OptionsPayload payload =
            webAuthnService.registrationOptions(
                settings,
                webAuthnService.userHandleFor(current.id()),
                current.displayName(),
                passkeyRepository.findByUserId(current.id()));
        insertChallenge(payload.challenge(), "REGISTRATION", current.id());
        return optionsResponse(payload);
      }

      if (userRepository.countAll() == 0) {
        String displayName = requireDisplayName(getString(body, "displayName"));
        WebAuthnService.OptionsPayload payload =
            webAuthnService.registrationOptions(
                settings, webAuthnService.newUserHandle(), displayName, List.of());
        insertChallenge(payload.challenge(), "REGISTRATION", null);
        return optionsResponse(payload);
      }

      throw new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Authentication required");
    }

    if ("authentication".equals(purpose)) {
      String key = rateLimitKey(request);
      checkRateLimit(key);
      WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);
      WebAuthnService.OptionsPayload payload = webAuthnService.authenticationOptions(settings);
      insertChallenge(payload.challenge(), "AUTHENTICATION", null);
      return optionsResponse(payload);
    }

    throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid purpose");
  }

  @PostMapping("/passkeys/complete")
  @Transactional
  public ResponseEntity<Map<String, Object>> passkeyComplete(
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request,
      HttpServletResponse response) {
    Map<String, Object> body = parseBody(rawBody);
    Object credentialObject = body.get("credential");
    if (!(credentialObject instanceof Map<?, ?> credentialMap)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Missing credential");
    }
    String credentialJson = objectConverter.getJsonMapper().writeValueAsString(credentialMap);

    boolean registration;
    Object responseField = credentialMap.get("response");
    if (responseField instanceof Map<?, ?> responseObject) {
      if (responseObject.containsKey("attestationObject")) {
        registration = true;
      } else if (responseObject.containsKey("authenticatorData")) {
        registration = false;
      } else {
        throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid credential");
      }
    } else {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid credential");
    }

    String key = rateLimitKey(request);
    checkRateLimit(key);

    String challenge = webAuthnService.extractChallenge(credentialJson, registration);
    Instant now = clock.instant();
    ChallengeRepository.ChallengeRecord challengeRecord =
        challengeRepository
            .findValidByHash(Crypto.sha256Hex(challenge), now)
            .orElseThrow(() -> {
              if (!registration) {
                return new ApiException(
                    HttpStatus.UNAUTHORIZED,
                    "AUTHENTICATION_FAILED",
                    "Passkey authentication failed");
              }
              return new ApiException(
                  HttpStatus.UNAUTHORIZED,
                  "CHALLENGE_INVALID",
                  "Passkey challenge invalid or expired");
            });

    if ("REGISTRATION".equals(challengeRecord.kind())) {
      return completeRegistration(
          challengeRecord, challenge, credentialJson, body, request, response, key, now);
    }
    if ("AUTHENTICATION".equals(challengeRecord.kind())) {
      return completeAuthentication(
          challengeRecord, challenge, credentialJson, request, response, key, now);
    }

    throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid challenge kind");
  }

  @PostMapping("/logout")
  public ResponseEntity<Map<String, Object>> logout(
      HttpServletRequest request, HttpServletResponse response) {
    String token = sessionService.tokenFromRequest(request);
    if (token != null) {
      sessionService.revoke(token);
    }
    response.addHeader(HttpHeaders.SET_COOKIE, sessionService.buildClearCookie(request).toString());

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("ok", true);
    return ResponseEntity.ok(body);
  }

  @GetMapping("/me")
  public ResponseEntity<Map<String, Object>> me(HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    return ResponseEntity.ok(userMap(user));
  }

  private ResponseEntity<Map<String, Object>> completeRegistration(
      ChallengeRepository.ChallengeRecord challengeRecord,
      String challenge,
      String credentialJson,
      Map<String, Object> body,
      HttpServletRequest request,
      HttpServletResponse response,
      String key,
      Instant now) {
    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);

    if (challengeRecord.userId() == null) {
      if (challengeRecord.recoveryId() != null) {
        throw new ApiException(
            HttpStatus.UNAUTHORIZED, "CHALLENGE_INVALID", "Passkey challenge invalid or expired");
      }

      if (challengeRecord.inviteId() != null) {
        return completeInviteRegistration(
            challengeRecord, challenge, credentialJson, body, request, response, key, now);
      }

      if (userRepository.countAll() != 0) {
        throw new ApiException(HttpStatus.CONFLICT, "SETUP_COMPLETE", "Setup is already complete");
      }
      String displayName = requireDisplayName(getString(body, "displayName"));

      WebAuthnService.VerifiedRegistration verified;
      try {
        verified = webAuthnService.verifyRegistration(settings, challenge, credentialJson);
      } catch (ApiException e) {
        rateLimiter.recordFailure(key);
        challengeRepository.incrementAttempts(challengeRecord.id());
        throw e;
      }

      if (userRepository.countAll() != 0) {
        throw new ApiException(HttpStatus.CONFLICT, "SETUP_COMPLETE", "Setup is already complete");
      }

      feedService.beforeMutation();
      String userId;
      try {
        userId = userRepository.insert(displayName, "ADMIN", now);
      } catch (DataIntegrityViolationException e) {
        rateLimiter.recordFailure(key);
        throw new ApiException(
            HttpStatus.CONFLICT, "DISPLAY_NAME_TAKEN", "Display name is already taken");
      }
      achievementService.evaluateAfterMutation();
      feedService.afterMutation();

      try {
        passkeyRepository.insert(
            new PasskeyRepository.PasskeyRecord(
                UUID.randomUUID().toString(),
                userId,
                verified.credentialIdB64Url(),
                verified.publicKeyBase64(),
                verified.algorithm(),
                labelFrom(body),
                verified.signCount(),
                now,
                null));
      } catch (DataIntegrityViolationException e) {
        rateLimiter.recordFailure(key);
        throw new ApiException(
            HttpStatus.CONFLICT, "PASSKEY_ALREADY_REGISTERED", "Passkey is already registered");
      }

      if (challengeRepository.consume(challengeRecord.id(), now) == 0) {
        throw new ApiException(
            HttpStatus.UNAUTHORIZED, "CHALLENGE_INVALID", "Passkey challenge invalid or expired");
      }

      String token = sessionService.createSession(userId);
      response.addHeader(
          HttpHeaders.SET_COOKIE, sessionService.buildSessionCookie(token, request).toString());
      rateLimiter.reset(key);

      Map<String, Object> user = new LinkedHashMap<>();
      user.put("id", userId);
      user.put("displayName", displayName);
      user.put("role", "ADMIN");
      Map<String, Object> responseBody = new LinkedHashMap<>();
      responseBody.put("authenticated", true);
      responseBody.put("user", user);
      return ResponseEntity.ok(responseBody);
    }

    AuthUser current = AuthContext.require(request);
    if (!current.id().equals(challengeRecord.userId())) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Authentication required");
    }

    WebAuthnService.VerifiedRegistration verified;
    try {
      verified = webAuthnService.verifyRegistration(settings, challenge, credentialJson);
    } catch (ApiException e) {
      rateLimiter.recordFailure(key);
      challengeRepository.incrementAttempts(challengeRecord.id());
      throw e;
    }

    PasskeyRepository.PasskeyRecord record =
        new PasskeyRepository.PasskeyRecord(
            UUID.randomUUID().toString(),
            current.id(),
            verified.credentialIdB64Url(),
            verified.publicKeyBase64(),
            verified.algorithm(),
            labelFrom(body),
            verified.signCount(),
            now,
            null);

    try {
      passkeyRepository.insert(record);
    } catch (DataIntegrityViolationException e) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.CONFLICT, "PASSKEY_ALREADY_REGISTERED", "Passkey is already registered");
    }

    if (challengeRepository.consume(challengeRecord.id(), now) == 0) {
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "CHALLENGE_INVALID", "Passkey challenge invalid or expired");
    }

    return ResponseEntity.ok(passkeySummary(record));
  }

  private ResponseEntity<Map<String, Object>> completeInviteRegistration(
      ChallengeRepository.ChallengeRecord challengeRecord,
      String challenge,
      String credentialJson,
      Map<String, Object> body,
      HttpServletRequest request,
      HttpServletResponse response,
      String key,
      Instant now) {
    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);

    String displayName = requireDisplayName(getString(body, "displayName"));

    InviteRepository.InviteRecord inviteRecord =
        inviteRepository
            .findById(challengeRecord.inviteId())
            .orElseThrow(() ->
                new ApiException(HttpStatus.GONE, "INVITE_INVALID", "Invite link is invalid"));

    if (inviteRecord.usedAt() != null) {
      throw new ApiException(HttpStatus.GONE, "INVITE_USED", "Invite link has already been used");
    }
    if (inviteRecord.revokedAt() != null) {
      throw new ApiException(HttpStatus.GONE, "INVITE_REVOKED", "Invite link has been revoked");
    }
    if (!inviteRecord.expiresAt().isAfter(now)) {
      throw new ApiException(HttpStatus.GONE, "INVITE_EXPIRED", "Invite link has expired");
    }

    if (userRepository.findByDisplayNameIgnoreCase(displayName).isPresent()) {
      throw new ApiException(
          HttpStatus.CONFLICT, "DISPLAY_NAME_TAKEN", "Display name is already taken");
    }

    WebAuthnService.VerifiedRegistration verified;
    try {
      verified = webAuthnService.verifyRegistration(settings, challenge, credentialJson);
    } catch (ApiException e) {
      rateLimiter.recordFailure(key);
      challengeRepository.incrementAttempts(challengeRecord.id());
      throw e;
    }

    int marked = inviteRepository.markUsed(inviteRecord.id(), now);
    if (marked == 0) {
      throw new ApiException(HttpStatus.GONE, "INVITE_USED", "Invite link has already been used");
    }

    feedService.beforeMutation();
    String userId;
    try {
      userId = userRepository.insert(displayName, "MEMBER", now);
    } catch (DataIntegrityViolationException e) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.CONFLICT, "DISPLAY_NAME_TAKEN", "Display name is already taken");
    }
    achievementService.evaluateAfterMutation();
    feedService.afterMutation();

    try {
      passkeyRepository.insert(
          new PasskeyRepository.PasskeyRecord(
              UUID.randomUUID().toString(),
              userId,
              verified.credentialIdB64Url(),
              verified.publicKeyBase64(),
              verified.algorithm(),
              labelFrom(body),
              verified.signCount(),
              now,
              null));
    } catch (DataIntegrityViolationException e) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.CONFLICT, "PASSKEY_ALREADY_REGISTERED", "Passkey is already registered");
    }

    if (challengeRepository.consume(challengeRecord.id(), now) == 0) {
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "CHALLENGE_INVALID", "Passkey challenge invalid or expired");
    }

    String token = sessionService.createSession(userId);
    response.addHeader(
        HttpHeaders.SET_COOKIE, sessionService.buildSessionCookie(token, request).toString());
    rateLimiter.reset(key);

    Map<String, Object> user = new LinkedHashMap<>();
    user.put("id", userId);
    user.put("displayName", displayName);
    user.put("role", "MEMBER");
    Map<String, Object> responseBody = new LinkedHashMap<>();
    responseBody.put("authenticated", true);
    responseBody.put("user", user);
    return ResponseEntity.ok(responseBody);
  }

  private ResponseEntity<Map<String, Object>> completeAuthentication(
      ChallengeRepository.ChallengeRecord challengeRecord,
      String challenge,
      String credentialJson,
      HttpServletRequest request,
      HttpServletResponse response,
      String key,
      Instant now) {
    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);

    Map<String, Object> body = parseBody(credentialJson);
    String credentialId = getString(body, "id");
    if (credentialId == null || credentialId.isBlank()) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
    }

    Optional<PasskeyRepository.PasskeyRecord> passkeyOpt =
        passkeyRepository.findByCredentialId(credentialId);
    if (passkeyOpt.isEmpty()) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
    }
    PasskeyRepository.PasskeyRecord passkey = passkeyOpt.get();

    Optional<UserRepository.UserRecord> userOpt = userRepository.findById(passkey.userId());
    if (userOpt.isEmpty()) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
    }
    UserRepository.UserRecord user = userOpt.get();
    if (user.disabledAt() != null || user.deletedAt() != null) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
    }

    WebAuthnService.VerifiedAuthentication verified;
    try {
      verified = webAuthnService.verifyAuthentication(settings, challenge, credentialJson, passkey);
    } catch (ApiException e) {
      rateLimiter.recordFailure(key);
      challengeRepository.incrementAttempts(challengeRecord.id());
      throw e;
    }

    if (challengeRepository.consume(challengeRecord.id(), now) == 0) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Passkey authentication failed");
    }

    passkeyRepository.updateUsage(passkey.id(), verified.signCount(), now);
    String token = sessionService.createSession(user.id());
    response.addHeader(
        HttpHeaders.SET_COOKIE, sessionService.buildSessionCookie(token, request).toString());
    rateLimiter.reset(key);

    Map<String, Object> responseBody = new LinkedHashMap<>();
    responseBody.put("authenticated", true);
    responseBody.put("user", userMap(new AuthUser(user.id(), user.displayName(), user.role())));
    return ResponseEntity.ok(responseBody);
  }

  private void insertChallenge(String challengeB64, String kind, String userId) {
    Instant now = clock.instant();
    challengeRepository.insert(
        new ChallengeRepository.ChallengeRecord(
            UUID.randomUUID().toString(),
            userId,
            null,
            null,
            Crypto.sha256Hex(challengeB64),
            kind,
            null,
            0,
            now,
            now.plusSeconds(CHALLENGE_TTL_SECONDS)));
  }

  private ResponseEntity<String> optionsResponse(WebAuthnService.OptionsPayload payload) {
    return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(payload.jsonBody());
  }

  private String labelFrom(Map<String, Object> body) {
    String label = getString(body, "label");
    if (label == null) {
      return DEFAULT_PASSKEY_LABEL;
    }
    String trimmed = label.trim();
    if (trimmed.isEmpty() || trimmed.length() > 100) {
      return DEFAULT_PASSKEY_LABEL;
    }
    return trimmed;
  }

  private String requireDisplayName(String displayName) {
    if (displayName == null) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Display name is required");
    }
    String trimmed = displayName.trim();
    if (trimmed.isEmpty() || trimmed.length() > 100) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Display name must be 1-100 characters");
    }
    return trimmed;
  }

  private String rateLimitKey(HttpServletRequest request) {
    return "auth:" + clientIpResolver.resolve(request);
  }

  private void checkOptionsRateLimit(HttpServletRequest request) {
    String key = "auth-options:" + clientIpResolver.resolve(request);
    int maxRequests = Math.max(20, authProperties.getRateLimitMaxFailures() * 4);
    int windowSeconds = authProperties.getRateLimitWindowSeconds();
    if (!rateLimiter.tryAcquire(key, maxRequests, windowSeconds)) {
      throw new ApiException(
          HttpStatus.TOO_MANY_REQUESTS,
          "RATE_LIMITED",
          "Too many attempts. Try again later.",
          rateLimiter.retryAfterSeconds(key, maxRequests, windowSeconds));
    }
  }

  private void checkRateLimit(String key) {
    if (rateLimiter.isLimited(key)) {
      throw new ApiException(
          HttpStatus.TOO_MANY_REQUESTS,
          "RATE_LIMITED",
          "Too many attempts, try again later",
          rateLimiter.retryAfterSeconds(key));
    }
  }

  private Map<String, Object> userMap(AuthUser user) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", user.id());
    map.put("displayName", user.displayName());
    map.put("role", user.role());
    return map;
  }

  private Map<String, Object> passkeySummary(PasskeyRepository.PasskeyRecord record) {
    Map<String, Object> summary = new LinkedHashMap<>();
    summary.put("id", record.id());
    summary.put("label", record.label());
    summary.put("createdAt", Timestamps.format(record.createdAt()));
    summary.put(
        "lastUsedAt", record.lastUsedAt() == null ? null : Timestamps.format(record.lastUsedAt()));
    return summary;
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
