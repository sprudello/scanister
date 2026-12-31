package ch.sprudello.scanister.wrapped;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.AuthFilter;
import ch.sprudello.scanister.auth.MutableClock;
import ch.sprudello.scanister.auth.RequestLoggingFilter;
import ch.sprudello.scanister.auth.SessionService;
import ch.sprudello.scanister.auth.Timestamps;
import ch.sprudello.scanister.auth.UserRepository;
import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for Yearly Wrapped (E8-S1), group time zone Europe/Zurich by default. */
@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
@Import(WrappedIntegrationTest.WrappedTestConfiguration.class)
class WrappedIntegrationTest {

  private static final Instant START = Instant.parse("2026-06-01T10:00:00Z");
  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @TestConfiguration
  static class WrappedTestConfiguration {

    @Bean
    @Primary
    MutableClock mutableClock() {
      return new MutableClock(START);
    }
  }

  private MockMvc mockMvc;
  @Autowired private WebApplicationContext webApplicationContext;
  @Autowired private RequestLoggingFilter requestLoggingFilter;
  @Autowired private AuthFilter authFilter;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private MutableClock clock;
  @Autowired private UserRepository userRepository;
  @Autowired private SessionService sessionService;
  @Autowired private WrappedService wrappedService;

  private String aliceId;
  private String bobId;
  private Cookie aliceCookie;
  private Cookie bobCookie;

