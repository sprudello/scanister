package ch.sprudello.scanister.off;

import jakarta.annotation.PostConstruct;
import java.net.URI;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Open Food Facts contribution settings (ADR-016). Credentials are env-only and never logged. */
@ConfigurationProperties(prefix = "scanister.off")
public class OffProperties {

  private String writeUserId = "";
  private String writePassword = "";
  private String writeBaseUrl = "https://world.openfoodfacts.org";
  private String appName = "Scanister";
  private String appVersion = "1.0";

  /** Contact shown in the User-Agent, e.g. an email address. Never logged. */
  private String contact = "";

  /** Optional HTTP Basic credentials (user:password) for the staging server only. */
  private String writeBasicAuth = "";

  public boolean isEnabled() {
    return writeUserId != null
        && !writeUserId.isBlank()
        && writePassword != null
        && !writePassword.isBlank();
  }

  @PostConstruct
  void validate() {
    String base =
        writeBaseUrl == null || writeBaseUrl.isBlank()
            ? "https://world.openfoodfacts.org"
            : writeBaseUrl.trim();
    URI uri;
    try {
      uri = URI.create(base);
    } catch (IllegalArgumentException e) {
      throw new IllegalStateException("Invalid scanister.off.write-base-url");
    }
    if (!uri.isAbsolute()
        || !("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))
        || uri.getHost() == null
        || uri.getUserInfo() != null) {
      throw new IllegalStateException("Invalid scanister.off.write-base-url");
    }
    if (writeBaseUrl == null || writeBaseUrl.isBlank()) {
      writeBaseUrl = base;
    } else {
      writeBaseUrl = base;
    }
    if (appName == null || appName.isBlank()) {
      appName = "Scanister";
    }
    if (appVersion == null || appVersion.isBlank()) {
      appVersion = "1.0";
    }
    if (contact == null || contact.isBlank()) {
      contact = "scanister@example.invalid";
    }
    if (writeBasicAuth != null && !writeBasicAuth.isBlank()) {
      String basic = writeBasicAuth.trim();
      int colon = basic.indexOf(':');
      if (colon <= 0
          || colon == basic.length() - 1
          || basic.chars().anyMatch(c -> Character.isWhitespace(c) || c < 0x20)) {
        throw new IllegalStateException("Invalid scanister.off.write-basic-auth");
      }
      writeBasicAuth = basic;
    } else {
      writeBasicAuth = "";
    }
  }

  public String getWriteUserId() {
    return writeUserId;
  }

  public void setWriteUserId(String writeUserId) {
    this.writeUserId = writeUserId;
  }

  public String getWritePassword() {
    return writePassword;
  }

  public void setWritePassword(String writePassword) {
    this.writePassword = writePassword;
  }

  public String getWriteBaseUrl() {
    return writeBaseUrl;
  }

  public void setWriteBaseUrl(String writeBaseUrl) {
    this.writeBaseUrl = writeBaseUrl;
  }

  public String getAppName() {
    return appName;
  }

  public void setAppName(String appName) {
    this.appName = appName;
  }

  public String getAppVersion() {
    return appVersion;
  }

  public void setAppVersion(String appVersion) {
    this.appVersion = appVersion;
  }

  public String getContact() {
    return contact;
  }

  public void setContact(String contact) {
    this.contact = contact;
  }

  public String getWriteBasicAuth() {
    return writeBasicAuth;
  }

  public void setWriteBasicAuth(String writeBasicAuth) {
    this.writeBasicAuth = writeBasicAuth;
  }
}
