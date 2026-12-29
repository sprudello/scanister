package ch.sprudello.scanister.push;

public interface PushTransport {

  DeliveryResult send(String endpoint, String p256dh, String auth, String payload);

  record DeliveryResult(int statusCode) {
    public boolean isSuccess() {
      return statusCode >= 200 && statusCode < 300;
    }

    public boolean isGone() {
      return statusCode == 404 || statusCode == 410;
    }
  }
}
