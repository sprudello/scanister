package ch.sprudello.scanister.config;

import ch.sprudello.scanister.auth.AuthProperties;
import ch.sprudello.scanister.push.PushProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * Logs the deployment configuration state at startup without ever logging secret or token values:
 * only booleans (configured/not configured) and environment variable names.
 */
@Component
public class StartupConfigLogger implements ApplicationRunner {

  private static final Logger log = LoggerFactory.getLogger("ch.sprudello.scanister.startup");

  private final AuthProperties auth;
  private final PushProperties push;

  public StartupConfigLogger(AuthProperties auth, PushProperties push) {
    this.auth = auth;
    this.push = push;
  }

  @Override
  public void run(ApplicationArguments args) {
    boolean publicOriginConfigured = notBlank(auth.getPublicOrigin());
    boolean rpIdConfigured = notBlank(auth.getWebauthnRpId());
    boolean allowedOriginsConfigured = notBlank(auth.getWebauthnAllowedOrigins());

    log.info(
        "startup_config public_origin_configured={} webauthn_rp_id_configured={}"
            + " webauthn_allowed_origins_configured={} auth_cookie_secure={}"
            + " auth_cookie_trust_forwarded_headers={} auth_trust_proxy_headers={}",
        publicOriginConfigured,
        rpIdConfigured,
        allowedOriginsConfigured,
        auth.isCookieSecure(),
        auth.isCookieTrustForwardedHeaders(),
        auth.isTrustProxyHeaders());

    if (!publicOriginConfigured) {
      log.warn(
          "PUBLIC_ORIGIN is not set; invite/recovery links and WebAuthn origin derive from the"
              + " request; non-localhost WebAuthn requires PUBLIC_ORIGIN or"
              + " WEBAUTHN_ALLOWED_ORIGINS with WEBAUTHN_RP_ID");
    }

    if (!publicOriginConfigured && !allowedOriginsConfigured && !rpIdConfigured) {
      log.warn(
          "WebAuthn is not configured: set PUBLIC_ORIGIN or WEBAUTHN_ALLOWED_ORIGINS and"
              + " WEBAUTHN_RP_ID");
    } else if (!rpIdConfigured) {
      log.info("WEBAUTHN_RP_ID is blank; deriving RP ID from PUBLIC_ORIGIN or the request origin");
    }

    boolean publicKeyConfigured = notBlank(push.getVapidPublicKey());
    boolean privateKeyConfigured = notBlank(push.getVapidPrivateKey());
    if (publicKeyConfigured && privateKeyConfigured) {
      log.info("Web Push configured");
    } else if (!publicKeyConfigured && !privateKeyConfigured) {
      log.warn("Web Push disabled: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are required");
    } else {
      log.warn("Web Push disabled: VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY is missing");
    }
  }

  private static boolean notBlank(String value) {
    return value != null && !value.trim().isEmpty();
  }
}
