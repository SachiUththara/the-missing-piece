-- 1 = the player gambled on this puzzle (double points, or two lives lost).
ALTER TABLE puzzle_attempts ADD COLUMN gambled INTEGER NOT NULL DEFAULT 0;

-- Bonus points for recovering the kingdom's crystal (already included in score).
ALTER TABLE game_sessions ADD COLUMN crystal_bonus INTEGER NOT NULL DEFAULT 0;
