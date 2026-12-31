package ch.sprudello.scanister.push;

import java.security.Security;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.http.HttpResponse;
import org.apache.http.client.config.RequestConfig;
import org.apache.http.client.methods.HttpPost;
import org.apache.http.concurrent.FutureCallback;
import org.apache.http.impl.nio.client.CloseableHttpAsyncClient;
import org.apache.http.impl.nio.client.HttpAsyncClients;
import org.apache.http.util.EntityUtils;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

@Component
public class WebPushTransport implements PushTransport {

  private static final String FALLBACK_SUBJECT = "mailto:you@example.com";
  private static final int CONNECT_TIMEOUT_MS = 5000;
  private static final int SOCKET_TIMEOUT_MS = 10000;
  private static final int CONNECTION_REQUEST_TIMEOUT_MS = 5000;

  /** Bounded wait for the async response; a slow push service must never block indefinitely. */
  private static final long RESPONSE_WAIT_MS = 15000;

  private final PushProperties props;
  private final long responseWaitMs;

  @Autowired
  public WebPushTransport(PushProperties props) {
    this(props, RESPONSE_WAIT_MS);
  }

  WebPushTransport(PushProperties props, long responseWaitMs) {
    this.props = props;
    this.responseWaitMs = responseWaitMs;
  }

  @Override
  public DeliveryResult send(String endpoint, String p256dh, String auth, String payload) {
    if (isBlank(props.getVapidPublicKey()) || isBlank(props.getVapidPrivateKey())) {
      return new DeliveryResult(0);
    }
    if (Security.getProvider("BC") == null) {
      Security.addProvider(new BouncyCastleProvider());
    }
    CloseableHttpAsyncClient client = null;
    try {
      String subject =
          isBlank(props.getVapidSubject()) ? FALLBACK_SUBJECT : props.getVapidSubject();
      nl.martijndwars.webpush.PushService webPush =
          new nl.martijndwars.webpush.PushService(
              props.getVapidPublicKey(), props.getVapidPrivateKey(), subject);
      nl.martijndwars.webpush.Subscription subscription =
          new nl.martijndwars.webpush.Subscription(
              endpoint, new nl.martijndwars.webpush.Subscription.Keys(p256dh, auth));
      nl.martijndwars.webpush.Notification notification =
          new nl.martijndwars.webpush.Notification(subscription, payload);
      HttpPost httpPost =
          webPush.preparePost(notification, nl.martijndwars.webpush.Encoding.AES128GCM);

      RequestConfig requestConfig =
          RequestConfig.custom()
              .setConnectTimeout(CONNECT_TIMEOUT_MS)
              .setSocketTimeout(SOCKET_TIMEOUT_MS)
              .setConnectionRequestTimeout(CONNECTION_REQUEST_TIMEOUT_MS)
              .setRedirectsEnabled(false)
              .setMaxRedirects(0)
              .build();
      client = HttpAsyncClients.custom().setDefaultRequestConfig(requestConfig).build();
      client.start();

      AtomicInteger statusCode = new AtomicInteger(0);
      CountDownLatch latch = new CountDownLatch(1);
      client.execute(
          httpPost,
          new FutureCallback<HttpResponse>() {
            @Override
            public void completed(HttpResponse response) {
              try {
                statusCode.set(response.getStatusLine().getStatusCode());
                if (response.getEntity() != null) {
                  EntityUtils.consume(response.getEntity());
                }
              } catch (Exception ignored) {
                // Status already captured; entity cleanup is best-effort.
              } finally {
                latch.countDown();
              }
            }

            @Override
            public void failed(Exception ex) {
              latch.countDown();
            }

            @Override
            public void cancelled() {
              latch.countDown();
            }
          });
      if (!latch.await(responseWaitMs, TimeUnit.MILLISECONDS)) {
        return new DeliveryResult(0);
      }
      return new DeliveryResult(statusCode.get());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return new DeliveryResult(0);
    } catch (Exception e) {
      return new DeliveryResult(0);
    } finally {
      if (client != null) {
        try {
          client.close();
        } catch (Exception ignored) {
          // Closing is best-effort; delivery result is already decided.
        }
      }
    }
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }
}
