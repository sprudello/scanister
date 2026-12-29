package ch.sprudello.scanister.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "scanister.auth")
public class AuthProperties {

  private String publicOrigin;
  private String webauthnRpId;
  private String webauthnAllowedOrigins;
  private int sessionTtlHours;
  private int inviteTtlHours;
  private int recoveryTtlMinutes;
  private int rateLimitMaxFailures;
  private int rateLimitWindowSeconds;
  private boolean cookieSecure;
  private boolean cookieTrustForwardedHeaders;
  private boolean trustProxyHeaders;

  public String getPublicOrigin() {
    return publicOrigin;
  }

  public void setPublicOrigin(String publicOrigin) {
    this.publicOrigin = publicOrigin;
  }

  public String getWebauthnRpId() {
    return webauthnRpId;
  }

  public void setWebauthnRpId(String webauthnRpId) {
    this.webauthnRpId = webauthnRpId;
  }

  public String getWebauthnAllowedOrigins() {
    return webauthnAllowedOrigins;
  }

  public void setWebauthnAllowedOrigins(String webauthnAllowedOrigins) {
    this.webauthnAllowedOrigins = webauthnAllowedOrigins;
  }

  public int getSessionTtlHours() {
    return sessionTtlHours;
  }

  public void setSessionTtlHours(int sessionTtlHours) {
    this.sessionTtlHours = sessionTtlHours;
  }

  public int getInviteTtlHours() {
    return inviteTtlHours;
  }

  public void setInviteTtlHours(int inviteTtlHours) {
    this.inviteTtlHours = inviteTtlHours;
  }

  public int getRecoveryTtlMinutes() {
    return recoveryTtlMinutes;
  }

  public void setRecoveryTtlMinutes(int recoveryTtlMinutes) {
    this.recoveryTtlMinutes = recoveryTtlMinutes;
  }

  public int getRateLimitMaxFailures() {
    return rateLimitMaxFailures;
  }

  public void setRateLimitMaxFailures(int rateLimitMaxFailures) {
    this.rateLimitMaxFailures = rateLimitMaxFailures;
  }

  public int getRateLimitWindowSeconds() {
    return rateLimitWindowSeconds;
  }

  public void setRateLimitWindowSeconds(int rateLimitWindowSeconds) {
    this.rateLimitWindowSeconds = rateLimitWindowSeconds;
  }

  public boolean isCookieSecure() {
    return cookieSecure;
  }

  public void setCookieSecure(boolean cookieSecure) {
    this.cookieSecure = cookieSecure;
  }

  public boolean isCookieTrustForwardedHeaders() {
    return cookieTrustForwardedHeaders;
  }

  public void setCookieTrustForwardedHeaders(boolean cookieTrustForwardedHeaders) {
    this.cookieTrustForwardedHeaders = cookieTrustForwardedHeaders;
  }

  public boolean isTrustProxyHeaders() {
    return trustProxyHeaders;
  }

  public void setTrustProxyHeaders(boolean trustProxyHeaders) {
    this.trustProxyHeaders = trustProxyHeaders;
  }
}
