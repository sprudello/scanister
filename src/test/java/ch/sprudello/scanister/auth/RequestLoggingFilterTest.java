package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.FilterChain;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@ExtendWith(OutputCaptureExtension.class)
class RequestLoggingFilterTest {

  @Test
  void inviteTokenIsRedactedInLogsAndCorrelationIdEchoed(CapturedOutput output) throws Exception {
    MockMvcBuilders.standaloneSetup(new EchoController())
        .addFilters(new RequestLoggingFilter())
        .build()
        .perform(
            get("/invite/secret-token-value").header("X-Correlation-ID", "test-correlation-123"))
        .andExpect(status().isOk());

    String captured = output.getAll();
    assertThat(captured).contains("/invite/{token}");
    assertThat(captured).doesNotContain("secret-token-value");
    assertThat(captured).contains("correlation_id=test-correlation-123");
  }

  @Test
  void recoveryTokenIsRedactedInLogs(CapturedOutput output) throws Exception {
    MockMvcBuilders.standaloneSetup(new EchoController())
        .addFilters(new RequestLoggingFilter())
        .build()
        .perform(get("/recover/abc/complete"))
        .andExpect(status().isOk());

    String captured = output.getAll();
    // Structural redaction collapses everything from the recover segment onward.
    assertThat(captured).contains("/recover/{token}");
    assertThat(captured).doesNotContain("abc");
  }

  @Test
  void pathTraversalTokensAreRedacted(CapturedOutput output) throws Exception {
    MockMvcBuilders.standaloneSetup(new EchoController())
        .addFilters(new RequestLoggingFilter())
        .build()
        .perform(get("/invite/../recover/token123"))
        .andExpect(status().isOk());

    String captured = output.getAll();
    // Structural redaction collapses from the first invite segment onward.
    assertThat(captured).contains("/invite/{token}");
    assertThat(captured).doesNotContain("token123");
  }

  @Test
  void emptySegmentInviteTokenIsRedacted(CapturedOutput output) throws Exception {
    MockMvcBuilders.standaloneSetup(new EchoController())
        .addFilters(new RequestLoggingFilter())
        .build()
        .perform(get("/invite//secret-token-abc"))
        .andExpect(status().isOk());

    String captured = output.getAll();
    assertThat(captured).contains("/invite/{token}");
    assertThat(captured).doesNotContain("secret-token-abc");
  }

  @Test
  void percentEncodedInviteTokenIsRedacted(CapturedOutput output) throws Exception {
    // Drive the production filter directly so a percent-encoded URI reaches it unmodified.
    MockHttpServletRequest request =
        new MockHttpServletRequest("GET", "/%69nvite/secret-token-xyz");
    MockHttpServletResponse response = new MockHttpServletResponse();
    AtomicBoolean chainCalled = new AtomicBoolean(false);
    FilterChain chain = (req, res) -> chainCalled.set(true);

    new RequestLoggingFilter().doFilter(request, response, chain);

    assertThat(chainCalled).isTrue();
    String captured = output.getAll();
    assertThat(captured).contains("/invite/{token}");
    assertThat(captured).doesNotContain("secret-token-xyz");
  }

  @Test
  void correlationIdHeaderIsEchoedOnResponse(CapturedOutput output) throws Exception {
    var result =
        MockMvcBuilders.standaloneSetup(new EchoController())
            .addFilters(new RequestLoggingFilter())
            .build()
            .perform(get("/api/auth/status").header("X-Correlation-ID", "corr-42"))
            .andExpect(status().isOk())
            .andReturn();

    assertThat(result.getResponse().getHeader("X-Correlation-ID")).isEqualTo("corr-42");
    assertThat(output.getAll()).contains("correlation_id=corr-42");
  }

  @Test
  void missingCorrelationIdIsGenerated(CapturedOutput output) throws Exception {
    var result =
        MockMvcBuilders.standaloneSetup(new EchoController())
            .addFilters(new RequestLoggingFilter())
            .build()
            .perform(get("/api/auth/status"))
            .andExpect(status().isOk())
            .andReturn();

    String header = result.getResponse().getHeader("X-Correlation-ID");
    assertThat(header).isNotBlank();
    assertThat(output.getAll()).contains("correlation_id=" + header);
  }

  @Test
  void postRequestIsLoggedWithMethodAndStatus(CapturedOutput output) throws Exception {
    MockMvcBuilders.standaloneSetup(new EchoController())
        .addFilters(new RequestLoggingFilter())
        .build()
        .perform(post("/api/auth/logout"))
        .andExpect(status().isOk());

    String captured = output.getAll();
    assertThat(captured).contains("method=POST");
    assertThat(captured).contains("path=/api/auth/logout");
  }

  @RestController
  static class EchoController {

    @GetMapping("/**")
    public String echo() {
      return "ok";
    }

    @PostMapping("/api/auth/logout")
    public String logout() {
      return "{\"ok\":true}";
    }
  }
}
