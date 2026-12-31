package ch.sprudello.scanister.achievement.rules;

import static org.assertj.core.api.Assertions.assertThat;

import ch.sprudello.scanister.ScanisterApplication;
import ch.sprudello.scanister.auth.Timestamps;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    classes = ScanisterApplication.class,
    webEnvironment = SpringBootTest.WebEnvironment.MOCK,
    properties = {
      "scanister.auth.public-origin=http://localhost:24751",
      "scanister.auth.webauthn-rp-id=localhost"
    })
class GroupSnapshotLoaderIntegrationTest {

  private static final Path DB_FILE = createTempFile();
  private static final Path PHOTOS_DIR = createTempDir();

  @DynamicPropertySource
  static void dbProperties(DynamicPropertyRegistry registry) {
    registry.add("scanister.db-file", DB_FILE::toString);
    registry.add("scanister.photos.dir", PHOTOS_DIR::toString);
  }

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private GroupSnapshotLoader loader;

  @BeforeEach
  void setUp() {
    jdbcTemplate.update("DELETE FROM feed_events");
    jdbcTemplate.update("DELETE FROM notification_preferences");
    jdbcTemplate.update("UPDATE photos SET find_id = NULL");
    jdbcTemplate.update("DELETE FROM user_achievements");
    jdbcTemplate.update("DELETE FROM achievements");
    jdbcTemplate.update("DELETE FROM wishlist_items");
    jdbcTemplate.update("DELETE FROM client_mutations");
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
  }

  @AfterAll
  static void cleanup() throws IOException {
    Files.deleteIfExists(DB_FILE);
    Files.deleteIfExists(Path.of(DB_FILE + "-wal"));
    Files.deleteIfExists(Path.of(DB_FILE + "-shm"));
  }

