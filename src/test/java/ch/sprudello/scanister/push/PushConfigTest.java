package ch.sprudello.scanister.push;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/** Unit tests for VAPID pair validation at startup. */
class PushConfigTest {

  @Test
  void publicKeyOnlyFailsStartup() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("public-key-value");
    props.setVapidPrivateKey("");

    assertThatThrownBy(() -> new PushConfig(props))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("VAPID_PUBLIC_KEY")
        .hasMessageContaining("VAPID_PRIVATE_KEY")
        .hasMessageNotContaining("public-key-value");
  }

  @Test
  void privateKeyOnlyFailsStartup() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey(null);
    props.setVapidPrivateKey("private-key-value");

    assertThatThrownBy(() -> new PushConfig(props))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageNotContaining("private-key-value");
  }

  @Test
  void whitespaceOnlyKeyCountsAsBlankAndFailsWhenPairedWithSetKey() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("   ");
    props.setVapidPrivateKey("private-key");

    assertThatThrownBy(() -> new PushConfig(props)).isInstanceOf(IllegalStateException.class);
  }

  @Test
  void bothKeysSetIsAccepted() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("public-key");
    props.setVapidPrivateKey("private-key");

    assertThatCode(() -> new PushConfig(props)).doesNotThrowAnyException();
  }

  @Test
  void bothKeysBlankIsAcceptedAsDisabled() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("");
    props.setVapidPrivateKey("  ");

    assertThatCode(() -> new PushConfig(props)).doesNotThrowAnyException();
  }

  @Test
  void bothKeysNullIsAcceptedAsDisabled() {
    assertThatCode(() -> new PushConfig(new PushProperties())).doesNotThrowAnyException();
  }

  @Test
  void defaultCooldownIsFifteenMinutes() {
    assertThatCode(() -> new PushConfig(new PushProperties())).doesNotThrowAnyException();
    org.assertj.core.api.Assertions.assertThat(new PushProperties().getCooldownMinutes())
        .isEqualTo(15L);
  }

  @Test
  void zeroCooldownIsAccepted() {
    PushProperties props = new PushProperties();
    props.setCooldownMinutes(0);
    assertThatCode(() -> new PushConfig(props)).doesNotThrowAnyException();
  }

  @Test
  void negativeCooldownFailsStartupWithoutLeakingValue() {
    PushProperties props = new PushProperties();
    props.setCooldownMinutes(-42);

    assertThatThrownBy(() -> new PushConfig(props))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("PUSH_COOLDOWN_MINUTES")
        .hasMessageContaining("scanister.push.cooldown-minutes")
        .hasMessageNotContaining("-42");
  }
}
