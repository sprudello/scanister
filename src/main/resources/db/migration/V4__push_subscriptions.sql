CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  failure_count INTEGER NOT NULL DEFAULT 0,
  disabled_at TEXT,
  last_success_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_push_subscriptions_user_id ON push_subscriptions(user_id);
