package ch.sprudello.scanister.auth;

import ch.sprudello.scanister.config.SpaPageService;
import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
public class RecoveryController {

  private static final long CHALLENGE_TTL_SECONDS = 300L;
  private static final String DEFAULT_PASSKEY_LABEL = "Passkey";

  private final UserRepository userRepository;
  private final PasskeyRepository passkeyRepository;
  private final ChallengeRepository challengeRepository;
  private final RecoveryTokenRepository recoveryTokenRepository;
  private final SessionRepository sessionRepository;
  private final SessionService sessionService;
  private final WebAuthnService webAuthnService;
  private final RateLimiter rateLimiter;
  private final AuthProperties authProperties;
  private final ClientIpResolver clientIpResolver;
  private final SpaPageService spaPageService;
  private final Clock clock;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public RecoveryController(
      UserRepository userRepository,
      PasskeyRepository passkeyRepository,
      ChallengeRepository challengeRepository,
      RecoveryTokenRepository recoveryTokenRepository,
      SessionRepository sessionRepository,
      SessionService sessionService,
      WebAuthnService webAuthnService,
      RateLimiter rateLimiter,
      AuthProperties authProperties,
      ClientIpResolver clientIpResolver,
      SpaPageService spaPageService,
      Clock clock) {
    this.userRepository = userRepository;
    this.passkeyRepository = passkeyRepository;
    this.challengeRepository = challengeRepository;
    this.recoveryTokenRepository = recoveryTokenRepository;
    this.sessionRepository = sessionRepository;
    this.sessionService = sessionService;
    this.webAuthnService = webAuthnService;
    this.rateLimiter = rateLimiter;
    this.authProperties = authProperties;
    this.clientIpResolver = clientIpResolver;
    this.spaPageService = spaPageService;
    this.clock = clock;
  }

  @GetMapping("/recover/{token}")
  public ResponseEntity<?> recover(
      @PathVariable("token") String token, HttpServletRequest request) {
    if (spaPageService.isHtmlNavigation(request)) {
      return spaPageService.index();
    }
    Instant now = clock.instant();

    // Rate limit challenge issuance per client IP before doing any work.
    String optionsKey = "recovery-options:" + clientIpResolver.resolve(request);
    int maxOptionsRequests = Math.max(20, authProperties.getRateLimitMaxFailures() * 4);
    int windowSeconds = authProperties.getRateLimitWindowSeconds();
    if (!rateLimiter.tryAcquire(optionsKey, maxOptionsRequests, windowSeconds)) {
      throw new ApiException(
          HttpStatus.TOO_MANY_REQUESTS,
          "RATE_LIMITED",
          "Too many attempts. Try again later.",
          rateLimiter.retryAfterSeconds(optionsKey, maxOptionsRequests, windowSeconds));
    }

    RecoveryTokenRepository.RecoveryTokenRecord record =
        recoveryTokenRepository
            .findByTokenHash(Crypto.hashToken(token))
            .orElseThrow(() ->
                new ApiException(
                    HttpStatus.NOT_FOUND, "RECOVERY_INVALID", "Recovery link is invalid"));

    if (record.usedAt() != null) {
      throw new ApiException(
          HttpStatus.GONE, "RECOVERY_USED", "Recovery link has already been used");
    }
    if (!record.expiresAt().isAfter(now)) {
      throw new ApiException(HttpStatus.GONE, "RECOVERY_EXPIRED", "Recovery link has expired");
    }

    UserRepository.UserRecord user =
        userRepository
            .findById(record.userId())
            .filter(u -> u.deletedAt() == null)
            .orElseThrow(() ->
                new ApiException(
                    HttpStatus.NOT_FOUND, "RECOVERY_INVALID", "Recovery link is invalid"));

    if (user.disabledAt() != null) {
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Account is disabled");
    }

    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);
    WebAuthnService.OptionsPayload options =
        webAuthnService.registrationOptions(
            settings, webAuthnService.userHandleFor(user.id()), user.displayName(), List.of());

    challengeRepository.insert(
        new ChallengeRepository.ChallengeRecord(
            UUID.randomUUID().toString(),
            user.id(),
            null,
            record.id(),
            Crypto.sha256Hex(options.challenge()),
            "REGISTRATION",
            null,
            0,
            now,
            now.plusSeconds(CHALLENGE_TTL_SECONDS)));

