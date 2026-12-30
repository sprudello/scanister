package ch.sprudello.scanister.sync;

import ch.sprudello.scanister.auth.ApiException;
import ch.sprudello.scanister.auth.Timestamps;
import java.time.Clock;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Appends rows to the catalogue change log ({@code sync_changes}) so the phone can pull deltas.
 * Every mutation that changes catalogue or personal state must record its entity here inside the
 * same transaction, so a rollback never leaves a leaked change row behind.
 */
@Component
public class SyncChangeRecorder {

  public static final String BRAND = "BRAND";
  public static final String FLAVOUR = "FLAVOUR";
  public static final String EDITION = "EDITION";
  public static final String EAN = "EAN";
  public static final String FIND = "FIND";
  public static final String USER = "USER";

  private static final Set<String> ENTITY_TYPES = Set.of(BRAND, FLAVOUR, EDITION, EAN, FIND, USER);

  private final JdbcTemplate jdbcTemplate;
  private final Clock clock;

  public SyncChangeRecorder(JdbcTemplate jdbcTemplate, Clock clock) {
    this.jdbcTemplate = jdbcTemplate;
    this.clock = clock;
  }

  /** Records a change for the given entity type and id. */
  public void record(String entityType, String entityId) {
    if (entityType == null || !ENTITY_TYPES.contains(entityType)) {
      throw new ApiException(
          HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Invalid sync entity type");
    }
    jdbcTemplate.update(
        "INSERT INTO sync_changes (entity_type, entity_id, changed_at) VALUES (?, ?, ?)",
        entityType,
        entityId,
        Timestamps.format(clock.instant()));
  }

  public void recordBrand(String brandId) {
    record(BRAND, brandId);
  }

  public void recordFlavour(String flavourId) {
    record(FLAVOUR, flavourId);
  }

  public void recordEdition(String editionId) {
    record(EDITION, editionId);
  }

  public void recordEan(String code) {
    record(EAN, code);
  }

  public void recordFind(String findId) {
    record(FIND, findId);
  }

  public void recordUser(String userId) {
    record(USER, userId);
  }
}
