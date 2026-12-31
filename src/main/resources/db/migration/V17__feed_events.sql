-- E7-S1: feed event log for discoveries, finds, achievements and ranking takeovers.

CREATE TABLE feed_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('DISCOVERY','FIND','ACHIEVEMENT','FIRST_PLACE_TAKEOVER')),
  actor_user_id TEXT REFERENCES users(id),
  actor_name_snapshot TEXT NOT NULL,
  edition_id TEXT REFERENCES editions(id),
  edition_name_snapshot TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_feed_events_created_at ON feed_events(created_at DESC, id DESC);
CREATE INDEX idx_feed_events_actor_user_id ON feed_events(actor_user_id);