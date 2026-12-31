-- E8-S1: yearly Wrapped snapshots, computed lazily on first request for a
-- completed year and immutable thereafter. One row per user and year.

CREATE TABLE wrapped_snapshots (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, year)
);