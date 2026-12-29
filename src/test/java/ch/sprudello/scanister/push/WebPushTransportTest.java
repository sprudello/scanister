package ch.sprudello.scanister.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import org.junit.jupiter.api.Test;

/** Unit tests for WebPushTransport without network access. */
class WebPushTransportTest {

  @Test
  void constructorDoesNotThrow() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("pub");
    props.setVapidPrivateKey("priv");
    props.setVapidSubject("mailto:test@example.com");

    assertThatCode(() -> new WebPushTransport(props)).doesNotThrowAnyException();
  }

  @Test
  void sendReturnsZeroWhenPublicKeyBlank() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("");
    props.setVapidPrivateKey("priv");
    props.setVapidSubject("mailto:test@example.com");

    WebPushTransport transport = new WebPushTransport(props);
    PushTransport.DeliveryResult result =
        transport.send("https://push.example.com/sub", "k", "a", "{}");

    assertThat(result.statusCode()).isEqualTo(0);
    assertThat(result.isSuccess()).isFalse();
  }

  @Test
  void sendReturnsZeroWhenPrivateKeyBlank() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("pub");
    props.setVapidPrivateKey("");
    props.setVapidSubject("mailto:test@example.com");

    WebPushTransport transport = new WebPushTransport(props);
    PushTransport.DeliveryResult result =
        transport.send("https://push.example.com/sub", "k", "a", "{}");

    assertThat(result.statusCode()).isEqualTo(0);
    assertThat(result.isSuccess()).isFalse();
  }

  @Test
  void sendReturnsZeroWhenBothKeysBlank() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("");
    props.setVapidPrivateKey("");
    props.setVapidSubject("mailto:test@example.com");

    WebPushTransport transport = new WebPushTransport(props);
    PushTransport.DeliveryResult result =
        transport.send("https://push.example.com/sub", "k", "a", "{}");

    assertThat(result.statusCode()).isEqualTo(0);
    assertThat(result.isSuccess()).isFalse();
  }

  @Test
  void sendReturnsZeroWhenKeysNull() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey(null);
    props.setVapidPrivateKey(null);
    props.setVapidSubject("mailto:test@example.com");

    WebPushTransport transport = new WebPushTransport(props);
    PushTransport.DeliveryResult result =
        transport.send("https://push.example.com/sub", "k", "a", "{}");

    assertThat(result.statusCode()).isEqualTo(0);
    assertThat(result.isSuccess()).isFalse();
  }

  @Test
  void deliveryResultIsSuccessFor2xx() {
    assertThat(new PushTransport.DeliveryResult(200).isSuccess()).isTrue();
    assertThat(new PushTransport.DeliveryResult(201).isSuccess()).isTrue();
    assertThat(new PushTransport.DeliveryResult(299).isSuccess()).isTrue();
  }

  @Test
  void deliveryResultIsNotSuccessForNon2xx() {
    assertThat(new PushTransport.DeliveryResult(199).isSuccess()).isFalse();
    assertThat(new PushTransport.DeliveryResult(300).isSuccess()).isFalse();
    assertThat(new PushTransport.DeliveryResult(404).isSuccess()).isFalse();
    assertThat(new PushTransport.DeliveryResult(500).isSuccess()).isFalse();
    assertThat(new PushTransport.DeliveryResult(0).isSuccess()).isFalse();
  }

  @Test
  void deliveryResultIsGoneFor404And410() {
    assertThat(new PushTransport.DeliveryResult(404).isGone()).isTrue();
    assertThat(new PushTransport.DeliveryResult(410).isGone()).isTrue();
  }

  @Test
  void deliveryResultIsNotGoneForOtherStatuses() {
    assertThat(new PushTransport.DeliveryResult(200).isGone()).isFalse();
    assertThat(new PushTransport.DeliveryResult(403).isGone()).isFalse();
    assertThat(new PushTransport.DeliveryResult(500).isGone()).isFalse();
    assertThat(new PushTransport.DeliveryResult(0).isGone()).isFalse();
  }
}
