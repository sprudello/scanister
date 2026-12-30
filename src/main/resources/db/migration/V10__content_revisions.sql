CREATE TABLE content_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('BRAND','FLAVOUR','EDITION')),
  entity_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  old_value TEXT NOT NULL,
  new_value TEXT NOT NULL,
  changed_by TEXT NOT NULL REFERENCES users(id),
  changed_at TEXT NOT NULL
);
CREATE INDEX idx_content_revisions_entity
  ON content_revisions(entity_type, entity_id, changed_at DESC);
