-- E7-S4: per-category push notification preferences (default off) and the last
-- successful/attempted bundled dispatch instant per user. last_notified_rowid is the
-- SQLite rowid watermark of feed_events claimed by that dispatch attempt; it is the
-- monotonic event cursor (last_notified_at only drives the cooldown).

CREATE TABLE notification_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  discoveries INTEGER NOT NULL DEFAULT 0 CHECK (discoveries IN (0, 1)),
  finds INTEGER NOT NULL DEFAULT 0 CHECK (finds IN (0, 1)),
  achievements INTEGER NOT NULL DEFAULT 0 CHECK (achievements IN (0, 1)),
  ranking INTEGER NOT NULL DEFAULT 0 CHECK (ranking IN (0, 1)),
  last_notified_at TEXT,
  last_notified_rowid INTEGER
);