  @Test
  void loadsClustersFindsPhotosAndRanks() {
    seed();

    GroupSnapshot snapshot = loader.load();

    // Members.
    assertThat(snapshot.allMembers()).hasSize(6);
    assertThat(snapshot.activeMembers())
        .extracting(GroupSnapshot.Member::id)
        .containsExactly("alice", "bob", "carol", "frank");
    assertThat(snapshot.activeMemberCount()).isEqualTo(4);
    assertThat(snapshot.membersById())
        .containsKeys("alice", "bob", "carol", "dave", "eve", "frank");
    assertThat(snapshot.membersById().get("dave").active()).isFalse();
    assertThat(snapshot.membersById().get("eve").active()).isFalse();

    // Clusters: deleted editions, deleted flavours and deleted brands are excluded.
    assertThat(snapshot.clusters())
        .extracting(GroupSnapshot.Cluster::canonicalId)
        .containsExactly("e1", "e3", "e4", "e8", "e9");
    assertThat(snapshot.clustersById()).containsKeys("e1", "e3", "e4", "e8", "e9");

    GroupSnapshot.Cluster e1 = snapshot.clustersById().get("e1");
    assertThat(e1.flavourId()).isEqualTo("flavour1");
    assertThat(e1.brandId()).isEqualTo("brand1");
    assertThat(e1.editionIds()).containsExactlyInAnyOrder("e1", "e2");
    assertThat(e1.createdByUserIds()).containsExactlyInAnyOrder("alice", "bob");
    assertThat(e1.ownEanCodes()).containsExactlyInAnyOrder("22222222", "44444444");
    assertThat(e1.flavourEanCodes())
        .containsExactlyInAnyOrder("11111111", "22222222", "33333333", "44444444");
    assertThat(e1.ownerIds()).containsExactly("alice", "bob");
    // Earliest photo find across the merged cluster is bob's find on alias e2.
    assertThat(e1.discovererId()).isEqualTo("bob");
    assertThat(e1.discoveredAt()).isEqualTo(Instant.parse("2026-01-01T08:00:00Z"));
    assertThat(e1.discovererReceivedAt()).isEqualTo(Instant.parse("2026-01-01T09:30:00Z"));

    GroupSnapshot.Cluster e3 = snapshot.clustersById().get("e3");
    assertThat(e3.editionIds()).containsExactly("e3");
    assertThat(e3.createdByUserIds()).containsExactly("alice");
    assertThat(e3.ownEanCodes()).containsExactly("33333333");
    assertThat(e3.flavourEanCodes())
        .containsExactlyInAnyOrder("11111111", "22222222", "33333333", "44444444");
    // Disabled dave is not an owner, but his photo find still makes him discoverer.
    assertThat(e3.ownerIds()).containsExactly("alice");
    assertThat(e3.discovererId()).isEqualTo("dave");
    assertThat(e3.discoveredAt()).isEqualTo(Instant.parse("2026-01-02T08:00:00Z"));

    GroupSnapshot.Cluster e4 = snapshot.clustersById().get("e4");
    assertThat(e4.flavourId()).isEqualTo("flavour2");
    assertThat(e4.ownEanCodes()).containsExactly("55555555");
    assertThat(e4.flavourEanCodes()).containsExactlyInAnyOrder("55555555", "66666666");
    assertThat(e4.ownerIds()).containsExactly("bob", "carol");
    assertThat(e4.discovererId()).isEqualTo("carol");

    GroupSnapshot.Cluster e8 = snapshot.clustersById().get("e8");
    assertThat(e8.ownEanCodes()).isEmpty();
    assertThat(e8.flavourEanCodes()).containsExactlyInAnyOrder("55555555", "66666666");
    assertThat(e8.ownerIds()).containsExactly("alice");
    assertThat(e8.discovererId()).isEqualTo("alice");
    assertThat(e8.discoveredAt()).isEqualTo(Instant.parse("2026-01-04T09:00:00Z"));
    assertThat(e8.discovererReceivedAt()).isEqualTo(Instant.parse("2026-01-04T10:00:00Z"));

    GroupSnapshot.Cluster e9 = snapshot.clustersById().get("e9");
    assertThat(e9.ownEanCodes()).containsExactly("88888888");
    // 77777777 targets deleted edition e7, so it is not a flavour EAN of flavour5.
    assertThat(e9.flavourEanCodes()).containsExactlyInAnyOrder("88888888", "99999999");
    assertThat(e9.ownerIds()).containsExactly("carol");
    assertThat(e9.discovererId()).isEqualTo("eve");

    // Finds.
    assertThat(snapshot.allFindsOnActiveClusters())
        .extracting(GroupSnapshot.FindRow::id)
        .containsExactly("f2", "f1", "f3", "f5", "f4", "f7", "f6", "f11", "f12", "f13");
    assertThat(snapshot.activeFinds())
        .extracting(GroupSnapshot.FindRow::id)
        .containsExactly("f2", "f1", "f3", "f4", "f7", "f6", "f11", "f13");
    assertThat(snapshot.findsOf("alice"))
        .extracting(GroupSnapshot.FindRow::id)
        .containsExactly("f1", "f4", "f11");
    assertThat(snapshot.clusterFinds("e1"))
        .extracting(GroupSnapshot.FindRow::id)
        .containsExactly("f2", "f1", "f3");
    assertThat(snapshot.clusterFinds("e3"))
        .extracting(GroupSnapshot.FindRow::id)
        .containsExactly("f5", "f4");
    assertThat(snapshot.firstFindUserId()).isEqualTo("bob");
    assertThat(snapshot.distinctCountriesCount()).isEqualTo(5);

    // Active photos: deleted, inactive-user and inactive-cluster photos excluded.
    assertThat(snapshot.activePhotos())
        .extracting(GroupSnapshot.PhotoRow::id)
        .containsExactly("p1", "p2", "p3", "p5", "p9");
    assertThat(snapshot.activePhotos().get(1).canonicalId()).isEqualTo("e1");

    // Count maps.
    assertThat(snapshot.eanMappingsAddedByUser())
        .containsExactlyInAnyOrderEntriesOf(Map.of("alice", 4, "bob", 3, "carol", 2));
    assertThat(snapshot.correctionsMadeByUser())
        .containsExactlyInAnyOrderEntriesOf(Map.of("alice", 2, "bob", 1));
    assertThat(snapshot.activeMergesByUser())
        .containsExactlyInAnyOrderEntriesOf(Map.of("alice", 1, "bob", 1));
    // Created editions count every non-deleted edition row per creator, including merged
    // alias e2 (bob) and editions under deleted ancestors (e5 under deleted brand2, e6 under
    // deleted flavour4); soft-deleted e7 is excluded.
    assertThat(snapshot.createdEditionCountByUser())
        .containsExactlyInAnyOrderEntriesOf(Map.of("alice", 6, "bob", 2));
    // Cluster EAN scope: own edition EANs plus flavour-targeted EANs only.
    assertThat(snapshot.clusterEanCodes("e1"))
        .containsExactlyInAnyOrder("11111111", "22222222", "44444444");
    assertThat(snapshot.clusterEanCodes("e3")).containsExactlyInAnyOrder("11111111", "33333333");
    // Inactive-at: dave disabled, eve deleted, active members absent.
    assertThat(snapshot.memberInactiveAt("dave")).isEqualTo(Instant.parse("2026-01-02T10:00:00Z"));
    assertThat(snapshot.memberInactiveAt("eve")).isEqualTo(Instant.parse("2026-01-02T10:00:00Z"));
    assertThat(snapshot.memberInactiveAt("alice")).isNull();

    // Ranks.
    // alice, bob and carol each discovered one active cluster; ties break by earliest createdAt.
    assertThat(snapshot.discoveryRankByUser())
        .containsExactlyInAnyOrderEntriesOf(Map.of("alice", 1, "bob", 2, "carol", 3, "frank", 4));
    assertThat(snapshot.pointsRankByUser())
        .containsExactlyInAnyOrderEntriesOf(Map.of("alice", 1, "carol", 2, "bob", 3, "frank", 4));
  }

