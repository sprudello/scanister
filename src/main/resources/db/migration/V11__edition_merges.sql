CREATE TABLE edition_merges (
  id TEXT PRIMARY KEY NOT NULL,
  source_edition_id TEXT NOT NULL REFERENCES editions(id),
  target_edition_id TEXT NOT NULL REFERENCES editions(id),
  merged_by TEXT NOT NULL REFERENCES users(id),
  merged_at TEXT NOT NULL,
  undone_by TEXT REFERENCES users(id),
  undone_at TEXT,
  CHECK (source_edition_id <> target_edition_id)
);

CREATE INDEX idx_edition_merges_source ON edition_merges(source_edition_id);
CREATE INDEX idx_edition_merges_target ON edition_merges(target_edition_id);
