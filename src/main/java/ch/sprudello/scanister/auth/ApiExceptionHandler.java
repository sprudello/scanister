package ch.sprudello.scanister.auth;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;

@RestControllerAdvice
public class ApiExceptionHandler {

  @ExceptionHandler(ApiException.class)
  public ResponseEntity<Map<String, Object>> handleApiException(ApiException e) {
    Map<String, Object> error = new LinkedHashMap<>();
    error.put("code", e.getCode());
    error.put("message", e.getMessage() != null ? e.getMessage() : "");
    if (e.getDetails() != null) {
      for (Map.Entry<String, Object> entry : e.getDetails().entrySet()) {
        if (!error.containsKey(entry.getKey())) {
          error.put(entry.getKey(), entry.getValue());
        }
      }
    }

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("error", error);

    ResponseEntity.BodyBuilder builder = ResponseEntity.status(e.getStatus());
    if (e.getRetryAfterSeconds() != null) {
      builder = builder.header("Retry-After", String.valueOf(e.getRetryAfterSeconds()));
    }
    return builder.body(body);
  }

  @ExceptionHandler(MaxUploadSizeExceededException.class)
  public ResponseEntity<Map<String, Object>> handleMaxUploadSizeExceeded(
      MaxUploadSizeExceededException e) {
    Map<String, Object> error = new LinkedHashMap<>();
    error.put("code", "PHOTO_TOO_LARGE");
    error.put("message", "The photo is too large. Please choose a smaller photo.");

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("error", error);

    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
  }

  @ExceptionHandler(MultipartException.class)
  public ResponseEntity<Map<String, Object>> handleMultipartException(MultipartException e) {
    Map<String, Object> error = new LinkedHashMap<>();
    error.put("code", "INVALID_REQUEST");
    error.put("message", "");

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("error", error);

    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
  }

  @ExceptionHandler({
    HttpMessageNotReadableException.class,
    MethodArgumentTypeMismatchException.class,
    MissingServletRequestParameterException.class,
    MissingServletRequestPartException.class
  })
  public ResponseEntity<Map<String, Object>> handleBadRequest(Exception e) {
    Map<String, Object> error = new LinkedHashMap<>();
    error.put("code", "INVALID_REQUEST");
    error.put("message", "");

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("error", error);

    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
  }
}
