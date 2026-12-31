package ch.sprudello.scanister.push;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import com.webauthn4j.converter.util.ObjectConverter;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/push")
public class PushController {

  private final PushProperties props;
  private final PushService pushService;
  private final NotificationPreferencesService preferencesService;
  private final ObjectConverter objectConverter = new ObjectConverter();

  public PushController(
      PushProperties props,
      PushService pushService,
      NotificationPreferencesService preferencesService) {
    this.props = props;
    this.pushService = pushService;
    this.preferencesService = preferencesService;
  }

  @GetMapping("/preferences")
  public ResponseEntity<Map<String, Object>> getPreferences(HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(toPreferencesBody(preferencesService.get(user.id())));
  }

  @PatchMapping("/preferences")
  public ResponseEntity<Map<String, Object>> updatePreferences(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    if (rawBody == null || rawBody.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid JSON body");
    }
    Map<String, Object> body = parseBody(rawBody);
    Boolean discoveries = booleanValue(body, "discoveries");
    Boolean finds = booleanValue(body, "finds");
    Boolean achievements = booleanValue(body, "achievements");
    Boolean ranking = booleanValue(body, "ranking");
    NotificationPreferences updated =
        preferencesService.update(user.id(), discoveries, finds, achievements, ranking);
    return ResponseEntity.ok()
        .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
        .body(toPreferencesBody(updated));
  }

  private static Map<String, Object> toPreferencesBody(NotificationPreferences prefs) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("discoveries", prefs.discoveries());
    body.put("finds", prefs.finds());
    body.put("achievements", prefs.achievements());
    body.put("ranking", prefs.ranking());
    return body;
  }

  private static Boolean booleanValue(Map<String, Object> body, String key) {
    if (!body.containsKey(key)) {
      return null;
    }
    Object value = body.get(key);
    if (value instanceof Boolean bool) {
      return bool;
    }
    throw new ApiException(
        HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid notification preference: " + key);
  }

  @GetMapping("/config")
  public ResponseEntity<Map<String, Object>> getConfig(HttpServletRequest request) {
    AuthContext.require(request);
    boolean enabled = pushService.isConfigured();
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("enabled", enabled);
    body.put("publicKey", enabled ? props.getVapidPublicKey() : null);
    return ResponseEntity.ok(body);
  }

  @GetMapping("/vapid-public-key")
  public ResponseEntity<Map<String, Object>> getVapidPublicKey(HttpServletRequest request) {
    AuthContext.require(request);
    Map<String, Object> body = new LinkedHashMap<>();
    body.put(
        "publicKey",
        pushService.isConfigured()
            ? (props.getVapidPublicKey() != null ? props.getVapidPublicKey() : "")
            : "");
    return ResponseEntity.ok(body);
  }

  @PostMapping("/subscriptions")
  public ResponseEntity<Map<String, Object>> subscribe(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    if (!pushService.isConfigured()) {
      throw new ApiException(
          HttpStatus.SERVICE_UNAVAILABLE,
          "PUSH_NOT_CONFIGURED",
          "Push notifications are not configured");
    }
    Map<String, Object> body = parseBody(rawBody);

    String endpoint = getString(body, "endpoint");
    if (isBlank(endpoint)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
    }

    Object keysObj = body.get("keys");
    if (!(keysObj instanceof Map<?, ?> keysMap)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription keys");
    }
    @SuppressWarnings("unchecked")
    Map<String, Object> keys = (Map<String, Object>) keysMap;

    String p256dh = getString(keys, "p256dh");
    String auth = getString(keys, "auth");
    if (isBlank(p256dh) || isBlank(auth)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription keys");
    }

    pushService.subscribe(user, endpoint, p256dh, auth);

    Map<String, Object> response = new LinkedHashMap<>();
    response.put("ok", true);
    return ResponseEntity.ok(response);
  }

  @DeleteMapping("/subscriptions")
  public ResponseEntity<Void> unsubscribe(
      @RequestBody(required = false) String rawBody, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    Map<String, Object> body = parseBody(rawBody);

    String endpoint = getString(body, "endpoint");
    if (isBlank(endpoint)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid push subscription endpoint");
    }

    pushService.unsubscribe(user, endpoint);
    return ResponseEntity.noContent().build();
  }

  @DeleteMapping("/subscriptions/{id}")
  public ResponseEntity<Void> unsubscribeById(@PathVariable String id, HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    pushService.unsubscribeById(user, id);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/test")
  public ResponseEntity<Map<String, Object>> sendTest(HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    PushService.TestSendResult result = pushService.sendTest(user);

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("delivered", result.delivered());
    body.put("failed", result.failed());
    return ResponseEntity.ok(body);
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> parseBody(String raw) {
    if (raw == null || raw.isBlank()) {
      return Map.of();
    }
    try {
      Object parsed = objectConverter.getJsonMapper().readValue(raw, Object.class);
      if (parsed instanceof Map<?, ?> map) {
        return (Map<String, Object>) map;
      }
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body must be a JSON object");
    } catch (ApiException e) {
      throw e;
    } catch (Exception e) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Invalid JSON body");
    }
  }

  private String getString(Map<String, Object> body, String key) {
    Object value = body.get(key);
    return value instanceof String s ? s : null;
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }
}
