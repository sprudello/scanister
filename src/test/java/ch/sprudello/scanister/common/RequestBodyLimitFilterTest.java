package ch.sprudello.scanister.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.sprudello.scanister.auth.ApiException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class RequestBodyLimitFilterTest {

  private static final String TOO_LARGE_BODY =
      "{\"error\":{\"code\":\"INVALID_REQUEST\",\"message\":\"Request body too large\"}}";

  private static final String[] PUBLIC_ENDPOINTS = {
    "/api/auth/setup",
    "/api/auth/passkeys/options",
    "/api/auth/passkeys/complete",
    "/invite/sometoken/accept",
    "/recover/sometoken/complete"
  };

  @Test
  void declaredLengthOverCapIsRejectedWithoutInvokingChain() throws Exception {
    MockHttpServletRequest request =
        new DeclaredLengthRequest("POST", "/api/auth/setup", JsonBody.MAX_BODY_BYTES + 1L);
    request.setContentType("application/json");
    request.setContent("{}".getBytes(StandardCharsets.UTF_8));
    MockHttpServletResponse response = new MockHttpServletResponse();
    AtomicBoolean chainCalled = new AtomicBoolean(false);
    FilterChain chain = (req, res) -> chainCalled.set(true);

    new RequestBodyLimitFilter().doFilter(request, response, chain);

    assertThat(chainCalled).isFalse();
    assertThat(response.getStatus()).isEqualTo(HttpServletResponse.SC_BAD_REQUEST);
    assertThat(response.getContentType()).isEqualTo("application/json");
    assertThat(response.getContentAsString()).isEqualTo(TOO_LARGE_BODY);
  }

  @Test
  void allPublicEndpointsRejectDeclaredLengthOverCap() throws Exception {
    for (String uri : PUBLIC_ENDPOINTS) {
      MockHttpServletRequest request =
          new DeclaredLengthRequest("POST", uri, JsonBody.MAX_BODY_BYTES + 1L);
      request.setContentType("application/json");
      request.setContent("{}".getBytes(StandardCharsets.UTF_8));
      MockHttpServletResponse response = new MockHttpServletResponse();
      AtomicBoolean chainCalled = new AtomicBoolean(false);

      new RequestBodyLimitFilter().doFilter(request, response, (req, res) -> chainCalled.set(true));

      assertThat(chainCalled).as("chain called for %s", uri).isFalse();
      assertThat(response.getStatus())
          .as("status for %s", uri)
          .isEqualTo(HttpServletResponse.SC_BAD_REQUEST);
      assertThat(response.getContentType())
          .as("content type for %s", uri)
          .isEqualTo("application/json");
      assertThat(response.getContentAsString()).as("body for %s", uri).isEqualTo(TOO_LARGE_BODY);
    }
  }

  @Test
  void nonPostRequestToPublicPathIsPassedThroughUntouched() throws Exception {
    MockHttpServletRequest request =
        new DeclaredLengthRequest("GET", "/api/auth/setup", JsonBody.MAX_BODY_BYTES + 1L);
    request.setContent("{}".getBytes(StandardCharsets.UTF_8));
    MockHttpServletResponse response = new MockHttpServletResponse();
    AtomicReference<ServletRequest> seenRequest = new AtomicReference<>();

    new RequestBodyLimitFilter().doFilter(request, response, (req, res) -> seenRequest.set(req));

    assertThat(seenRequest.get()).isSameAs(request);
    assertThat(response.getStatus()).isEqualTo(HttpServletResponse.SC_OK);
  }

  @Test
  void chunkedBodyOverCapThrowsWhenChainReadsStream() {
    MockHttpServletRequest request = new DeclaredLengthRequest("POST", "/api/auth/setup", -1L);
    request.setContent("x".repeat(JsonBody.MAX_BODY_BYTES + 1).getBytes(StandardCharsets.UTF_8));
    MockHttpServletResponse response = new MockHttpServletResponse();
    AtomicInteger successfullyRead = new AtomicInteger();
    FilterChain chain =
        (req, res) -> {
          byte[] buffer = new byte[8192];
          int read;
          while ((read = req.getInputStream().read(buffer)) != -1) {
            successfullyRead.addAndGet(read);
          }
        };

    assertThatThrownBy(() -> new RequestBodyLimitFilter().doFilter(request, response, chain))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getCode()).isEqualTo("INVALID_REQUEST");
              assertThat(e.getMessage()).isEqualTo("Request body too large");
            });
    assertThat(successfullyRead.get()).isLessThanOrEqualTo(JsonBody.MAX_BODY_BYTES);
  }

  @Test
  void smallValidJsonBodyPassesThroughWithIdenticalBytes() throws Exception {
    byte[] content = "{\"ok\":true}".getBytes(StandardCharsets.UTF_8);
    MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/auth/setup");
    request.setContent(content);
    MockHttpServletResponse response = new MockHttpServletResponse();
    AtomicReference<byte[]> readBytes = new AtomicReference<>();
    AtomicBoolean sameStreamInstance = new AtomicBoolean(false);
    FilterChain chain =
        (req, res) -> {
          sameStreamInstance.set(req.getInputStream() == req.getInputStream());
          readBytes.set(req.getInputStream().readAllBytes());
        };

    new RequestBodyLimitFilter().doFilter(request, response, chain);

    assertThat(sameStreamInstance).isTrue();
    assertThat(readBytes.get()).isEqualTo(content);
    assertThat(response.getStatus()).isEqualTo(HttpServletResponse.SC_OK);
  }

  @Test
  void bodyExactlyAtCapPasses() throws Exception {
    MockHttpServletRequest request =
        new DeclaredLengthRequest("POST", "/api/auth/setup", JsonBody.MAX_BODY_BYTES);
    request.setContent("x".repeat(JsonBody.MAX_BODY_BYTES).getBytes(StandardCharsets.UTF_8));
    MockHttpServletResponse response = new MockHttpServletResponse();
    AtomicInteger readBytes = new AtomicInteger();
    FilterChain chain =
        (req, res) -> {
          byte[] buffer = new byte[8192];
          int read;
          while ((read = req.getInputStream().read(buffer)) != -1) {
            readBytes.addAndGet(read);
          }
        };

    new RequestBodyLimitFilter().doFilter(request, response, chain);

    assertThat(readBytes).hasValue(JsonBody.MAX_BODY_BYTES);
    assertThat(response.getStatus()).isEqualTo(HttpServletResponse.SC_OK);
  }

  @Test
  void readerOverCapThrowsWhenChainReadsReader() {
    MockHttpServletRequest request = new DeclaredLengthRequest("POST", "/api/auth/setup", -1L);
    request.setContent("x".repeat(JsonBody.MAX_BODY_BYTES + 1).getBytes(StandardCharsets.UTF_8));
    MockHttpServletResponse response = new MockHttpServletResponse();
    FilterChain chain =
        (req, res) -> {
          BufferedReader reader = req.getReader();
          while (reader.read() != -1) {
            // Drain until the bounded stream rejects the over-cap body.
          }
        };

    assertThatThrownBy(() -> new RequestBodyLimitFilter().doFilter(request, response, chain))
        .isInstanceOfSatisfying(
            ApiException.class,
            e -> {
              assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(e.getCode()).isEqualTo("INVALID_REQUEST");
              assertThat(e.getMessage()).isEqualTo("Request body too large");
            });
  }

  @Test
  void readerReturnsSameTextForSmallBody() throws Exception {
    String content = "{\"ok\":true}";
    MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/auth/setup");
    request.setContent(content.getBytes(StandardCharsets.UTF_8));
    MockHttpServletResponse response = new MockHttpServletResponse();
    AtomicReference<String> readText = new AtomicReference<>();
    AtomicBoolean sameReaderInstance = new AtomicBoolean(false);
    FilterChain chain =
        (req, res) -> {
          sameReaderInstance.set(req.getReader() == req.getReader());
          StringBuilder text = new StringBuilder();
          int value;
          while ((value = req.getReader().read()) != -1) {
            text.append((char) value);
          }
          readText.set(text.toString());
        };

    new RequestBodyLimitFilter().doFilter(request, response, chain);

    assertThat(sameReaderInstance).isTrue();
    assertThat(readText.get()).isEqualTo(content);
    assertThat(response.getStatus()).isEqualTo(HttpServletResponse.SC_OK);
  }

  @Test
  void nonPublicEndpointsAreSkippedWithOriginalRequestEvenWhenHuge() throws Exception {
    String[] nonPublicEndpoints = {"/api/catalog/brands", "/api/admin/wipe", "/api/sync/mutations"};
    for (String uri : nonPublicEndpoints) {
      byte[] content = "{}".getBytes(StandardCharsets.UTF_8);
      MockHttpServletRequest request = new DeclaredLengthRequest("POST", uri, 1_000_000L);
      request.setContentType("application/json");
      request.setContent(content);
      MockHttpServletResponse response = new MockHttpServletResponse();
      AtomicReference<ServletRequest> seenRequest = new AtomicReference<>();
      AtomicReference<byte[]> readBytes = new AtomicReference<>();
      FilterChain chain =
          (req, res) -> {
            seenRequest.set(req);
            readBytes.set(req.getInputStream().readAllBytes());
          };

      new RequestBodyLimitFilter().doFilter(request, response, chain);

      assertThat(seenRequest.get()).as("request for %s", uri).isSameAs(request);
      assertThat(readBytes.get()).as("body for %s", uri).isEqualTo(content);
      assertThat(response.getStatus())
          .as("status for %s", uri)
          .isEqualTo(HttpServletResponse.SC_OK);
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
