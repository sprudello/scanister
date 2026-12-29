package ch.sprudello.scanister.auth;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class InviteService {

  private final AuthProperties props;
  private final InviteRepository inviteRepository;
  private final Clock clock;

  public InviteService(AuthProperties props, InviteRepository inviteRepository, Clock clock) {
    this.props = props;
    this.inviteRepository = inviteRepository;
    this.clock = clock;
  }

  public record CreatedInvite(String id, String token, String url, Instant expiresAt) {}

  public String baseUrl(HttpServletRequest request) {
    if (props.getPublicOrigin() != null && !props.getPublicOrigin().isBlank()) {
      return trimTrailingSlash(props.getPublicOrigin());
    }
    // Never trust the Origin header: it is client-controlled and would allow link poisoning.
    String scheme = request.isSecure() ? "https" : "http";
    String host = request.getServerName();
    if (!"https".equals(scheme) && !isLocalHost(host)) {
      throw new ApiException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          "HTTPS_REQUIRED",
          "PUBLIC_ORIGIN must be set to an https URL to generate links");
    }
    int port = request.getServerPort();
    boolean defaultPort =
        ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443);
    return scheme + "://" + host + (defaultPort ? "" : ":" + port);
  }

  private static boolean isLocalHost(String host) {
    if (host == null) {
      return false;
    }
    String lower = host.toLowerCase(Locale.ROOT);
    return "localhost".equals(lower) || "127.0.0.1".equals(lower) || "[::1]".equals(lower);
  }

  public CreatedInvite create(String createdBy, String baseUrl) {
    String rawToken = Crypto.randomToken();
    String id = UUID.randomUUID().toString();
    Instant now = clock.instant();
    Instant expiresAt = now.plusSeconds(props.getInviteTtlHours() * 3600L);
    inviteRepository.insert(
        new InviteRepository.InviteRecord(
            id, Crypto.hashToken(rawToken), createdBy, now, expiresAt, null, null));
    String url = trimTrailingSlash(baseUrl) + "/invite/" + rawToken;
    return new CreatedInvite(id, rawToken, url, expiresAt);
  }

  public InviteRepository.InviteRecord requireValid(String rawToken, Instant now) {
    if (rawToken == null || rawToken.isBlank()) {
      throw new ApiException(HttpStatus.NOT_FOUND, "INVITE_INVALID", "Invite link is invalid");
    }
    InviteRepository.InviteRecord record =
        inviteRepository
            .findByTokenHash(Crypto.hashToken(rawToken))
            .orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "INVITE_INVALID", "Invite link is invalid"));
    if (record.usedAt() != null) {
      throw new ApiException(HttpStatus.GONE, "INVITE_USED", "Invite link has already been used");
    }
    if (record.revokedAt() != null) {
      throw new ApiException(HttpStatus.GONE, "INVITE_REVOKED", "Invite link has been revoked");
    }
    if (!record.expiresAt().isAfter(now)) {
      throw new ApiException(HttpStatus.GONE, "INVITE_EXPIRED", "Invite link has expired");
    }
    return record;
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
