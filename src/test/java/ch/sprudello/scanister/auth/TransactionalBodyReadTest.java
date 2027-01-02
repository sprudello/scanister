package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.sprudello.scanister.ScanisterApplication;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(TransactionalBodyReadTest.ClockTestConfiguration.class)
class TransactionalBodyReadTest {

  private static final Instant START = Instant.parse("2026-01-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
  }

  @TestConfiguration
  static class ClockTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  @Autowired private AuthController authController;
  @Autowired private RecoveryController recoveryController;
  @Autowired private AccountPasskeyController accountPasskeyController;
  @Autowired private AdminController adminController;
  @Autowired private MutableClock clock;
  @Autowired private RateLimiter rateLimiter;

  @BeforeEach
  void setUp() {
    clock.set(START);
    rateLimiter.reset("auth:127.0.0.1");
    rateLimiter.reset("recovery:127.0.0.1");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void authPasskeyCompleteReadsBodyBeforeTransaction() {
    ProbeRequest request = new ProbeRequest("POST", "/api/auth/passkeys/complete");

    assertThatThrownBy(() -> authController.passkeyComplete(request, new MockHttpServletResponse()))
        .isInstanceOf(ApiException.class)
        .satisfies(ex -> {
          ApiException apiException = (ApiException) ex;
          assertThat(apiException.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
          assertThat(apiException.getCode()).isEqualTo("INVALID_REQUEST");
        });

    assertThat(request.read).isTrue();
    assertThat(request.transactionActiveDuringRead).isFalse();
    assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
  }

  @Test
  void recoveryCompleteReadsBodyBeforeTransaction() {
    ProbeRequest request = new ProbeRequest("POST", "/recover/sometoken/complete");

    assertThatThrownBy(
            () -> recoveryController.complete("sometoken", request, new MockHttpServletResponse()))
        .isInstanceOf(ApiException.class)
        .satisfies(ex -> {
          ApiException apiException = (ApiException) ex;
          assertThat(apiException.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
          assertThat(apiException.getCode()).isEqualTo("INVALID_REQUEST");
        });

    assertThat(request.read).isTrue();
    assertThat(request.transactionActiveDuringRead).isFalse();
    assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
  }

  @Test
  void accountPasskeyCompleteReadsBodyBeforeTransaction() {
    ProbeRequest request = new ProbeRequest("POST", "/api/account/passkeys/complete");
    request.setAttribute(AuthContext.REQUEST_ATTRIBUTE, new AuthUser("user-1", "Member", "MEMBER"));

    assertThatThrownBy(() -> accountPasskeyController.complete(request))
        .isInstanceOf(ApiException.class)
        .satisfies(ex -> {
          ApiException apiException = (ApiException) ex;
          assertThat(apiException.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
          assertThat(apiException.getCode()).isEqualTo("INVALID_REQUEST");
        });

    assertThat(request.read).isTrue();
    assertThat(request.transactionActiveDuringRead).isFalse();
    assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
  }

  @Test
  void adminUpdateUserReadsBodyBeforeTransaction() {
    ProbeRequest request = new ProbeRequest("PUT", "/api/admin/users/missing-id");
    request.setAttribute(AuthContext.REQUEST_ATTRIBUTE, new AuthUser("admin-1", "Admin", "ADMIN"));

    assertThatThrownBy(() -> adminController.updateUser("missing-id", request))
        .isInstanceOf(ApiException.class)
        .satisfies(ex -> {
          ApiException apiException = (ApiException) ex;
          assertThat(apiException.getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
          assertThat(apiException.getCode()).isEqualTo("USER_NOT_FOUND");
        });

    assertThat(request.read).isTrue();
    assertThat(request.transactionActiveDuringRead).isFalse();
    assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-transactional-body-read-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  static class ProbeRequest extends MockHttpServletRequest {

    boolean read;
    boolean transactionActiveDuringRead;

    ProbeRequest(String method, String requestUri) {
      super(method, requestUri);
      setContentType(MediaType.APPLICATION_JSON_VALUE);
      setRemoteAddr("127.0.0.1");
    }

    @Override
    public ServletInputStream getInputStream() {
      read = true;
      transactionActiveDuringRead = TransactionSynchronizationManager.isActualTransactionActive();
      return new ServletInputStream() {
        private final byte[] data = "{}".getBytes(StandardCharsets.UTF_8);
        private int pos;

        @Override
        public int read() {
          if (pos >= data.length) {
            return -1;
          }
          return data[pos++] & 0xFF;
        }

        @Override
        public boolean isFinished() {
          return pos >= data.length;
        }

        @Override
        public boolean isReady() {
          return true;
        }

        @Override
        public void setReadListener(ReadListener readListener) {}
      };
    }
  }
}
