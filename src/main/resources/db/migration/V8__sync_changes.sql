CREATE TABLE sync_changes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('BRAND','FLAVOUR','EDITION','EAN','FIND','USER')),
  entity_id TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE INDEX idx_sync_changes_entity ON sync_changes(entity_type, entity_id);