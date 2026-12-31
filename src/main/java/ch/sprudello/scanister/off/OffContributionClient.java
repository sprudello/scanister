package ch.sprudello.scanister.off;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import org.springframework.stereotype.Component;

/**
 * Minimal Open Food Facts API v3 client for opt-in contributions only (ADR-016). Bounded timeouts,
 * no retries, never logs request bodies, headers or credentials. Reads are preflight-only; writes
 * are create-only in effect because the service preflights first.
 */
@Component
public class OffContributionClient {

  public enum Preflight {
    EXISTS,
    ABSENT,
    UNAVAILABLE
  }

  public enum WriteOutcome {
    SENT,
    ALREADY_EXISTS,
    FAILED
  }

  private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);
  private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(8);

  private final OffProperties properties;
  private final HttpClient httpClient;

  public OffContributionClient(OffProperties properties) {
    this.properties = properties;
    this.httpClient = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();
  }

  public Preflight preflight(String code) {
    try {
      Response response = request("GET", productPath(code), null);
      if (response.status() == 200) {
        return Preflight.EXISTS;
      }
      if (response.status() == 404) {
        return Preflight.ABSENT;
      }
      return Preflight.UNAVAILABLE;
    } catch (IOException | RuntimeException e) {
      return Preflight.UNAVAILABLE;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return Preflight.UNAVAILABLE;
    }
  }

  public WriteOutcome createProduct(
      String code, String productName, String brandName, String quantity, String appUuid) {
    // OFF API v3 write semantics (APIProductWrite.pm): language fields need a
    // 2-letter suffix (product_name_en), tags fields are arrays (brands_tags),
    // and only quantity/lang are simple fields. Bare product_name/brands are
    // flagged as unrecognized_field warnings and ignored.
    String productJson =
        "{\"lang\":\"en\",\"product_name_en\":"
            + json(productName)
            + ",\"brands_tags\":["
            + json(brandName)
            + "],\"quantity\":"
            + json(quantity)
            + "}";
    String body =
        authJson(appUuid) + ",\"lc\":\"en\",\"tags_lc\":\"en\",\"product\":" + productJson + "}";
    try {
      Response response = request("PATCH", productPath(code), body);
      return classify(response);
    } catch (IOException | RuntimeException e) {
      return WriteOutcome.FAILED;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return WriteOutcome.FAILED;
    }
  }

  public WriteOutcome uploadImage(String code, byte[] jpegBytes, String appUuid) {
    // OFF expects selected as an object keyed by image type then language:
    // {"front":{"en":{}}} (imgid is assigned by the server on upload).
    String body =
        authJson(appUuid)
            + ",\"lc\":\"en\",\"image_data_base64\":"
            + json(Base64.getEncoder().encodeToString(jpegBytes))
            + ",\"selected\":{\"front\":{\"en\":{}}}}";
    try {
      Response response = request("POST", productPath(code) + "/images", body);
      return classify(response);
    } catch (IOException | RuntimeException e) {
      return WriteOutcome.FAILED;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return WriteOutcome.FAILED;
    }
  }

  private WriteOutcome classify(Response response) {
    if (response.status() == 409) {
      return WriteOutcome.ALREADY_EXISTS;
    }
    if (response.status() >= 200 && response.status() < 300) {
      String status = extractStatus(response.body());
      if ("failure".equals(status) && response.body().toLowerCase().contains("already exists")) {
        return WriteOutcome.ALREADY_EXISTS;
      }
      // Only a clean "success" counts: success_with_warnings / success_with_errors
      // mean some fields were ignored or rejected (e.g. unrecognized_field), so
      // claiming success would hide a partial write.
      if ("success".equals(status)
          && !hasNonEmptyArray(response.body(), "warnings")
          && !hasNonEmptyArray(response.body(), "errors")
          && !response.body().contains("unrecognized_field")) {
        return WriteOutcome.SENT;
      }
      return WriteOutcome.FAILED;
    }
    return WriteOutcome.FAILED;
  }

  /** True when the JSON body has a non-empty array under {@code key}. */
  private static boolean hasNonEmptyArray(String body, String key) {
    int idx = body.indexOf("\"" + key + "\"");
    if (idx < 0) {
      return false;
    }
    int bracket = body.indexOf('[', idx);
    if (bracket < 0) {
      return false;
    }
    int i = bracket + 1;
    while (i < body.length() && Character.isWhitespace(body.charAt(i))) {
      i++;
    }
    return i < body.length() && body.charAt(i) != ']';
  }

  private String authJson(String appUuid) {
    return "{\"user_id\":"
        + json(properties.getWriteUserId())
        + ",\"password\":"
        + json(properties.getWritePassword())
        + ",\"app_name\":"
        + json(properties.getAppName())
        + ",\"app_version\":"
        + json(properties.getAppVersion())
        + ",\"app_uuid\":"
        + json(appUuid);
  }

  private String productPath(String code) {
    return "/api/v3/product/" + URLEncoder.encode(code, StandardCharsets.UTF_8);
  }

  private Response request(String method, String path, String body)
      throws IOException, InterruptedException {
    String base = properties.getWriteBaseUrl();
    while (base.endsWith("/")) {
      base = base.substring(0, base.length() - 1);
    }
    HttpRequest.Builder builder =
        HttpRequest.newBuilder(URI.create(base + path))
            .timeout(REQUEST_TIMEOUT)
            .header(
                "User-Agent",
                properties.getAppName()
                    + "/"
                    + properties.getAppVersion()
                    + " ("
                    + properties.getContact()
                    + ")");
    if (properties.getWriteBasicAuth() != null && !properties.getWriteBasicAuth().isBlank()) {
      builder.header(
          "Authorization",
          "Basic "
              + Base64.getEncoder()
                  .encodeToString(properties.getWriteBasicAuth().getBytes(StandardCharsets.UTF_8)));
    }
    if (body == null) {
      builder.method(method, HttpRequest.BodyPublishers.noBody());
    } else {
      builder
          .header("Content-Type", "application/json; charset=utf-8")
          .method(method, HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
    }
    HttpResponse<String> response =
        httpClient.send(
            builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    return new Response(response.statusCode(), response.body() == null ? "" : response.body());
  }

  private static String extractStatus(String body) {
    if (body == null) {
      return "";
    }
    int idx = body.indexOf("\"status\"");
    if (idx < 0) {
      return "";
    }
    int colon = body.indexOf(':', idx);
    if (colon < 0) {
      return "";
    }
    int start = body.indexOf('"', colon);
    if (start < 0) {
      return "";
    }
    int end = body.indexOf('"', start + 1);
    return end < 0 ? "" : body.substring(start + 1, end);
  }

  private static String json(String value) {
    if (value == null) {
      return "null";
    }
    StringBuilder out = new StringBuilder("\"");
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      switch (c) {
        case '"' -> out.append("\\\"");
        case '\\' -> out.append("\\\\");
        case '\n' -> out.append("\\n");
        case '\r' -> out.append("\\r");
        case '\t' -> out.append("\\t");
        default -> {
          if (c < 0x20) {
            out.append(String.format("\\u%04x", (int) c));
          } else {
            out.append(c);
          }
        }
      }
    }
    return out.append('"').toString();
  }

  private record Response(int status, String body) {}
}
