package ch.sprudello.scanister.push;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(PushProperties.class)
public class PushConfig {

  public PushConfig(PushProperties properties) {
    validate(properties);
  }

  /**
   * VAPID keys must be configured as a pair: both set (push enabled) or both blank (push disabled).
   * A partial pair can never work, so fail startup instead of silently disabling push. The message
   * never includes key values.
   */
  static void validate(PushProperties properties) {
    boolean publicKeySet = notBlank(properties.getVapidPublicKey());
    boolean privateKeySet = notBlank(properties.getVapidPrivateKey());
    if (publicKeySet != privateKeySet) {
      throw new IllegalStateException(
          "VAPID configuration is incomplete: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must both"
              + " be set or both be blank");
    }
    if (properties.getCooldownMinutes() < 0) {
      throw new IllegalStateException(
          "Push cooldown configuration is invalid: PUSH_COOLDOWN_MINUTES"
              + " (scanister.push.cooldown-minutes) must be zero or greater");
    }
  }

  private static boolean notBlank(String value) {
    return value != null && !value.isBlank();
  }
}
