package ch.sprudello.scanister.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.sprudello.scanister.auth.ApiException;
import jakarta.servlet.ServletInputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;

class JsonBodyTest {

  @Test
  void readParsesNormalJsonObject() throws IOException {
    MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/auth/setup");
    request.setContent("{\"name\":\"Ada\",\"count\":2}".getBytes(StandardCharsets.UTF_8));

    Map<String, Object> body = JsonBody.read(request);

    assertThat(body).containsEntry("name", "Ada").containsEntry("count", 2);
  }

  @Test
  void readBlankOrEmptyBodyYieldsEmptyMap() throws IOException {
    MockHttpServletRequest blank = new MockHttpServletRequest("POST", "/api/auth/setup");
    blank.setContent("   ".getBytes(StandardCharsets.UTF_8));
    assertThat(JsonBody.read(blank)).isEmpty();

    MockHttpServletRequest empty = new MockHttpServletRequest("POST", "/api/auth/setup");
    assertThat(JsonBody.read(empty)).isEmpty();
  }

  @Test
  void readRejectsDeclaredContentLengthOverCapWithoutReadingBody() {
    // getInputStream()/getReader() fail the test if the body is read at all, so a pass
    // proves the declared-length rejection happens before any read.
    MockHttpServletRequest request =
        new UnreadableDeclaredLengthRequest(
            "POST", "/api/auth/setup", JsonBody.MAX_BODY_BYTES + 1L);

    assertThatThrownBy(() -> JsonBody.read(request))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getCode()).isEqualTo("INVALID_REQUEST");
              assertThat(e.getMessage()).isEqualTo("Request body too large");
            });
  }

  @Test
  void readRejectsChunkedBodyOverCap() {
    MockHttpServletRequest request = new DeclaredLengthRequest("POST", "/api/auth/setup", -1L);
    request.setContent("x".repeat(JsonBody.MAX_BODY_BYTES + 1).getBytes(StandardCharsets.UTF_8));

    assertThatThrownBy(() -> JsonBody.read(request))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getCode()).isEqualTo("INVALID_REQUEST");
              assertThat(e.getMessage()).isEqualTo("Request body too large");
            });
  }

  @Test
  void readAcceptsBodyExactlyAtCap() throws IOException {
    String prefix = "{\"data\":\"";
    String suffix = "\"}";
    String json =
        prefix + "x".repeat(JsonBody.MAX_BODY_BYTES - prefix.length() - suffix.length()) + suffix;
    assertThat(json).hasSize(JsonBody.MAX_BODY_BYTES);

    MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/auth/setup");
    request.setContent(json.getBytes(StandardCharsets.UTF_8));

    Map<String, Object> body = JsonBody.read(request);

    assertThat(body).containsKey("data");
  }

  @Test
  void readBoundedAcceptsExactlyMaxAndRejectsMaxPlusOne() throws IOException {
    MockHttpServletRequest atMax = new MockHttpServletRequest("POST", "/api/auth/setup");
    atMax.setContent("0123456789".getBytes(StandardCharsets.UTF_8));
    assertThat(JsonBody.readBounded(atMax, 10)).isEqualTo("0123456789");

    MockHttpServletRequest overMax = new MockHttpServletRequest("POST", "/api/auth/setup");
    overMax.setContent("0123456789!".getBytes(StandardCharsets.UTF_8));
    assertThatThrownBy(() -> JsonBody.readBounded(overMax, 10))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getCode()).isEqualTo("INVALID_REQUEST");
              assertThat(e.getMessage()).isEqualTo("Request body too large");
            });
  }

  @Test
  void readBoundedMutationCapBoundary750000() throws IOException {
    MockHttpServletRequest atMax =
        new DeclaredLengthRequest("POST", "/api/sync/mutations", 750_000L);
    atMax.setContent("x".repeat(750_000).getBytes(StandardCharsets.UTF_8));
    assertThat(JsonBody.readBounded(atMax, 750_000)).hasSize(750_000);

    MockHttpServletRequest overMax =
        new DeclaredLengthRequest("POST", "/api/sync/mutations", 750_001L);
    overMax.setContent("x".repeat(750_001).getBytes(StandardCharsets.UTF_8));
    assertThatThrownBy(() -> JsonBody.readBounded(overMax, 750_000))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getCode()).isEqualTo("INVALID_REQUEST");
              assertThat(e.getMessage()).isEqualTo("Request body too large");
            });
  }

  @Test
  void readBoundedRejectsDeclaredLengthOverCustomMax() {
    MockHttpServletRequest request = new DeclaredLengthRequest("POST", "/api/auth/setup", 11L);
    request.setContent("0123456789".getBytes(StandardCharsets.UTF_8));

    assertThatThrownBy(() -> JsonBody.readBounded(request, 10))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getCode()).isEqualTo("INVALID_REQUEST");
              assertThat(e.getMessage()).isEqualTo("Request body too large");
            });
  }

  /** Request that fails if its body is read, with an independent declared length. */
  private static final class UnreadableDeclaredLengthRequest extends MockHttpServletRequest {

    private final long declaredLength;

    UnreadableDeclaredLengthRequest(String method, String requestUri, long declaredLength) {
      super(method, requestUri);
      this.declaredLength = declaredLength;
    }

    @Override
    public long getContentLengthLong() {
      return declaredLength;
    }

    @Override
    public ServletInputStream getInputStream() {
      throw new AssertionError("body must not be read");
    }

    @Override
    public BufferedReader getReader() {
      throw new AssertionError("body must not be read");
    }
  }

  /** Mock request whose declared length is independent of its actual content. */
  private static final class DeclaredLengthRequest extends MockHttpServletRequest {

    private final long declaredLength;

    DeclaredLengthRequest(String method, String requestUri, long declaredLength) {
      super(method, requestUri);
      this.declaredLength = declaredLength;
    }

    @Override
    public long getContentLengthLong() {
      return declaredLength;
    }
  }
}