  @BeforeEach
  void setUp() {
    mockMvc =
        MockMvcBuilders.webAppContextSetup(webApplicationContext)
            .addFilters(requestLoggingFilter, authFilter)
            .build();

    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM wrapped_snapshots");
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM achievements WHERE code LIKE 'WRAP_%'");
    jdbcTemplate.update("DELETE FROM catalog_admin_audit");
    jdbcTemplate.update("DELETE FROM edition_merges");
    jdbcTemplate.update("DELETE FROM content_revisions");
    jdbcTemplate.update("DELETE FROM sync_changes");
    jdbcTemplate.update("DELETE FROM eans");
    jdbcTemplate.update("DELETE FROM finds");
    jdbcTemplate.update("DELETE FROM photos");
    jdbcTemplate.update("DELETE FROM editions");
    jdbcTemplate.update("DELETE FROM flavours");
    jdbcTemplate.update("DELETE FROM brands");
    jdbcTemplate.update("DELETE FROM push_subscriptions");
    jdbcTemplate.update("DELETE FROM webauthn_challenges");
    jdbcTemplate.update("DELETE FROM recovery_tokens");
    jdbcTemplate.update("DELETE FROM user_invites");
    jdbcTemplate.update("DELETE FROM passkeys");
    jdbcTemplate.update("DELETE FROM user_sessions");
    jdbcTemplate.update("DELETE FROM users");

    clock.set(START);
    aliceId = userRepository.insert("Alice", "ADMIN", clock.instant());
    clock.set(START.plus(Duration.ofHours(1)));
    bobId = userRepository.insert("Bob", "MEMBER", clock.instant());
    clock.set(START);
    aliceCookie = sessionCookie(aliceId);
    bobCookie = sessionCookie(bobId);
    jdbcTemplate.update("DELETE FROM sync_changes");
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void authAndCacheHeaders() throws Exception {
    mockMvc
        .perform(get("/api/wrapped/years"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));
    mockMvc
        .perform(get("/api/wrapped/2025"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.error.code").value("UNAUTHENTICATED"));

    mockMvc
        .perform(get("/api/wrapped/years").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"));
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "private, no-store"));
  }

  @Test
  void yearsNoActivityIsEmpty() throws Exception {
    mockMvc
        .perform(get("/api/wrapped/years").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isEmpty());
  }

  @Test
  void yearsFillGapsFromEarliestActivityAndUnionSnapshots() throws Exception {
    insertBrand("b1", "Brand One");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2023-06-01T10:00:00Z"),
        null,
        null);

    insertAchievementDef("WRAP_LATE", "Late", "BRONZE", "can", false);
    insertEarned(aliceId, "WRAP_LATE", Instant.parse("2025-02-01T10:00:00Z"));

    // Earliest activity 2023, current year 2026 -> 2025, 2024, 2023 descending.
    mockMvc
        .perform(get("/api/wrapped/years").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isArray())
        .andExpect(jsonPath("$.length()").value(3))
        .andExpect(jsonPath("$[0]").value(2025))
        .andExpect(jsonPath("$[1]").value(2024))
        .andExpect(jsonPath("$[2]").value(2023));

    // Bob has only a 2025 find.
    insertEdition("e2", "f1", "Edition Two", "SPECIAL");
    insertFind(
        "find2",
        "e2",
        bobId,
        insertPhoto("p2", "e2", bobId),
        Instant.parse("2025-05-01T10:00:00Z"),
        null,
        null);
    mockMvc
        .perform(get("/api/wrapped/years").cookie(bobCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isArray())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0]").value(2025));

    // A pre-existing snapshot year before the earliest activity is unioned in.
    jdbcTemplate.update(
        "INSERT INTO wrapped_snapshots (user_id, year, payload_json, created_at) VALUES (?, 2022, '{}', ?)",
        aliceId,
        Timestamps.format(clock.instant()));
    mockMvc
        .perform(get("/api/wrapped/years").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(4))
        .andExpect(jsonPath("$[3]").value(2022));
  }

  @Test
  void currentFutureAndInvalidYearsRejected() throws Exception {
    mockMvc
        .perform(get("/api/wrapped/2026").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"))
        .andExpect(
            jsonPath("$.error.message").value("Wrapped is only available for completed years"));
    mockMvc
        .perform(get("/api/wrapped/2027").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(get("/api/wrapped/abc").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(get("/api/wrapped/20x5").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(get("/api/wrapped/0").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(get("/api/wrapped/-1").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(get("/api/wrapped/2147483648").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    mockMvc
        .perform(get("/api/wrapped/99999999999999999999").cookie(aliceCookie))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
  }

  @Test
  void concurrentFirstViewInsertsExactlyOneIdenticalSnapshot() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2025-03-01T10:00:00Z"),
        null,
        null);

    // Hikari maximumPoolSize=1 serializes each JDBC call, but both threads may compute
    // before either inserts; ON CONFLICT DO NOTHING plus the re-read must still yield
    // identical payloads and exactly one row.
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);
    Callable<String> task =
        () -> {
          ready.countDown();
          start.await(30, TimeUnit.SECONDS);
          return wrappedService.getWrapped(aliceId, 2025);
        };
    ExecutorService executor = Executors.newFixedThreadPool(2);
    try {
      Future<String> first = executor.submit(task);
      Future<String> second = executor.submit(task);
      assertThat(ready.await(30, TimeUnit.SECONDS)).isTrue();
      start.countDown();
      String firstResult = first.get(30, TimeUnit.SECONDS);
      String secondResult = second.get(30, TimeUnit.SECONDS);
      assertThat(secondResult).isEqualTo(firstResult);
      assertThat((String) JsonPath.read(firstResult, "$.userId")).isEqualTo(aliceId);
      assertThat((Integer) JsonPath.read(firstResult, "$.year")).isEqualTo(2025);
      assertThat((Integer) JsonPath.read(firstResult, "$.cansOwned")).isEqualTo(1);
    } finally {
      executor.shutdownNow();
    }
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM wrapped_snapshots WHERE user_id = ? AND year = 2025",
                Integer.class,
                aliceId))
        .isEqualTo(1);
  }

  @Test
  void twoUsersSameYearGetOnlyOwnDataAndScopedSnapshotRows() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e-alice", "f1", "Alice Edition", "SPECIAL");
    insertEdition("e-bob", "f1", "Bob Edition", "SPECIAL");
    insertFind(
        "find-alice",
        "e-alice",
        aliceId,
        insertPhoto("p-alice", "e-alice", aliceId),
        Instant.parse("2025-03-01T10:00:00Z"),
        null,
        null);
    insertFind(
        "find-bob",
        "e-bob",
        bobId,
        insertPhoto("p-bob", "e-bob", bobId),
        Instant.parse("2025-04-01T10:00:00Z"),
        null,
        null);

    String alicePayload =
        mockMvc
            .perform(get("/api/wrapped/2025").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.userId").value(aliceId))
            .andExpect(jsonPath("$.year").value(2025))
            .andExpect(jsonPath("$.cansOwned").value(1))
            .andExpect(jsonPath("$.rarestCan.editionId").value("e-alice"))
            .andReturn()
            .getResponse()
            .getContentAsString();
    String bobPayload =
        mockMvc
            .perform(get("/api/wrapped/2025").cookie(bobCookie))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.userId").value(bobId))
            .andExpect(jsonPath("$.year").value(2025))
            .andExpect(jsonPath("$.cansOwned").value(1))
            .andExpect(jsonPath("$.rarestCan.editionId").value("e-bob"))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(alicePayload).doesNotContain(bobId).doesNotContain("e-bob");
    assertThat(bobPayload).doesNotContain(aliceId).doesNotContain("e-alice");

    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM wrapped_snapshots WHERE user_id = ? AND year = 2025",
                Integer.class,
                aliceId))
        .isEqualTo(1);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM wrapped_snapshots WHERE user_id = ? AND year = 2025",
                Integer.class,
                bobId))
        .isEqualTo(1);
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM wrapped_snapshots WHERE year = 2025", Integer.class))
        .isEqualTo(2);
    String storedAlice =
        jdbcTemplate.queryForObject(
            "SELECT payload_json FROM wrapped_snapshots WHERE user_id = ? AND year = 2025",
            String.class,
            aliceId);
    String storedBob =
        jdbcTemplate.queryForObject(
            "SELECT payload_json FROM wrapped_snapshots WHERE user_id = ? AND year = 2025",
            String.class,
            bobId);
    assertThat(storedAlice).isEqualTo(alicePayload).doesNotContain(bobId);
    assertThat(storedBob).isEqualTo(bobPayload).doesNotContain(aliceId);
  }

  @Test
  void zurichYearBoundaryFinds() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertEdition("e2", "f1", "Edition Two", "SPECIAL");
    // 2024-12-31T22:59:59Z = 23:59:59 CET on 31 Dec 2024.
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2024-12-31T22:59:59Z"),
        null,
        null);
    // 2024-12-31T23:00:00Z = 00:00 CET on 1 Jan 2025.
    insertFind(
        "find2",
        "e2",
        aliceId,
        insertPhoto("p2", "e2", aliceId),
        Instant.parse("2024-12-31T23:00:00Z"),
        null,
        null);

    mockMvc
        .perform(get("/api/wrapped/2024").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.year").value(2024))
        .andExpect(jsonPath("$.cansOwned").value(1))
        .andExpect(jsonPath("$.discoveries").value(1));
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.year").value(2025))
        .andExpect(jsonPath("$.cansOwned").value(2))
        .andExpect(jsonPath("$.discoveries").value(1));
  }

  @Test
  void winterBoundaryFindAtYearEndExclusiveIsNotInThatYear() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertEdition("e2", "f1", "Edition Two", "SPECIAL");
    // 2025-12-31T22:59:59Z = 23:59:59 CET on 31 Dec 2025.
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2025-12-31T22:59:59Z"),
        null,
        null);
    // 2025-12-31T23:00:00Z = 00:00 CET on 1 Jan 2026 (current year).
    insertFind(
        "find2",
        "e2",
        aliceId,
        insertPhoto("p2", "e2", aliceId),
        Instant.parse("2025-12-31T23:00:00Z"),
        null,
        null);

    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.cansOwned").value(1))
        .andExpect(jsonPath("$.discoveries").value(1));
  }

  @Test
  void lazyComputeIsImmutableAfterDataChanges() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2025-03-01T10:00:00Z"),
        null,
        null);

    String first =
        mockMvc
            .perform(get("/api/wrapped/2025").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.cansOwned").value(1))
            .andExpect(jsonPath("$.discoveries").value(1))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(
            jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM wrapped_snapshots WHERE user_id = ? AND year = 2025",
                Integer.class,
                aliceId))
        .isEqualTo(1);

    // Change the data: bob also owns the edition and alice owns a second one in 2025.
    insertFind("find2", "e1", bobId, null, Instant.parse("2025-03-02T10:00:00Z"), null, null);
    insertEdition("e2", "f1", "Edition Two", "SPECIAL");
    insertFind(
        "find3",
        "e2",
        aliceId,
        insertPhoto("p3", "e2", aliceId),
        Instant.parse("2025-04-01T10:00:00Z"),
        null,
        null);

    String second =
        mockMvc
            .perform(get("/api/wrapped/2025").cookie(aliceCookie))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(second).isEqualTo(first);
    assertThat((Integer) JsonPath.read(second, "$.cansOwned")).isEqualTo(1);
  }

  @Test
  void noDataCompletedYearHasEmptyCards() throws Exception {
    mockMvc
        .perform(get("/api/wrapped/2024").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.userId").value(aliceId))
        .andExpect(jsonPath("$.year").value(2024))
        .andExpect(jsonPath("$.cansOwned").value(0))
        .andExpect(jsonPath("$.discoveries").value(0))
        .andExpect(jsonPath("$.rarestCan").isEmpty())
        .andExpect(jsonPath("$.favouriteBrand").isEmpty())
        .andExpect(jsonPath("$.bestPlace").isEmpty())
        .andExpect(jsonPath("$.achievementsEarned").isEmpty())
        .andExpect(jsonPath("$.activeMembers").value(2))
        .andExpect(jsonPath("$.rankInGroup").value(1));
  }

  @Test
  void mergedClusterUsesCanonicalAndDeletedCanonicalIsExcluded() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Alias Edition", "SPECIAL");
    insertEdition("e2", "f1", "Canonical Edition", "SPECIAL");
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2025-02-01T10:00:00Z"),
        null,
        null);
    insertFind(
        "find2",
        "e2",
        bobId,
        insertPhoto("p2", "e2", bobId),
        Instant.parse("2025-02-02T10:00:00Z"),
        null,
        null);
    // Merge the alias into the canonical edition.
    jdbcTemplate.update("UPDATE editions SET merged_into_id = ? WHERE id = ?", "e2", "e1");

    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.cansOwned").value(1))
        .andExpect(jsonPath("$.discoveries").value(1))
        .andExpect(jsonPath("$.rarestCan.editionId").value("e2"))
        .andExpect(jsonPath("$.rarestCan.editionName").value("Canonical Edition"))
        .andExpect(jsonPath("$.rarestCan.ownerCount").value(2))
        .andExpect(jsonPath("$.rarestCan.titlePhotoId").value("p1"));

    // Soft-deleting the canonical edition excludes the whole cluster.
    jdbcTemplate.update("DELETE FROM wrapped_snapshots");
    jdbcTemplate.update(
        "UPDATE editions SET deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        "e2");
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.cansOwned").value(0))
        .andExpect(jsonPath("$.discoveries").value(0))
        .andExpect(jsonPath("$.rarestCan").isEmpty());
  }

  @Test
  void rarestCanTieBreaksByNameThenIdAndStandardUsesFlavourName() throws Exception {
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e-zulu", "f1", "Zulu", "SPECIAL");
    insertEdition("e-alpha", "f1", "Alpha", "SPECIAL");
    insertEdition("e-mid", "f1", "Mid", "SPECIAL");
    insertFind(
        "find1",
        "e-zulu",
        aliceId,
        insertPhoto("p1", "e-zulu", aliceId),
        Instant.parse("2025-01-10T10:00:00Z"),
        null,
        null);
    insertFind(
        "find2",
        "e-alpha",
        aliceId,
        insertPhoto("p2", "e-alpha", aliceId),
        Instant.parse("2025-01-11T10:00:00Z"),
        null,
        null);
    insertFind(
        "find3",
        "e-mid",
        aliceId,
        insertPhoto("p3", "e-mid", aliceId),
        Instant.parse("2025-01-12T10:00:00Z"),
        null,
        null);
    insertFind("find4", "e-mid", bobId, null, Instant.parse("2025-01-13T10:00:00Z"), null, null);

    // Zulu and Alpha both have ownerCount 1 / rarity 5; name ascending wins.
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.rarestCan.editionId").value("e-alpha"))
        .andExpect(jsonPath("$.rarestCan.editionName").value("Alpha"))
        .andExpect(jsonPath("$.rarestCan.ownerCount").value(1))
        .andExpect(jsonPath("$.rarestCan.rarity").value(5))
        .andExpect(jsonPath("$.rarestCan.titlePhotoId").value("p2"));

    // STANDARD editions display the flavour name; equal display names tie-break by edition id.
    // Remove the first part's data so only the STANDARD editions compete for rarestCan.
    jdbcTemplate.update("DELETE FROM wrapped_snapshots");
    jdbcTemplate.update("DELETE FROM finds WHERE id IN ('find1', 'find2', 'find3', 'find4')");
    jdbcTemplate.update("DELETE FROM photos WHERE id IN ('p1', 'p2', 'p3')");
    jdbcTemplate.update("DELETE FROM editions WHERE id IN ('e-zulu', 'e-alpha', 'e-mid')");
    jdbcTemplate.update("DELETE FROM flavours WHERE id = 'f1'");
    jdbcTemplate.update("DELETE FROM brands WHERE id = 'b1'");
    insertBrand("b2", "Brand Two");
    insertBrand("b3", "Brand Three");
    insertFlavour("f2", "b2", "Cherry");
    insertFlavour("f3", "b3", "Cherry");
    insertEdition("ed-b", "f3", "Standard", "STANDARD");
    insertEdition("ed-a", "f2", "Standard", "STANDARD");
    insertFind(
        "find5",
        "ed-b",
        aliceId,
        insertPhoto("p5", "ed-b", aliceId),
        Instant.parse("2025-02-01T10:00:00Z"),
        null,
        null);
    insertFind(
        "find6",
        "ed-a",
        aliceId,
        insertPhoto("p6", "ed-a", aliceId),
        Instant.parse("2025-02-02T10:00:00Z"),
        null,
        null);
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.rarestCan.editionId").value("ed-a"))
        .andExpect(jsonPath("$.rarestCan.editionName").value("Cherry"))
        .andExpect(jsonPath("$.rarestCan.editionType").value("STANDARD"));
  }

  @Test
  void favouriteBrandTieBreaksByName() throws Exception {
    insertBrand("b-zebra", "Zebra");
    insertBrand("b-apple", "Apple");
    insertFlavour("f1", "b-zebra", "Original");
    insertFlavour("f2", "b-apple", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertEdition("e2", "f2", "Edition Two", "SPECIAL");
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2025-01-10T10:00:00Z"),
        null,
        null);
    insertFind(
        "find2",
        "e2",
        aliceId,
        insertPhoto("p2", "e2", aliceId),
        Instant.parse("2025-01-11T10:00:00Z"),
        null,
        null);

    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.favouriteBrand.brandId").value("b-apple"))
        .andExpect(jsonPath("$.favouriteBrand.brandName").value("Apple"))
        .andExpect(jsonPath("$.favouriteBrand.editionCount").value(1));
  }

  @Test
  void bestPlaceTieBreaksByCountryThenTextWithNullsLast() throws Exception {
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    String[] ids = {"e1", "e2", "e3", "e4", "e5", "e6"};
    for (int i = 0; i < ids.length; i++) {
      insertEdition(ids[i], "f1", "Edition " + (i + 1), "SPECIAL");
    }
    insertFind("find1", "e1", aliceId, null, Instant.parse("2025-01-10T10:00:00Z"), "Zurich", "CH");
    insertFind("find2", "e2", aliceId, null, Instant.parse("2025-01-11T10:00:00Z"), "Zurich", "CH");
    insertFind("find3", "e3", aliceId, null, Instant.parse("2025-01-12T10:00:00Z"), null, "AT");
    insertFind("find4", "e4", aliceId, null, Instant.parse("2025-01-13T10:00:00Z"), null, "AT");
    insertFind(
        "find5", "e5", aliceId, null, Instant.parse("2025-01-14T10:00:00Z"), "Somewhere", null);
    insertFind("find6", "e6", aliceId, null, Instant.parse("2025-01-15T10:00:00Z"), null, null);

    // CH/Zurich and AT/null both have count 2; country ascending wins, text stays null.
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.bestPlace.placeCountry").value("AT"))
        .andExpect(jsonPath("$.bestPlace.placeText").isEmpty())
        .andExpect(jsonPath("$.bestPlace.count").value(2));
  }

  @Test
  void rankAsOfYearEndExcludesFormerMembersAndCurrentYearFinds() throws Exception {
    String carolId = userRepository.insert("Carol", "MEMBER", clock.instant());
    insertBrand("b1", "Brand");
    insertFlavour("f1", "b1", "Original");
    insertEdition("e1", "f1", "Edition One", "SPECIAL");
    insertEdition("e2", "f1", "Edition Two", "SPECIAL");
    insertEdition("e3", "f1", "Edition Three", "SPECIAL");
    insertFind(
        "find1",
        "e1",
        aliceId,
        insertPhoto("p1", "e1", aliceId),
        Instant.parse("2025-02-01T10:00:00Z"),
        null,
        null);
    insertFind("find2", "e1", bobId, null, Instant.parse("2025-02-02T10:00:00Z"), null, null);
    insertFind(
        "find3",
        "e2",
        bobId,
        insertPhoto("p3", "e2", bobId),
        Instant.parse("2025-02-03T10:00:00Z"),
        null,
        null);
    // A current-year (2026) find must not affect the 2025 rank.
    insertFind(
        "find4",
        "e3",
        carolId,
        insertPhoto("p4", "e3", carolId),
        Instant.parse("2026-03-01T10:00:00Z"),
        null,
        null);

    // Bob is a former member now: activeMembers drops to 2 and edition e1 has one owner.
    jdbcTemplate.update(
        "UPDATE users SET disabled_at = ?, deleted_at = ? WHERE id = ?",
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()),
        bobId);

    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.activeMembers").value(2))
        .andExpect(jsonPath("$.rankInGroup").value(1));
    mockMvc
        .perform(get("/api/wrapped/2025").cookie(sessionCookie(carolId)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.rankInGroup").value(2));
  }

  @Test
  void achievementsFilteredByYearAndSecretIncludedFully() throws Exception {
    insertAchievementDef("WRAP_PUBLIC", "Public One", "BRONZE", "can", false);
    insertAchievementDef("WRAP_SECRET", "Secret One", "GOLD", "star", true);
    insertAchievementDef("WRAP_BOUNDARY", "Boundary One", "SILVER", "flag", false);
    insertEarned(aliceId, "WRAP_PUBLIC", Instant.parse("2025-03-01T10:00:00Z"));
    insertEarned(aliceId, "WRAP_SECRET", Instant.parse("2025-04-01T10:00:00Z"));
    // 2024-12-31T23:00:00Z = 2025-01-01 00:00 CET, so it belongs to 2025.
    insertEarned(aliceId, "WRAP_BOUNDARY", Instant.parse("2024-12-31T23:00:00Z"));

    mockMvc
        .perform(get("/api/wrapped/2025").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.achievementsEarned.length()").value(3))
        .andExpect(jsonPath("$.achievementsEarned[0].code").value("WRAP_BOUNDARY"))
        .andExpect(jsonPath("$.achievementsEarned[0].earnedAt").value("2024-12-31T23:00:00.000Z"))
        .andExpect(jsonPath("$.achievementsEarned[1].code").value("WRAP_PUBLIC"))
        .andExpect(jsonPath("$.achievementsEarned[2].code").value("WRAP_SECRET"))
        .andExpect(jsonPath("$.achievementsEarned[2].name").value("Secret One"))
        .andExpect(jsonPath("$.achievementsEarned[2].tier").value("GOLD"))
        .andExpect(jsonPath("$.achievementsEarned[2].icon").value("star"));
    mockMvc
        .perform(get("/api/wrapped/2024").cookie(aliceCookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.achievementsEarned").isEmpty());
  }

  // --- Helpers ---

  private Cookie sessionCookie(String userId) {
    return new Cookie(SessionService.COOKIE_NAME, sessionService.createSession(userId));
  }

  private void insertBrand(String id, String name) {
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, created_at, updated_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        name,
        name.toLowerCase(),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
  }

  private void insertFlavour(String id, String brandId, String name) {
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by,"
            + " created_at, updated_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        brandId,
        name,
        name.toLowerCase(),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
  }

  private void insertEdition(String id, String flavourId, String name, String type) {
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, edition_type, name, normalized_name, source,"
            + " created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'OURS', ?, ?, ?)",
        id,
        flavourId,
        type,
        name,
        name.toLowerCase(),
        aliceId,
        Timestamps.format(clock.instant()),
        Timestamps.format(clock.instant()));
  }

  private String insertPhoto(String id, String editionId, String userId) {
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes,"
            + " preview_bytes, width, height, is_title, created_at) VALUES (?, ?, ?, 'a.jpg',"
            + " 'a-prev.jpg', 1000, 500, 800, 600, 0, ?)",
        id,
        editionId,
        userId,
        Timestamps.format(clock.instant()));
    return id;
  }

  private void insertFind(
      String id,
      String editionId,
      String userId,
      String photoId,
      Instant effective,
      String placeText,
      String placeCountry) {
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at,"
            + " effective_found_at, received_at, place_text, place_country, discovery_bonus,"
            + " created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, ?)",
        id,
        editionId,
        userId,
        photoId,
        Timestamps.format(effective),
        Timestamps.format(effective),
        placeText,
        placeCountry,
        Timestamps.format(effective));
  }

  private void insertAchievementDef(
      String code, String name, String tier, String icon, boolean secret) {
    jdbcTemplate.update(
        "INSERT INTO achievements (code, name, description, icon, tier, secret, rule_type,"
            + " rule_config, active, sort_order) VALUES (?, ?, 'desc', ?, ?, ?, 'OWNED_COUNT',"
            + " '{\"target\":1}', 1, 1)",
        code,
        name,
        icon,
        tier,
        secret ? 1 : 0);
  }

  private void insertEarned(String userId, String code, Instant earnedAt) {
    jdbcTemplate.update(
        "INSERT INTO user_achievements (user_id, achievement_code, earned_at, trigger_event_id)"
            + " VALUES (?, ?, ?, NULL)",
        userId,
        code,
        Timestamps.format(earnedAt));
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-wrapped-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-wrapped-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
