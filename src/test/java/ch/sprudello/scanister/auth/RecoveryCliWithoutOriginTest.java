package ch.sprudello.scanister.auth;

import static org.assertj.core.api.Assertions.assertThat;

import ch.sprudello.scanister.ScanisterApplication;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {"scanister.auth.public-origin=", "scanister.auth.webauthn-rp-id=localhost"})
@Import(RecoveryCliWithoutOriginTest.ClockTestConfiguration.class)
class RecoveryCliWithoutOriginTest {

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

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private RecoveryCli recoveryCli;

  @BeforeEach
  void resetDatabase() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");
    jdbcTemplate.update(
        "INSERT INTO users (id, display_name, role, created_at, disabled_at, deleted_at) VALUES (?, ?, ?, ?, NULL, NULL)",
        "admin-1",
        "Alice",
        "ADMIN",
        "2026-01-01T10:00:00Z");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void cliWithoutPublicOriginFailsCleanlyWithoutPrintingLink() {
    ByteArrayOutputStream outBytes = new ByteArrayOutputStream();
    ByteArrayOutputStream errBytes = new ByteArrayOutputStream();
    PrintStream out = new PrintStream(outBytes, true);
    PrintStream err = new PrintStream(errBytes, true);

    int code = recoveryCli.run("Alice", out, err);
    assertThat(code).isEqualTo(2);

    String output = outBytes.toString(StandardCharsets.UTF_8);
    assertThat(output).isEmpty();

    String errOutput = errBytes.toString(StandardCharsets.UTF_8);
    assertThat(errOutput).contains("PUBLIC_ORIGIN");

    Integer count =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM recovery_tokens", Integer.class);
    assertThat(count).isEqualTo(0);
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-recovery-cli-no-origin-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }
}
