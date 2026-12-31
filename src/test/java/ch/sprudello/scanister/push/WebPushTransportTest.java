package ch.sprudello.scanister.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.Security;
import java.security.interfaces.ECPrivateKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.bouncycastle.jce.interfaces.ECPublicKey;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.bouncycastle.util.BigIntegers;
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
  void sendMapsFakeServerStatusCodes() throws Exception {
    FakePushServer server = new FakePushServer();
    server.start();
    try {
      WebPushTransport transport = new WebPushTransport(validProps());
      String endpoint = server.endpoint();

      server.status.set(201);
      PushTransport.DeliveryResult created = transport.send(endpoint, SUB_P256DH, SUB_AUTH, "{}");
      assertThat(created.statusCode()).isEqualTo(201);
      assertThat(created.isSuccess()).isTrue();
      assertThat(server.lastContentEncoding.get()).isEqualTo("aes128gcm");
      assertThat(server.lastAuthorization.get().toLowerCase(java.util.Locale.ROOT))
          .startsWith("vapid ");

      server.status.set(410);
      PushTransport.DeliveryResult gone = transport.send(endpoint, SUB_P256DH, SUB_AUTH, "{}");
      assertThat(gone.statusCode()).isEqualTo(410);
      assertThat(gone.isGone()).isTrue();

      server.status.set(404);
      PushTransport.DeliveryResult notFound = transport.send(endpoint, SUB_P256DH, SUB_AUTH, "{}");
      assertThat(notFound.statusCode()).isEqualTo(404);
      assertThat(notFound.isGone()).isTrue();

      server.status.set(500);
      PushTransport.DeliveryResult failure = transport.send(endpoint, SUB_P256DH, SUB_AUTH, "{}");
      assertThat(failure.statusCode()).isEqualTo(500);
      assertThat(failure.isSuccess()).isFalse();
      assertThat(failure.isGone()).isFalse();
    } finally {
      server.stop();
    }
  }

  @Test
  void sendReturnsZeroWhenKeysAreInvalid() {
    PushProperties props = new PushProperties();
    props.setVapidPublicKey("not-a-key");
    props.setVapidPrivateKey("not-a-key");
    props.setVapidSubject("mailto:test@example.com");

    WebPushTransport transport = new WebPushTransport(props);
    PushTransport.DeliveryResult result =
        transport.send("https://push.example.com/sub", SUB_P256DH, SUB_AUTH, "{}");

    assertThat(result.statusCode()).isEqualTo(0);
  }

  private static final String SUB_P256DH;
  private static final String SUB_AUTH;

  static {
    try {
      ensureBouncyCastle();
      KeyPair subscriber = generateEcKeyPair();
      SUB_P256DH = encodePublic(subscriber);
      byte[] auth = new byte[16];
      new SecureRandom().nextBytes(auth);
      SUB_AUTH = Base64.getUrlEncoder().withoutPadding().encodeToString(auth);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot generate test keys", e);
    }
  }

  private static PushProperties validProps() throws Exception {
    ensureBouncyCastle();
    KeyPair vapid = generateEcKeyPair();
    PushProperties props = new PushProperties();
    props.setVapidPublicKey(encodePublic(vapid));
    props.setVapidPrivateKey(
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(
                BigIntegers.asUnsignedByteArray(((ECPrivateKey) vapid.getPrivate()).getS())));
    props.setVapidSubject("mailto:test@example.com");
    return props;
  }

  private static void ensureBouncyCastle() {
    if (Security.getProvider("BC") == null) {
      Security.addProvider(new BouncyCastleProvider());
    }
  }

  private static KeyPair generateEcKeyPair() throws Exception {
    KeyPairGenerator generator = KeyPairGenerator.getInstance("ECDH", "BC");
    generator.initialize(new ECGenParameterSpec("prime256v1"));
    return generator.generateKeyPair();
  }

  private static String encodePublic(KeyPair keyPair) {
    byte[] encoded = ((ECPublicKey) keyPair.getPublic()).getQ().getEncoded(false);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(encoded);
  }

  @Test
  void sendReturnsZeroOnResponseWaitTimeout() throws Exception {
    FakePushServer server = new FakePushServer();
    server.start();
    try {
      server.stall = true;
      WebPushTransport transport = new WebPushTransport(validProps(), 150L);
      PushTransport.DeliveryResult result =
          transport.send(server.endpoint(), SUB_P256DH, SUB_AUTH, "{}");
      assertThat(result.statusCode()).isEqualTo(0);
    } finally {
      server.stallLatch.countDown();
      server.stop();
    }
  }

  /** Local-only HTTP server standing in for a push service; never contacts the network. */
  private static final class FakePushServer {
    final AtomicInteger status = new AtomicInteger(201);
    final AtomicReference<String> lastContentEncoding = new AtomicReference<>();
    final AtomicReference<String> lastAuthorization = new AtomicReference<>();
    final CountDownLatch stallLatch = new CountDownLatch(1);
    volatile boolean stall;
    private HttpServer server;

    void start() throws IOException {
      server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      server.createContext(
          "/",
          exchange -> {
            lastContentEncoding.set(exchange.getRequestHeaders().getFirst("Content-Encoding"));
            lastAuthorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            try (InputStream in = exchange.getRequestBody()) {
              in.readAllBytes();
            }
            if (stall) {
              // Simulate a slow push service; released by the test in finally.
              try {
                stallLatch.await(10, TimeUnit.SECONDS);
              } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
              }
            }
            exchange.sendResponseHeaders(status.get(), -1);
            exchange.close();
          });
      server.start();
    }

    String endpoint() {
      return "http://127.0.0.1:" + server.getAddress().getPort() + "/push";
    }

    void stop() {
      if (server != null) {
        server.stop(0);
      }
    }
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
