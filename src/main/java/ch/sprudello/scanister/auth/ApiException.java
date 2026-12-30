package ch.sprudello.scanister.auth;

import java.util.Map;
import org.springframework.http.HttpStatus;

public class ApiException extends RuntimeException {

  private final HttpStatus status;
  private final String code;
  private final Long retryAfterSeconds;
  private final Map<String, Object> details;

  public ApiException(HttpStatus status, String code, String message) {
    this(status, code, message, (Long) null);
  }

  public ApiException(HttpStatus status, String code, String message, Long retryAfterSeconds) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.details = null;
  }

  /** Creates an exception whose {@code details} entries are added to the JSON error object. */
  public ApiException(HttpStatus status, String code, String message, Map<String, Object> details) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = null;
    this.details = details;
  }

  /** Convenience factory for an exception with error details. */
  public static ApiException withDetails(
      HttpStatus status, String code, String message, Map<String, Object> details) {
    return new ApiException(status, code, message, details);
  }

  public HttpStatus getStatus() {
    return status;
  }

  public String getCode() {
    return code;
  }

  public Long getRetryAfterSeconds() {
    return retryAfterSeconds;
  }

  /** Optional extra entries merged into the JSON {@code error} object; may be null. */
  public Map<String, Object> getDetails() {
    return details;
  }
}
