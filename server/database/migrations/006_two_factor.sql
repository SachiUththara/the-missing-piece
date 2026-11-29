-- Migration 006: two-factor login (TOTP authenticator codes).

-- The player's authenticator secret (Base32). Stored only while setting up or when switched on.
ALTER TABLE players ADD COLUMN totp_secret TEXT;
ALTER TABLE players ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;
-- The last 30-second step a code was accepted for, so the same code cannot be used twice.
ALTER TABLE players ADD COLUMN totp_last_step INTEGER;

-- A two-factor login: the password was right, now a code is needed.
-- Like sessions, only a SHA-256 hash of the challenge token is stored.
CREATE TABLE login_challenges (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash  TEXT    NOT NULL UNIQUE,
  player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0
);
