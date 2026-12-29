package ch.sprudello.scanister.config;

import static org.assertj.core.api.Assertions.assertThat;

import ch.sprudello.scanister.auth.AuthProperties;
import ch.sprudello.scanister.push.PushProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

@ExtendWith(OutputCaptureExtension.class)
class StartupConfigLoggerTest {

  @Test
  void blankConfigurationLogsWarningsWithoutSecrets(CapturedOutput output) {
    new StartupConfigLogger(new AuthProperties(), new PushProperties()).run(null);

    String captured = output.getAll();
    assertThat(captured).contains("public_origin_configured=false");
    assertThat(captured).contains("PUBLIC_ORIGIN is not set");
    assertThat(captured).contains("WebAuthn is not configured");
    assertThat(captured).contains("VAPID_PUBLIC_KEY");
    assertThat(captured).contains("VAPID_PRIVATE_KEY");
  }

  @Test
  void publicOriginConfiguredLogsStateAndNeverLogsVapidValues(CapturedOutput output) {
    AuthProperties auth = new AuthProperties();
    auth.setPublicOrigin("https://cans.example.com");
    auth.setCookieSecure(true);
    auth.setTrustProxyHeaders(true);

    PushProperties push = new PushProperties();
    push.setVapidPublicKey("vapid-public-SECRET-123");
    push.setVapidPrivateKey("vapid-private-SECRET-456");

    new StartupConfigLogger(auth, push).run(null);

    String captured = output.getAll();
    assertThat(captured).contains("public_origin_configured=true");
    assertThat(captured).contains("webauthn_rp_id_configured=false");
    assertThat(captured).contains("Web Push configured");
    assertThat(captured).contains("auth_cookie_secure=true");
    assertThat(captured).contains("auth_trust_proxy_headers=true");
    assertThat(captured).contains("WEBAUTHN_RP_ID is blank");
    assertThat(captured).doesNotContain("vapid-public-SECRET-123");
    assertThat(captured).doesNotContain("vapid-private-SECRET-456");
  }

  @Test
  void webauthnConfiguredWithPartialVapidLogsDisabledWarning(CapturedOutput output) {
    AuthProperties auth = new AuthProperties();
    auth.setPublicOrigin("https://cans.example.com");
    auth.setWebauthnRpId("cans.example.com");
    auth.setWebauthnAllowedOrigins("https://cans.example.com");

    PushProperties push = new PushProperties();
    push.setVapidPublicKey("vapid-public-key-value");

    new StartupConfigLogger(auth, push).run(null);

    String captured = output.getAll();
    assertThat(captured).contains("webauthn_rp_id_configured=true");
    assertThat(captured).contains("webauthn_allowed_origins_configured=true");
    assertThat(captured).contains("Web Push disabled");
    assertThat(captured).contains("VAPID_PUBLIC_KEY");
    assertThat(captured).contains("VAPID_PRIVATE_KEY");
  }
}
