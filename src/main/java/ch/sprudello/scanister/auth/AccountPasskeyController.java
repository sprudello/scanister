package ch.sprudello.scanister.auth;

import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/account/passkeys")
public class AccountPasskeyController {

  private static final long CHALLENGE_TTL_SECONDS = 300L;
  private static final String DEFAULT_PASSKEY_LABEL = "Passkey";

  private final PasskeyRepository passkeyRepository;
  private final ChallengeRepository challengeRepository;
  private final WebAuthnService webAuthnService;
  private final Clock clock;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public AccountPasskeyController(
      PasskeyRepository passkeyRepository,
      ChallengeRepository challengeRepository,
      WebAuthnService webAuthnService,
      Clock clock) {
    this.passkeyRepository = passkeyRepository;
    this.challengeRepository = challengeRepository;
    this.webAuthnService = webAuthnService;
    this.clock = clock;
  }

  @GetMapping
  public ResponseEntity<List<Map<String, Object>>> list(HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    List<PasskeyRepository.PasskeyRecord> passkeys = passkeyRepository.findByUserId(user.id());
    List<Map<String, Object>> summaries = passkeys.stream().map(this::summary).toList();
    return ResponseEntity.ok(summaries);
  }

  @PostMapping("/options")
  public ResponseEntity<String> options(HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);
    WebAuthnService.OptionsPayload payload =
        webAuthnService.registrationOptions(
            settings,
            webAuthnService.userHandleFor(user.id()),
            user.displayName(),
            passkeyRepository.findByUserId(user.id()));

    Instant now = clock.instant();
    challengeRepository.insert(
        new ChallengeRepository.ChallengeRecord(
            UUID.randomUUID().toString(),
            user.id(),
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

  @PostMapping("/complete")
  @Transactional
  public ResponseEntity<Map<String, Object>> complete(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = parseBody(rawBody);
    Object credentialObject = body.get("credential");
    if (!(credentialObject instanceof Map<?, ?> credentialMap)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Missing credential");
    }
    String credentialJson = objectConverter.getJsonMapper().writeValueAsString(credentialMap);

    String challenge = webAuthnService.extractChallenge(credentialJson, true);
    Instant now = clock.instant();
    ChallengeRepository.ChallengeRecord challengeRecord =
        challengeRepository
            .findValidByHash(Crypto.sha256Hex(challenge), now)
            .orElseThrow(() ->
                new ApiException(
                    HttpStatus.BAD_REQUEST,
                    "CHALLENGE_INVALID",
                    "Passkey challenge invalid or expired"));

    if (!"REGISTRATION".equals(challengeRecord.kind())
        || !user.id().equals(challengeRecord.userId())) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "CHALLENGE_INVALID", "Passkey challenge invalid or expired");
    }

    WebAuthnService.WebAuthnSettings settings = webAuthnService.settings(request);
    WebAuthnService.VerifiedRegistration verified =
        webAuthnService.verifyRegistration(settings, challenge, credentialJson);

    PasskeyRepository.PasskeyRecord record =
        new PasskeyRepository.PasskeyRecord(
            UUID.randomUUID().toString(),
            user.id(),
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
      throw new ApiException(
          HttpStatus.CONFLICT, "PASSKEY_ALREADY_REGISTERED", "Passkey is already registered");
    }

    if (challengeRepository.consume(challengeRecord.id(), now) == 0) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "CHALLENGE_INVALID", "Passkey challenge invalid or expired");
    }

    return ResponseEntity.ok(summary(record));
  }

  @PatchMapping("/{id}")
  public ResponseEntity<Map<String, Object>> updateLabel(
      @PathVariable String id,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = parseBody(rawBody);
    String label = requireLabel(getString(body, "label"));

    int updated = passkeyRepository.updateLabel(id, user.id(), label);
    if (updated == 0) {
      throw new ApiException(HttpStatus.NOT_FOUND, "PASSKEY_NOT_FOUND", "Passkey not found");
    }

    PasskeyRepository.PasskeyRecord passkey =
        passkeyRepository
            .findByIdAndUserId(id, user.id())
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "PASSKEY_NOT_FOUND", "Passkey not found"));
    return ResponseEntity.ok(summary(passkey));
  }

  @DeleteMapping("/{id}")
  @Transactional
  public ResponseEntity<Void> delete(@PathVariable String id, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);

    PasskeyRepository.PasskeyRecord passkey =
        passkeyRepository
            .findByIdAndUserId(id, user.id())
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "PASSKEY_NOT_FOUND", "Passkey not found"));

    if (passkeyRepository.findByUserId(user.id()).size() <= 1) {
      throw new ApiException(
          HttpStatus.CONFLICT, "LAST_PASSKEY", "Cannot delete your only passkey");
    }

    int deleted = passkeyRepository.deleteByIdAndUserId(id, user.id());
    if (deleted == 0) {
      throw new ApiException(HttpStatus.NOT_FOUND, "PASSKEY_NOT_FOUND", "Passkey not found");
    }
    return ResponseEntity.noContent().build();
  }

  private Map<String, Object> summary(PasskeyRepository.PasskeyRecord passkey) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("id", passkey.id());
    map.put("label", passkey.label());
    map.put("createdAt", Timestamps.format(passkey.createdAt()));
    map.put(
        "lastUsedAt",
        passkey.lastUsedAt() == null ? null : Timestamps.format(passkey.lastUsedAt()));
    return map;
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

  private String requireLabel(String label) {
    if (label == null) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Label is required");
    }
    String trimmed = label.trim();
    if (trimmed.isEmpty() || trimmed.length() > 100) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Label must be 1-100 characters");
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
