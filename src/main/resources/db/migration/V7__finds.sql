CREATE TABLE finds (
  id TEXT PRIMARY KEY,
  edition_id TEXT NOT NULL REFERENCES editions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  photo_id TEXT REFERENCES photos(id),
  client_found_at TEXT,
  effective_found_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  place_text TEXT,
  place_country TEXT,
  discovery_bonus INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (edition_id, user_id)
);
CREATE INDEX idx_finds_edition_id ON finds(edition_id);
CREATE INDEX idx_finds_user_id ON finds(user_id);
ALTER TABLE photos ADD COLUMN find_id TEXT REFERENCES finds(id);
CREATE INDEX idx_photos_find_id ON photos(find_id);

-- Data integrity: exactly one title photo per edition, and at most one find linked to a photo.
CREATE UNIQUE INDEX idx_photos_title_per_edition ON photos(edition_id) WHERE is_title = 1;
CREATE UNIQUE INDEX idx_photos_find_link ON photos(find_id) WHERE find_id IS NOT NULL;