  @Test
  void emptyGroupLoadsEmptySnapshot() {
    GroupSnapshot snapshot = loader.load();
    assertThat(snapshot.allMembers()).isEmpty();
    assertThat(snapshot.clusters()).isEmpty();
    assertThat(snapshot.activeFinds()).isEmpty();
    assertThat(snapshot.firstFindUserId()).isNull();
    assertThat(snapshot.distinctCountriesCount()).isZero();
    assertThat(snapshot.discoveryRankByUser()).isEmpty();
    assertThat(snapshot.pointsRankByUser()).isEmpty();
  }

  @Test
  void activePhotosIncludeOnlyExtraPhotos() {
    insertUser("alice", "Alice", "ADMIN", "2026-01-01T10:00:00Z", null, null);
    insertUser("bob", "Bob", "MEMBER", "2026-01-01T11:00:00Z", null, null);
    insertBrand("brand1", "Brand One", "alice", null);
    insertFlavour("flavour1", "brand1", "Original", "alice", null);
    insertEdition("e1", "flavour1", "Edition One", "alice", null, null);
    insertEdition("e2", "flavour1", "Edition Two", "alice", null, null);
    insertFind(
        "f1", "e1", "alice", null, "2026-01-01T09:00:00Z", "2026-01-01T10:00:00Z", null, null);
    insertFind("f2", "e2", "bob", null, "2026-01-01T09:00:00Z", "2026-01-01T10:00:00Z", null, null);
    // Alice owns e1 and bob owns e2, so their unlinked non-title photos are extra photos.
    insertPhotoWithFlags("pExtra", "e1", "alice", null, 0, null);
    insertPhotoWithFlags("pBobExtra", "e2", "bob", null, 0, null);
    // Bob has no find on e1: an unlinked non-title photo there is staging, not an extra photo.
    insertPhotoWithFlags("pStaging", "e1", "bob", null, 0, null);
    insertPhotoWithFlags("pTitle", "e1", "alice", null, 1, null);
    insertPhotoWithFlags("pFind", "e1", "alice", null, 0, "f1");
    insertPhotoWithFlags("pDeleted", "e1", "alice", "2026-01-02T10:00:00Z", 0, null);

    GroupSnapshot snapshot = loader.load();

    assertThat(snapshot.activePhotos())
        .extracting(GroupSnapshot.PhotoRow::id)
        .containsExactly("pBobExtra", "pExtra");
  }

