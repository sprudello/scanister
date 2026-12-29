CREATE TABLE user_invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX idx_user_invites_created_by ON user_invites(created_by);

CREATE TABLE recovery_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX idx_recovery_tokens_user_id ON recovery_tokens(user_id);

CREATE TABLE webauthn_challenges_new (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  invite_id TEXT REFERENCES user_invites(id) ON DELETE CASCADE,
  recovery_id TEXT REFERENCES recovery_tokens(id) ON DELETE CASCADE,
  challenge_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('REGISTRATION', 'AUTHENTICATION')),
  consumed_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

INSERT INTO webauthn_challenges_new (id, user_id, invite_id, recovery_id, challenge_hash, kind, consumed_at, attempts, created_at, expires_at)
SELECT id, user_id, invite_id, recovery_id, challenge_hash, kind, consumed_at, attempts, created_at, expires_at FROM webauthn_challenges;

DROP TABLE webauthn_challenges;

ALTER TABLE webauthn_challenges_new RENAME TO webauthn_challenges;

CREATE INDEX idx_webauthn_challenges_hash ON webauthn_challenges(challenge_hash);
