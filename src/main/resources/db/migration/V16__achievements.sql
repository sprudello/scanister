-- E6-S1: achievements catalogue and per-user earned achievements.
-- trigger_event_id stays a plain nullable TEXT column for now because feed_events
-- (E7-S1, V17) does not exist yet; E7-S1 wires the feed hook. No FK on trigger_event_id now.

CREATE TABLE achievements (
  code TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('BRONZE', 'SILVER', 'GOLD')),
  secret INTEGER NOT NULL DEFAULT 0 CHECK (secret IN (0, 1)),
  rule_type TEXT NOT NULL,
  rule_config TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order INTEGER NOT NULL
);
CREATE INDEX idx_achievements_active_sort ON achievements(active, sort_order);

CREATE TABLE user_achievements (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_code TEXT NOT NULL REFERENCES achievements(code) ON DELETE CASCADE,
  earned_at TEXT NOT NULL,
  trigger_event_id TEXT,
  PRIMARY KEY (user_id, achievement_code)
);
CREATE INDEX idx_user_achievements_code ON user_achievements(achievement_code);