  @Test
  void createdEditionCountCountsMergedAliasesButNotSoftDeleted() {
    insertUser("alice", "Alice", "ADMIN", "2026-01-01T10:00:00Z", null, null);
    insertUser("bob", "Bob", "MEMBER", "2026-01-01T11:00:00Z", null, null);
    insertBrand("brand1", "Brand One", "alice", null);
    insertFlavour("flavour1", "brand1", "Original", "alice", null);
    insertEdition("eA", "flavour1", "Edition A", "alice", null, null);
    insertEdition("eB", "flavour1", "Edition B", "alice", null, null);
    insertEdition("eC", "flavour1", "Edition C", "alice", null, "2026-01-02T10:00:00Z");
    jdbcTemplate.update("UPDATE editions SET merged_into_id = 'eA' WHERE id = 'eB'");

    GroupSnapshot snapshot = loader.load();

    assertThat(snapshot.createdEditionCountByUser()).containsEntry("alice", 2);
    assertThat(snapshot.createdEditionCountByUser()).doesNotContainKey("bob");
  }

  @Test
  void createdEditionCountCountsEditionsUnderDeletedAncestorsAndDeletedCanonical() {
    insertUser("alice", "Alice", "ADMIN", "2026-01-01T10:00:00Z", null, null);
    insertUser("bob", "Bob", "MEMBER", "2026-01-01T11:00:00Z", null, null);
    insertBrand("brand1", "Brand One", "alice", null);
    insertBrand("brandDel", "Deleted Brand", "alice", "2026-01-02T10:00:00Z");
    insertFlavour("flavour1", "brand1", "Original", "alice", null);
    insertFlavour("flavourDel", "brand1", "Deleted Flavour", "alice", "2026-01-02T10:00:00Z");
    insertFlavour("flavourBrandDel", "brandDel", "Brand-Deleted Flavour", "alice", null);
    insertEdition("eLive", "flavour1", "Live Edition", "alice", null, null);
    // Non-deleted editions under soft-deleted flavour/brand ancestors still count.
    insertEdition(
        "eUnderDeletedFlavour", "flavourDel", "Under Deleted Flavour", "alice", null, null);
    insertEdition(
        "eUnderDeletedBrand", "flavourBrandDel", "Under Deleted Brand", "bob", null, null);
    // Non-deleted merged alias whose canonical edition is soft-deleted still counts.
    insertEdition(
        "eCanonical", "flavour1", "Canonical Edition", "alice", null, "2026-01-02T10:00:00Z");
    insertEdition("eAlias", "flavour1", "Alias Edition", "bob", "eCanonical", null);
    // Soft-deleted edition rows are excluded.
    insertEdition("eDeleted", "flavour1", "Deleted Edition", "alice", null, "2026-01-02T10:00:00Z");

    GroupSnapshot snapshot = loader.load();

    assertThat(snapshot.createdEditionCountByUser())
        .containsExactlyInAnyOrderEntriesOf(Map.of("alice", 2, "bob", 2));
  }

  @Test
  void clusterEanCodesExcludeSiblingEditionEans() {
    insertUser("alice", "Alice", "ADMIN", "2026-01-01T10:00:00Z", null, null);
    insertUser("bob", "Bob", "MEMBER", "2026-01-01T11:00:00Z", null, null);
    insertBrand("brand1", "Brand One", "alice", null);
    insertFlavour("flavour1", "brand1", "Original", "alice", null);
    insertEdition("eA", "flavour1", "Edition A", "alice", null, null);
    insertEdition("eB", "flavour1", "Edition B", "bob", null, null);
    insertEan("ean-777", "77777777", null, "eA", "alice");
    insertEan("ean-111", "11111111", null, "eB", "bob");
    insertEan("ean-555", "55555555", "flavour1", null, "alice");

    GroupSnapshot snapshot = loader.load();

    assertThat(snapshot.clusterEanCodes("eB")).containsExactlyInAnyOrder("11111111", "55555555");
    assertThat(snapshot.clusterEanCodes("eB")).doesNotContain("77777777");
    assertThat(snapshot.clusterEanCodesByCanonicalId().get("eB"))
        .containsExactlyInAnyOrder("11111111", "55555555");
    // flavourEanCodes still includes every flavour EAN for FLAVOUR_MULTI_EAN_OWNED.
    assertThat(snapshot.clustersById().get("eB").flavourEanCodes())
        .containsExactlyInAnyOrder("77777777", "11111111", "55555555");
  }

