-- Create players Table to store player account details.
CREATE TABLE players (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  username       TEXT    NOT NULL UNIQUE COLLATE NOCASE,  -- "Nova" and "nova" are the same account
  display_name   TEXT    NOT NULL,
  password_hash  TEXT    NOT NULL,                        -- Stores the hashed password instead of the actual password.
  total_points   INTEGER NOT NULL DEFAULT 0,
  total_xp       INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  last_login_at  INTEGER
);

-- Create auth_sessions Table to keep track of player login sessions.
CREATE TABLE auth_sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash  TEXT    NOT NULL UNIQUE,
  player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);

-- Create index idx_auth_sessions_player to make it easier to find sessions using the player ID.
CREATE INDEX idx_auth_sessions_player ON auth_sessions(player_id);
