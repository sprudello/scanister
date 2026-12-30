-- E5-S3: private wish list per user. Rows stay for merged aliases and soft-deleted editions;
-- reads resolve the canonical edition and hide deleted clusters until restored.
CREATE TABLE wishlist_items (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, edition_id)
);
CREATE INDEX idx_wishlist_items_edition ON wishlist_items(edition_id);
CREATE INDEX idx_wishlist_items_user_created ON wishlist_items(user_id, created_at DESC);
