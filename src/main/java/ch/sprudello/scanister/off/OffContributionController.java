package ch.sprudello.scanister.off;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.AuthContext;
import ch.sprudello.scanister.auth.AuthUser;
import ch.sprudello.scanister.auth.ClientIpResolver;
import ch.sprudello.scanister.auth.RateLimiter;
import ch.sprudello.scanister.common.JsonBody;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Opt-in Open Food Facts contribution endpoints (ADR-016). Auth required; POST rate-limited. */
@RestController
@RequestMapping("/api/catalog/editions/{id}/off-contribution")
public class OffContributionController {

  private static final int MAX_CONTRIBUTIONS_PER_MINUTE = 15;

  private final OffContributionService service;
  private final RateLimiter rateLimiter;
  private final ClientIpResolver clientIpResolver;
  private final OffProperties properties;

  public OffContributionController(
      OffContributionService service,
      RateLimiter rateLimiter,
      ClientIpResolver clientIpResolver,
      OffProperties properties) {
    this.service = service;
    this.rateLimiter = rateLimiter;
    this.clientIpResolver = clientIpResolver;
    this.properties = properties;
  }

  @GetMapping
  public ResponseEntity<Map<String, Object>> status(
      @PathVariable String id, HttpServletRequest request) {
    AuthContext.require(request);
    if (!properties.isEnabled()) {
      // Disabled short-circuits before edition validation and never charges quota.
      OffContributionService.Status disabled = service.status(id);
      return statusResponse(disabled);
    }
    service.validateEdition(id);
    charge(request, 1);
    return statusResponse(service.status(id));
  }

  private ResponseEntity<Map<String, Object>> statusResponse(OffContributionService.Status status) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("enabled", status.enabled());
    body.put("eligible", status.eligible());
    body.put("reason", status.reason());
    return ResponseEntity.ok(body);
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> contribute(
      @PathVariable String id,
      @RequestBody(required = false) String rawBody,
      HttpServletRequest request) {
    AuthUser user = AuthContext.require(request);
    if (rawBody == null || rawBody.isBlank()) {
      throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Request body is required");
    }
    Map<String, Object> body = JsonBody.parse(rawBody);

    String sizeRaw = JsonBody.strictString(body, "size");
    if (sizeRaw == null || sizeRaw.trim().isEmpty() || sizeRaw.trim().length() > 50) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST,
          "VALIDATION_ERROR",
          "Size is required and must be at most 50 characters");
    }
    Boolean includePhoto = strictBool(body, "includePhoto");
    if (includePhoto == null) {
      includePhoto = false;
    }
    String photoId = JsonBody.strictString(body, "photoId");
    Boolean photoConsent = strictBool(body, "photoConsent");
    if (includePhoto) {
      if (photoId == null || photoId.isBlank()) {
        throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "A photo is required");
      }
      if (!Boolean.TRUE.equals(photoConsent)) {
        throw new ApiException(
            HttpStatus.BAD_REQUEST, "PHOTO_CONSENT_REQUIRED", "Photo consent is required");
      }
    }

    if (!properties.isEnabled()) {
      // Disabled short-circuits before edition validation and never charges quota.
      OffContributionService.ContributionResult disabled =
          service.contribute(
              id,
              user,
              new OffContributionService.ContributionRequest(
                  sizeRaw.trim(), includePhoto, photoId));
      return contributionResponse(disabled);
    }
    service.validateEdition(id);
    // Validate and re-encode the photo before charging quota or making any
    // OFF call: ownership/cluster/consent errors consume no budget.
    byte[] preparedJpeg = null;
    if (includePhoto) {
      preparedJpeg = service.preparePhoto(id, user, photoId);
    }
    // Charge the maximum outbound OFF requests this POST may cause
    // (preflight + create [+ image]) against the shared 15/min/IP budget.
    charge(request, includePhoto ? 3 : 2);
    OffContributionService.ContributionResult result =
        service.contribute(
            id,
            user,
            new OffContributionService.ContributionRequest(sizeRaw.trim(), includePhoto, photoId),
            preparedJpeg);
    return contributionResponse(result);
  }

  private ResponseEntity<Map<String, Object>> contributionResponse(
      OffContributionService.ContributionResult result) {
    Map<String, Object> response = new LinkedHashMap<>();
    response.put("status", result.status());
    if (result.message() != null && !result.message().isBlank()) {
      response.put("message", result.message());
    }
    return ResponseEntity.ok(response);
  }

  /** Charges {@code cost} units of the shared 15/min/IP outbound budget; 429 when exceeded. */
  private void charge(HttpServletRequest request, int cost) {
    String key = "off-contribution:" + clientIpResolver.resolve(request);
    if (!rateLimiter.tryAcquire(key, MAX_CONTRIBUTIONS_PER_MINUTE, 60, cost)) {
      long retryAfter = rateLimiter.retryAfterSeconds(key, MAX_CONTRIBUTIONS_PER_MINUTE, 60, cost);
      throw new ApiException(
          HttpStatus.TOO_MANY_REQUESTS,
          "RATE_LIMITED",
          "Too many contribution attempts",
          retryAfter);
    }
  }

  private static Boolean strictBool(Map<String, Object> body, String key) {
    if (!body.containsKey(key) || body.get(key) == null) {
      return null;
    }
    Object value = body.get(key);
    if (!(value instanceof Boolean b)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Field " + key + " must be a boolean");
    }
    return b;
  }
}
