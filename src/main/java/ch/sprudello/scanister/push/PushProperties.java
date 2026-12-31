package ch.sprudello.scanister.push;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "scanister.push")
public class PushProperties {

  private String vapidPublicKey;
  private String vapidPrivateKey;
  private String vapidSubject;
  private long cooldownMinutes = 15;

  public String getVapidPublicKey() {
    return vapidPublicKey;
  }

  public void setVapidPublicKey(String vapidPublicKey) {
    this.vapidPublicKey = vapidPublicKey;
  }

  public String getVapidPrivateKey() {
    return vapidPrivateKey;
  }

  public void setVapidPrivateKey(String vapidPrivateKey) {
    this.vapidPrivateKey = vapidPrivateKey;
  }

  public String getVapidSubject() {
    return vapidSubject;
  }

  public void setVapidSubject(String vapidSubject) {
    this.vapidSubject = vapidSubject;
  }

  public long getCooldownMinutes() {
    return cooldownMinutes;
  }

  public void setCooldownMinutes(long cooldownMinutes) {
    this.cooldownMinutes = cooldownMinutes;
  }
}
