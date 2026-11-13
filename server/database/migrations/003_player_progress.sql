-- Manages player progress for each kingdom, including unlock status, restoration achievements, best scores, and round statistics. 
-- Also backfills existing progress from previous game sessions and preserves Frozen Peaks access for players who had already restored the Enchanted Forest.
CREATE TABLE player_progress (
  player_id               INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  kingdom_id              TEXT    NOT NULL,
  unlocked_at             INTEGER,                        -- NULL = locked (or never needed unlocking)
  unlocked_by_session_id  INTEGER REFERENCES game_sessions(id) ON DELETE SET NULL,
  first_restored_at       INTEGER,                        -- first round with >= 4/5 correct
  best_score              INTEGER NOT NULL DEFAULT 0,
  best_correct            INTEGER NOT NULL DEFAULT 0,
  rounds_played           INTEGER NOT NULL DEFAULT 0,     -- completed + failed (not abandoned)
  rounds_restored         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (player_id, kingdom_id)
);

-- Back fill from rounds played before this migration.
-- The pass mark (4) is written out here because SQL cannot read kingdoms.js.
INSERT INTO player_progress
  (player_id, kingdom_id, first_restored_at, best_score, best_correct, rounds_played, rounds_restored)
SELECT player_id,
       kingdom_id,
       MIN(CASE WHEN status = 'completed' AND correct_count >= 4 THEN completed_at END),
       MAX(score),
       MAX(correct_count),
       COUNT(*),
       SUM(status = 'completed' AND correct_count >= 4)
FROM game_sessions
WHERE status IN ('completed', 'failed')
GROUP BY player_id, kingdom_id;

-- Players who had already restored the Enchanted Forest keep access to Frozen Peaks.
INSERT INTO player_progress (player_id, kingdom_id, unlocked_at)
SELECT player_id, 'frozen-peaks', first_restored_at
FROM player_progress
WHERE kingdom_id = 'enchanted-forest' AND first_restored_at IS NOT NULL
ON CONFLICT (player_id, kingdom_id) DO UPDATE SET unlocked_at = excluded.unlocked_at;