  @Test
  void firstFindUserIdUsesWholeHistoryIncludingDeletedEditionsAndFormerMembers() {
    insertUser("alice", "Alice", "ADMIN", "2026-01-01T10:00:00Z", null, null);
    insertUser("eve", "Eve", "MEMBER", "2026-01-01T11:00:00Z", null, "2026-01-02T10:00:00Z");
    insertBrand("brand1", "Brand One", "alice", null);
    insertFlavour("flavour1", "brand1", "Original", "alice", null);
    insertEdition("eDel", "flavour1", "Deleted Edition", "alice", null, "2026-01-02T10:00:00Z");
    insertEdition("eLive", "flavour1", "Live Edition", "alice", null, null);
    insertFind(
        "fEarly", "eDel", "eve", null, "2026-01-01T08:00:00Z", "2026-01-01T09:00:00Z", null, null);
    insertFind(
        "fLater",
        "eLive",
        "alice",
        null,
        "2026-01-01T09:00:00Z",
        "2026-01-01T10:00:00Z",
        null,
        null);

    GroupSnapshot snapshot = loader.load();

    // The deleted edition's find is not on an active cluster, yet it is first.
    assertThat(snapshot.allFindsOnActiveClusters())
        .extracting(GroupSnapshot.FindRow::id)
        .containsExactly("fLater");
    assertThat(snapshot.firstFindUserId()).isEqualTo("eve");
  }

  // --- seeding ---

