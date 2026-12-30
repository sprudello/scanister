CREATE TABLE catalog_admin_audit (
  id TEXT PRIMARY KEY NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('EDITION_DELETE', 'EDITION_RESTORE')),
  edition_id TEXT NOT NULL REFERENCES editions(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_catalog_admin_audit_edition ON catalog_admin_audit(edition_id, created_at);
