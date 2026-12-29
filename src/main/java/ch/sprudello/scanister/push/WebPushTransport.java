package ch.sprudello.scanister.push;

import java.security.Security;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.springframework.stereotype.Component;

@Component
public class WebPushTransport implements PushTransport {

  private static final String FALLBACK_SUBJECT = "mailto:you@example.com";

  private final PushProperties props;

  public WebPushTransport(PushProperties props) {
    this.props = props;
  }

  @Override
  public DeliveryResult send(String endpoint, String p256dh, String auth, String payload) {
    if (isBlank(props.getVapidPublicKey()) || isBlank(props.getVapidPrivateKey())) {
      return new DeliveryResult(0);
    }
    if (Security.getProvider("BC") == null) {
      Security.addProvider(new BouncyCastleProvider());
    }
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
      org.apache.http.HttpResponse response = webPush.send(notification);
      return new DeliveryResult(response.getStatusLine().getStatusCode());
    } catch (Exception e) {
      return new DeliveryResult(0);
    }
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }
}
