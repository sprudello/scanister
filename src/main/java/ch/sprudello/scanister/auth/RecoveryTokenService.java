package ch.sprudello.scanister.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class RecoveryTokenService {

  private final AuthProperties props;
  private final RecoveryTokenRepository recoveryTokenRepository;
  private final Clock clock;

  public RecoveryTokenService(
      AuthProperties props, RecoveryTokenRepository recoveryTokenRepository, Clock clock) {
    this.props = props;
    this.recoveryTokenRepository = recoveryTokenRepository;
    this.clock = clock;
  }

  public record CreatedToken(String id, String token, String url, Instant expiresAt) {}

  /**
   * Creates a new recovery link and invalidates all previously outstanding links for the user so
   * that only the newest link remains valid (forwarded old links die).
   */
  public CreatedToken create(String userId, String createdBy, String baseUrl) {
    Instant now = clock.instant();
    recoveryTokenRepository.invalidateAllUnused(userId, now);

    String rawToken = Crypto.randomToken();
    String tokenHash = Crypto.hashToken(rawToken);
    String id = UUID.randomUUID().toString();
    Instant expiresAt = now.plusSeconds(props.getRecoveryTtlMinutes() * 60L);
    recoveryTokenRepository.insert(
        new RecoveryTokenRepository.RecoveryTokenRecord(
            id, userId, tokenHash, createdBy, now, expiresAt, null));
    String url = trimTrailingSlash(baseUrl) + "/recover/" + rawToken;
    return new CreatedToken(id, rawToken, url, expiresAt);
  }

  public Optional<RecoveryTokenRepository.RecoveryTokenRecord> findValid(String rawToken) {
    if (rawToken == null || rawToken.isBlank()) {
      return Optional.empty();
    }
    String tokenHash = Crypto.hashToken(rawToken);
    Optional<RecoveryTokenRepository.RecoveryTokenRecord> recordOpt =
        recoveryTokenRepository.findByTokenHash(tokenHash);
    if (recordOpt.isEmpty()) {
      return Optional.empty();
    }
    RecoveryTokenRepository.RecoveryTokenRecord record = recordOpt.get();
    Instant now = clock.instant();
    if (record.usedAt() != null || !record.expiresAt().isAfter(now)) {
      return Optional.empty();
    }
    return recordOpt;
  }

  public int consume(String id) {
    return recoveryTokenRepository.markUsed(id, clock.instant());
  }

  /**
   * Resolves the base URL for recovery links. Never trusts the request {@code Origin} header: uses
   * the configured {@code PUBLIC_ORIGIN} when set, otherwise derives it from the (secure) request
   * scheme and host. Non-localhost plain HTTP is rejected because recovery links must not be sent
   * over an unencrypted channel.
   */
  public String baseUrl(HttpServletRequest request) {
    String origin = props.getPublicOrigin();
    if (origin != null && !origin.isBlank()) {
      return trimTrailingSlash(origin.trim());
    }

    String scheme = request.isSecure() ? "https" : "http";
    int port = request.getServerPort();
    boolean defaultPort =
        ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443);
    String host = request.getServerName();

    if (!"https".equals(scheme) && !isLocalHost(host)) {
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          "HTTPS_REQUIRED",
          "PUBLIC_ORIGIN must be set to an https URL to generate links");
    }

    return scheme + "://" + host + (defaultPort ? "" : ":" + port);
  }

  /** Base URL for the CLI; requires {@code PUBLIC_ORIGIN} because there is no request context. */
  public String defaultBaseUrl() {
    String origin = props.getPublicOrigin();
    if (origin == null || origin.isBlank()) {
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          "PUBLIC_ORIGIN_REQUIRED",
          "PUBLIC_ORIGIN must be set to generate recovery links");
    }
    return trimTrailingSlash(origin.trim());
  }

  private static boolean isLocalHost(String host) {
    return "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "[::1]".equals(host);
  }

  private static String trimTrailingSlash(String value) {
    if (value == null) {
      return "";
    }
    int end = value.length();
    while (end > 0 && value.charAt(end - 1) == '/') {
      end--;
    }
    return value.substring(0, end);
  }
}
