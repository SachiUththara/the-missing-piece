-- Creates database tables to store game sessions and individual puzzle attempts, including player progress, scores, timers, answers, and results.
CREATE TABLE game_sessions (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id           INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  kingdom_id          TEXT    NOT NULL,
  status              TEXT    NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'completed', 'failed', 'abandoned')),
  total_questions     INTEGER NOT NULL,
  lives_remaining     INTEGER NOT NULL,
  current_question    INTEGER NOT NULL DEFAULT 0,   -- number of the latest puzzle issued (0 = none yet)
  correct_count       INTEGER NOT NULL DEFAULT 0,
  score               INTEGER NOT NULL DEFAULT 0,
  xp                  INTEGER NOT NULL DEFAULT 0,
  time_limit_seconds  INTEGER,                      -- NULL = untimed kingdom
  started_at          INTEGER NOT NULL,
  completed_at        INTEGER
);

CREATE INDEX idx_game_sessions_player ON game_sessions(player_id, started_at);

CREATE TABLE puzzle_attempts (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id        INTEGER NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  question_number   INTEGER NOT NULL,
  source            TEXT    NOT NULL CHECK (source IN ('banana', 'fallback')),
  image_url         TEXT,                           -- original Banana image address (NULL for fallback)
  image_type        TEXT    NOT NULL,
  image_data        BLOB    NOT NULL,               -- downloaded once when issued, so the timer is fair
  correct_answer    INTEGER NOT NULL,
  issued_at         INTEGER NOT NULL,
  deadline_at       INTEGER,                        -- NULL = no time limit
  submitted_answer  INTEGER,
  outcome           TEXT    NOT NULL DEFAULT 'pending'
                    CHECK (outcome IN ('pending', 'correct', 'wrong', 'timeout')),
  answered_at       INTEGER,
  points_awarded    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (session_id, question_number)              -- each puzzle number exists once per round
);
