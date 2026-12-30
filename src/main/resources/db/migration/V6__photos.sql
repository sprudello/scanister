CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  edition_id TEXT NOT NULL REFERENCES editions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  file_key TEXT NOT NULL,
  preview_key TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  preview_bytes INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  is_title INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_photos_edition_id ON photos(edition_id);
CREATE INDEX idx_photos_user_id ON photos(user_id);
