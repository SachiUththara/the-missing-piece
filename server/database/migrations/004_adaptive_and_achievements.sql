-- Adds difficulty tier and hint tracking, records puzzle speed bonuses, and 
-- creates player achievement tracking with indexes and backfills for existing player achievements.
ALTER TABLE game_sessions ADD COLUMN tier TEXT NOT NULL DEFAULT 'standard'
  CHECK (tier IN ('advanced', 'standard', 'supportive'));
ALTER TABLE game_sessions ADD COLUMN hints_allowed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_sessions ADD COLUMN tier_reason TEXT;   -- e.g. "85% correct, 12.0 s average…" (shown to the player)

ALTER TABLE puzzle_attempts ADD COLUMN hint_used INTEGER NOT NULL DEFAULT 0;
ALTER TABLE puzzle_attempts ADD COLUMN speed_bonus INTEGER NOT NULL DEFAULT 0;

-- Before this migration a speed bonus was only visible as 150 points.
UPDATE puzzle_attempts SET speed_bonus = points_awarded - 100 WHERE points_awarded > 100;

-- One row per achievement a player has earned (catalogue in server/game/achievements.js).
CREATE TABLE player_achievements (
  player_id       INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  achievement_id  TEXT    NOT NULL,
  session_id      INTEGER REFERENCES game_sessions(id) ON DELETE SET NULL,  -- the round that earned it
  unlocked_at     INTEGER NOT NULL,
  PRIMARY KEY (player_id, achievement_id)
);

CREATE INDEX idx_player_achievements_session ON player_achievements(session_id);
CREATE INDEX idx_players_leaderboard ON players(total_points DESC, total_xp DESC);

-- Back fill achievements from rounds played before this migration.
-- First Victory: the first restored round (pass mark 4).
INSERT INTO player_achievements (player_id, achievement_id, session_id, unlocked_at)
SELECT player_id, 'first-victory', id, completed_at FROM game_sessions s
WHERE status = 'completed' AND correct_count >= 4
  AND completed_at = (SELECT MIN(completed_at) FROM game_sessions
                      WHERE player_id = s.player_id AND status = 'completed' AND correct_count >= 4)
GROUP BY player_id;

-- Perfect Round: 5 of 5 correct.
INSERT INTO player_achievements (player_id, achievement_id, session_id, unlocked_at)
SELECT player_id, 'perfect-round', id, MIN(completed_at) FROM game_sessions
WHERE status = 'completed' AND correct_count = total_questions
GROUP BY player_id;

-- Speed Solver: the speed bonus on at least 3 puzzles in one round.
INSERT INTO player_achievements (player_id, achievement_id, session_id, unlocked_at)
SELECT s.player_id, 'speed-solver', s.id, MIN(s.completed_at) FROM game_sessions s
WHERE s.completed_at IS NOT NULL
  AND (SELECT COUNT(*) FROM puzzle_attempts a WHERE a.session_id = s.id AND a.speed_bonus > 0) >= 3
GROUP BY s.player_id;