  private void seed() {
    insertUser("alice", "Alice", "ADMIN", "2026-01-01T10:00:00Z", null, null);
    insertUser("bob", "Bob", "MEMBER", "2026-01-01T11:00:00Z", null, null);
    insertUser("carol", "Carol", "MEMBER", "2026-01-01T12:00:00Z", null, null);
    insertUser("dave", "Dave", "MEMBER", "2026-01-01T12:30:00Z", "2026-01-02T10:00:00Z", null);
    insertUser("eve", "Eve", "MEMBER", "2026-01-01T12:45:00Z", null, "2026-01-02T10:00:00Z");
    insertUser("frank", "Frank", "MEMBER", "2026-01-01T13:00:00Z", null, null);

    insertBrand("brand1", "Brand One", "alice", null);
    insertBrand("brand2", "Brand Two", "alice", "2026-01-02T10:00:00Z");
    insertBrand("brand3", "Brand Three", "alice", null);

    insertFlavour("flavour1", "brand1", "Original", "alice", null);
    insertFlavour("flavour2", "brand1", "Chocolate", "alice", null);
    insertFlavour("flavour3", "brand2", "Deleted Brand Flavour", "alice", null);
    insertFlavour("flavour4", "brand3", "Deleted Flavour", "alice", "2026-01-02T10:00:00Z");
    insertFlavour("flavour5", "brand1", "Vanilla", "alice", null);

    insertEdition("e1", "flavour1", "Edition One", "alice", null, null);
    insertEdition("e2", "flavour1", "Edition Two", "bob", "e1", null);
    insertEdition("e3", "flavour1", "Edition Three", "alice", null, null);
    insertEdition("e4", "flavour2", "Edition Four", "bob", null, null);
    insertEdition("e5", "flavour3", "Edition Five", "alice", null, null);
    insertEdition("e6", "flavour4", "Edition Six", "alice", null, null);
    insertEdition("e7", "flavour5", "Edition Seven", "carol", null, "2026-01-02T10:00:00Z");
    insertEdition("e8", "flavour2", "Edition Eight", "alice", null, null);
    insertEdition("e9", "flavour5", "Edition Nine", "alice", null, null);

    insertEan("ean-111", "11111111", "flavour1", null, "alice");
    insertEan("ean-222", "22222222", null, "e1", "bob");
    insertEan("ean-333", "33333333", null, "e3", "alice");
    insertEan("ean-444", "44444444", null, "e2", "bob");
    insertEan("ean-555", "55555555", null, "e4", "carol");
    insertEan("ean-666", "66666666", "flavour2", null, "alice");
    insertEan("ean-777", "77777777", null, "e7", "alice");
    insertEan("ean-888", "88888888", null, "e9", "bob");
    insertEan("ean-999", "99999999", "flavour5", null, "carol");

    insertPhoto("p1", "e1", "alice", null);
    insertPhoto("p2", "e2", "bob", null);
    insertPhoto("p3", "e3", "alice", null);
    insertPhoto("p4", "e3", "dave", null);
    insertPhoto("p5", "e4", "carol", null);
    insertPhoto("p6", "e9", "eve", null);
    insertPhoto("p7", "e1", "alice", "2026-01-02T10:00:00Z");
    insertPhoto("p8", "e5", "alice", null);
    insertPhoto("p9", "e8", "alice", null);

    insertFind(
        "f1", "e1", "alice", "p1", "2026-01-01T09:00:00Z", "2026-01-01T10:00:00Z", "Zurich", "CH");
    insertFind("f2", "e2", "bob", "p2", "2026-01-01T08:00:00Z", "2026-01-01T09:30:00Z", null, null);
    insertFind("f3", "e1", "bob", null, "2026-01-01T09:30:00Z", "2026-01-01T10:30:00Z", null, "DE");
    insertFind(
        "f4", "e3", "alice", "p3", "2026-01-02T09:00:00Z", "2026-01-02T10:00:00Z", null, "CH");
    insertFind(
        "f5", "e3", "dave", "p4", "2026-01-02T08:00:00Z", "2026-01-02T09:00:00Z", null, null);
    insertFind("f6", "e4", "bob", null, "2026-01-03T09:00:00Z", "2026-01-03T10:00:00Z", null, "FR");
    insertFind(
        "f7", "e4", "carol", "p5", "2026-01-03T08:00:00Z", "2026-01-03T09:00:00Z", null, "FR");
    insertFind(
        "f8", "e5", "alice", "p8", "2026-01-03T09:00:00Z", "2026-01-03T10:00:00Z", null, null);
    insertFind(
        "f9", "e6", "alice", null, "2026-01-03T09:00:00Z", "2026-01-03T10:00:00Z", null, null);
    insertFind(
        "f10", "e7", "alice", null, "2026-01-03T09:00:00Z", "2026-01-03T10:00:00Z", null, null);
    insertFind(
        "f11", "e8", "alice", "p9", "2026-01-04T09:00:00Z", "2026-01-04T10:00:00Z", null, "IT");
    insertFind(
        "f12", "e9", "eve", "p6", "2026-01-05T08:00:00Z", "2026-01-05T09:00:00Z", null, "ES");
    insertFind(
        "f13", "e9", "carol", null, "2026-01-05T09:00:00Z", "2026-01-05T10:00:00Z", null, "ES");

    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by, merged_at, undone_at)"
            + " VALUES ('m1', 'e2', 'e1', 'alice', ?, NULL)",
        Timestamps.format(Instant.parse("2026-01-02T10:00:00Z")));
    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by, merged_at, undone_at)"
            + " VALUES ('m2', 'e3', 'e1', 'alice', ?, ?)",
        Timestamps.format(Instant.parse("2026-01-02T10:00:00Z")),
        Timestamps.format(Instant.parse("2026-01-02T11:00:00Z")));
    jdbcTemplate.update(
        "INSERT INTO edition_merges (id, source_edition_id, target_edition_id, merged_by, merged_at, undone_at)"
            + " VALUES ('m3', 'e4', 'e8', 'bob', ?, NULL)",
        Timestamps.format(Instant.parse("2026-01-02T10:00:00Z")));

    insertRevision("r1", "alice");
    insertRevision("r2", "alice");
    insertRevision("r3", "bob");
  }

  private void insertUser(
      String id, String name, String role, String createdAt, String disabledAt, String deletedAt) {
    jdbcTemplate.update(
        "INSERT INTO users (id, display_name, role, created_at, disabled_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)",
        id,
        name,
        role,
        Timestamps.format(Instant.parse(createdAt)),
        disabledAt == null ? null : Timestamps.format(Instant.parse(disabledAt)),
        deletedAt == null ? null : Timestamps.format(Instant.parse(deletedAt)));
  }

  private void insertBrand(String id, String name, String createdBy, String deletedAt) {
    jdbcTemplate.update(
        "INSERT INTO brands (id, name, normalized_name, source, created_by, deleted_at, created_at, updated_at)"
            + " VALUES (?, ?, ?, 'OURS', ?, ?, ?, ?)",
        id,
        name,
        name.toLowerCase(),
        createdBy,
        deletedAt == null ? null : Timestamps.format(Instant.parse(deletedAt)),
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")),
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")));
  }

  private void insertFlavour(
      String id, String brandId, String name, String createdBy, String deletedAt) {
    jdbcTemplate.update(
        "INSERT INTO flavours (id, brand_id, name, normalized_name, source, created_by, deleted_at, created_at, updated_at)"
            + " VALUES (?, ?, ?, ?, 'OURS', ?, ?, ?, ?)",
        id,
        brandId,
        name,
        name.toLowerCase(),
        createdBy,
        deletedAt == null ? null : Timestamps.format(Instant.parse(deletedAt)),
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")),
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")));
  }

  private void insertEdition(
      String id,
      String flavourId,
      String name,
      String createdBy,
      String mergedIntoId,
      String deletedAt) {
    jdbcTemplate.update(
        "INSERT INTO editions (id, flavour_id, name, normalized_name, merged_into_id, source, created_by, deleted_at,"
            + " created_at, updated_at, edition_type) VALUES (?, ?, ?, ?, ?, 'OURS', ?, ?, ?, ?, 'SPECIAL')",
        id,
        flavourId,
        name,
        name.toLowerCase(),
        mergedIntoId,
        createdBy,
        deletedAt == null ? null : Timestamps.format(Instant.parse(deletedAt)),
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")),
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")));
  }

  private void insertEan(
      String id, String code, String flavourId, String editionId, String createdBy) {
    jdbcTemplate.update(
        "INSERT INTO eans (id, code, flavour_id, edition_id, source, created_by, created_at) VALUES (?, ?, ?, ?, 'OURS', ?, ?)",
        id,
        code,
        flavourId,
        editionId,
        createdBy,
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")));
  }

  private void insertPhoto(String id, String editionId, String userId, String deletedAt) {
    insertPhotoWithFlags(id, editionId, userId, deletedAt, 0, null);
  }

  private void insertPhotoWithFlags(
      String id, String editionId, String userId, String deletedAt, int isTitle, String findId) {
    jdbcTemplate.update(
        "INSERT INTO photos (id, edition_id, user_id, file_key, preview_key, bytes, preview_bytes, width, height,"
            + " is_title, find_id, created_at, deleted_at) VALUES (?, ?, ?, 'a.jpg', 'a-prev.jpg', 1000, 500, 800, 600, ?, ?, ?, ?)",
        id,
        editionId,
        userId,
        isTitle,
        findId,
        Timestamps.format(Instant.parse("2026-01-01T10:00:00Z")),
        deletedAt == null ? null : Timestamps.format(Instant.parse(deletedAt)));
  }

  private void insertFind(
      String id,
      String editionId,
      String userId,
      String photoId,
      String effective,
      String received,
      String placeText,
      String placeCountry) {
    jdbcTemplate.update(
        "INSERT INTO finds (id, edition_id, user_id, photo_id, client_found_at, effective_found_at, received_at,"
            + " place_text, place_country, discovery_bonus, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, ?)",
        id,
        editionId,
        userId,
        photoId,
        Timestamps.format(Instant.parse(effective)),
        Timestamps.format(Instant.parse(received)),
        placeText,
        placeCountry,
        Timestamps.format(Instant.parse(received)));
  }

  private void insertRevision(String id, String changedBy) {
    jdbcTemplate.update(
        "INSERT INTO content_revisions (id, entity_type, entity_id, field_name, old_value, new_value, changed_by, changed_at)"
            + " VALUES (?, 'BRAND', 'brand1', 'name', 'old', 'new', ?, ?)",
        id,
        changedBy,
        Timestamps.format(Instant.parse("2026-01-02T10:00:00Z")));
  }

  private static Path createTempFile() {
    try {
      return Files.createTempFile("scanister-snapshot-db-", ".db");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp database file", e);
    }
  }

  private static Path createTempDir() {
    try {
      return Files.createTempDirectory("scanister-snapshot-photos-");
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create temp photos directory", e);
    }
  }
}