    JsonNode optionsNode = readOptionsJson(options.jsonBody());
    JsonNode publicKey = optionsNode.get("publicKey");

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("valid", true);
    body.put("displayName", user.displayName());
    body.put("expiresAt", Timestamps.format(record.expiresAt()));
    body.put("publicKey", publicKey);
    return ResponseEntity.ok(body);
  }

  private JsonNode readOptionsJson(String json) {
    try {
      return objectConverter.getJsonMapper().readTree(json);
    } catch (Exception e) {
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Failed to parse options");
    }
  }

  @PostMapping("/recover/{token}/complete")
  @Transactional
  public ResponseEntity<Map<String, Object>> complete(
      @PathVariable("token") String token,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request,
      HttpServletResponse response) {
    String key = rateLimitKey(request);
    checkRateLimit(key);

    Map<String, Object> body = parseBody(rawBody);
    Object credentialObject = body.get("credential");
    if (!(credentialObject instanceof Map<?, ?> credentialMap)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Missing credential");
    }
    String credentialJson = objectConverter.getJsonMapper().writeValueAsString(credentialMap);

    Object responseField = credentialMap.get("response");
    if (!(responseField instanceof Map<?, ?> responseObject)
        || !responseObject.containsKey("attestationObject")) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid credential");
    }

    String challenge = webAuthnService.extractChallenge(credentialJson, true);
    Instant now = clock.instant();

    ChallengeRepository.ChallengeRecord challengeRecord =
        challengeRepository
            .findValidByHash(Crypto.sha256Hex(challenge), now)
            .orElseThrow(() -> {
              rateLimiter.recordFailure(key);
              return new ApiException(
                  HttpStatus.UNAUTHORIZED,
                  "CHALLENGE_INVALID",
                  "Passkey challenge invalid or expired");
            });

    if (!"REGISTRATION".equals(challengeRecord.kind()) || challengeRecord.recoveryId() == null) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "CHALLENGE_INVALID", "Passkey challenge invalid or expired");
    }

    RecoveryTokenRepository.RecoveryTokenRecord recoveryRecord =
        recoveryTokenRepository.findByTokenHash(Crypto.hashToken(token)).orElse(null);
    if (recoveryRecord == null || !recoveryRecord.id().equals(challengeRecord.recoveryId())) {
      rateLimiter.recordFailure(key);
      throw new ApiException(HttpStatus.GONE, "RECOVERY_INVALID", "Recovery link is invalid");
    }
    if (recoveryRecord.usedAt() != null) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.GONE, "RECOVERY_USED", "Recovery link has already been used");
    }
    if (!recoveryRecord.expiresAt().isAfter(now)) {
      rateLimiter.recordFailure(key);
      throw new ApiException(HttpStatus.GONE, "RECOVERY_EXPIRED", "Recovery link has expired");
    }
    if (!recoveryRecord.userId().equals(challengeRecord.userId())) {
      rateLimiter.recordFailure(key);
      throw new ApiException(HttpStatus.GONE, "RECOVERY_INVALID", "Recovery link is invalid");
    }

    UserRepository.UserRecord user = userRepository.findById(recoveryRecord.userId()).orElse(null);
    if (user == null || user.deletedAt() != null) {
      rateLimiter.recordFailure(key);
      throw new ApiException(HttpStatus.GONE, "RECOVERY_INVALID", "Recovery link is invalid");
    }
    if (user.disabledAt() != null) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "Account is disabled");
    }

    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);
    WebAuthnService.VerifiedRegistration verified;
    try {
      verified = webAuthnService.verifyRegistration(settings, challenge, credentialJson);
    } catch (ApiException e) {
      rateLimiter.recordFailure(key);
      challengeRepository.incrementAttempts(challengeRecord.id());
      throw e;
    }

    if (recoveryTokenRepository.markUsed(recoveryRecord.id(), now) == 0) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.GONE, "RECOVERY_USED", "Recovery link has already been used");
    }

    // Completing one link invalidates any other outstanding links for the same user.
    recoveryTokenRepository.invalidateOthers(user.id(), recoveryRecord.id(), now);

    passkeyRepository.deleteByUserId(user.id());
    try {
      passkeyRepository.insert(
          new PasskeyRepository.PasskeyRecord(
              UUID.randomUUID().toString(),
              user.id(),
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

    sessionRepository.deleteByUserId(user.id());
    String sessionToken = sessionService.createSession(user.id());
    response.addHeader(
        HttpHeaders.SET_COOKIE,
        sessionService.buildSessionCookie(sessionToken, request).toString());
    rateLimiter.reset(key);

    Map<String, Object> userMap = new LinkedHashMap<>();
    userMap.put("id", user.id());
    userMap.put("displayName", user.displayName());
    userMap.put("role", user.role());
    Map<String, Object> responseBody = new LinkedHashMap<>();
    responseBody.put("authenticated", true);
    responseBody.put("user", userMap);
    return ResponseEntity.ok(responseBody);
  }

  private String labelFrom(Map<String, Object> body) {
    Object label = body.get("label");
    if (!(label instanceof String s)) {
      return DEFAULT_PASSKEY_LABEL;
    }
    String trimmed = s.trim();
    if (trimmed.isEmpty() || trimmed.length() > 100) {
      return DEFAULT_PASSKEY_LABEL;
    }
    return trimmed;
  }

  private String rateLimitKey(HttpServletRequest request) {
    return "recovery:" + clientIpResolver.resolve(request);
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
}
