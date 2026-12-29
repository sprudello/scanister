package ch.sprudello.scanister.auth;

import ch.sprudello.scanister.config.SpaPageService;
import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class InviteController {

  private static final long CHALLENGE_TTL_SECONDS = 300L;

  private final UserRepository userRepository;
  private final ChallengeRepository challengeRepository;
  private final WebAuthnService webAuthnService;
  private final InviteService inviteService;
  private final RateLimiter rateLimiter;
  private final ClientIpResolver clientIpResolver;
  private final AuthProperties authProperties;
  private final SpaPageService spaPageService;
  private final Clock clock;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public InviteController(
      UserRepository userRepository,
      ChallengeRepository challengeRepository,
      WebAuthnService webAuthnService,
      InviteService inviteService,
      RateLimiter rateLimiter,
      ClientIpResolver clientIpResolver,
      AuthProperties authProperties,
      SpaPageService spaPageService,
      Clock clock) {
    this.userRepository = userRepository;
    this.challengeRepository = challengeRepository;
    this.webAuthnService = webAuthnService;
    this.inviteService = inviteService;
    this.rateLimiter = rateLimiter;
    this.clientIpResolver = clientIpResolver;
    this.authProperties = authProperties;
    this.spaPageService = spaPageService;
    this.clock = clock;
  }

  @GetMapping("/invite/{token}")
  public ResponseEntity<?> status(@PathVariable String token, HttpServletRequest request) {
    if (spaPageService.isHtmlNavigation(request)) {
      return spaPageService.index();
    }
    Instant now = clock.instant();
    InviteRepository.InviteRecord record = inviteService.requireValid(token, now);

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("valid", true);
    body.put("expiresAt", Timestamps.format(record.expiresAt()));
    return ResponseEntity.ok(body);
  }

  @PostMapping("/invite/{token}/accept")
  public ResponseEntity<String> accept(
      @PathVariable String token,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    Map<String, Object> body = parseBody(rawBody);
    String key = rateLimitKey(request);

    // Throttle challenge issuance on the public accept endpoint.
    checkAcceptRateLimit(request);

    String displayName;
    try {
      displayName = requireDisplayName(getString(body, "displayName"));
    } catch (ApiException e) {
      rateLimiter.recordFailure(key);
      throw e;
    }

    checkRateLimit(key);

    Instant now = clock.instant();
    InviteRepository.InviteRecord invite;
    try {
      invite = inviteService.requireValid(token, now);
    } catch (ApiException e) {
      rateLimiter.recordFailure(key);
      throw e;
    }

    if (userRepository.findByDisplayNameIgnoreCase(displayName).isPresent()) {
      rateLimiter.recordFailure(key);
      throw new ApiException(
          HttpStatus.CONFLICT, "DISPLAY_NAME_TAKEN", "Display name is already taken");
    }

    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);
    WebAuthnService.OptionsPayload options =
        webAuthnService.registrationOptions(
            settings, webAuthnService.newUserHandle(), displayName, List.of());

    challengeRepository.insert(
        new ChallengeRepository.ChallengeRecord(
            UUID.randomUUID().toString(),
            null,
            invite.id(),
            null,
            Crypto.sha256Hex(options.challenge()),
            "REGISTRATION",
            null,
            0,
            now,
            now.plusSeconds(CHALLENGE_TTL_SECONDS)));

    return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(options.jsonBody());
  }

  private String rateLimitKey(HttpServletRequest request) {
    return "invite:" + clientIpResolver.resolve(request);
  }

  private void checkAcceptRateLimit(HttpServletRequest request) {
    String key = "invite-accept:" + clientIpResolver.resolve(request);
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
