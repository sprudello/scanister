package ch.sprudello.scanister.catalog;

import ch.sprudello.scanister.auth.Timestamps;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Append-only audit trail of admin catalogue actions (E3-S5). */
@Repository
public class CatalogAuditRepository {

  private final JdbcTemplate jdbcTemplate;

  public CatalogAuditRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /** Records one admin action on an edition (E3-S5). */
  public void insert(String action, String editionId, String actorId, Instant now) {
    jdbcTemplate.update(
        "INSERT INTO catalog_admin_audit (id, action, edition_id, actor_id, created_at)"
            + " VALUES (?, ?, ?, ?, ?)",
        UUID.randomUUID().toString(),
        action,
        editionId,
        actorId,
        Timestamps.format(now));
  }
}
