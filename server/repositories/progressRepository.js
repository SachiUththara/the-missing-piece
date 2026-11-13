// Provides database operations for retrieving and updating player kingdom progress, 
// including kingdom unlocks, restoration achievements, and round performance statistics.
function toProgress(row) {
  if (!row) return null;
  return {
    playerId: row.player_id,
    kingdomId: row.kingdom_id,
    unlockedAt: row.unlocked_at,
    unlockedBySessionId: row.unlocked_by_session_id,
    firstRestoredAt: row.first_restored_at,
    bestScore: row.best_score,
    bestCorrect: row.best_correct,
    roundsPlayed: row.rounds_played,
    roundsRestored: row.rounds_restored,
  };
}

export function createProgressRepository(db) {
  const selectOne = db.prepare("SELECT * FROM player_progress WHERE player_id = ? AND kingdom_id = ?");
  const selectForPlayer = db.prepare("SELECT * FROM player_progress WHERE player_id = ?");
  const selectUnlockedBy = db.prepare(
    "SELECT kingdom_id FROM player_progress WHERE unlocked_by_session_id = ? ORDER BY kingdom_id"
  );
  const upsertUnlock = db.prepare(
    `INSERT INTO player_progress (player_id, kingdom_id, unlocked_at, unlocked_by_session_id)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (player_id, kingdom_id) DO UPDATE SET
       unlocked_at = COALESCE(unlocked_at, excluded.unlocked_at),
       unlocked_by_session_id = COALESCE(unlocked_by_session_id, excluded.unlocked_by_session_id)`
  );
  const upsertRound = db.prepare(
    `INSERT INTO player_progress
       (player_id, kingdom_id, first_restored_at, best_score, best_correct, rounds_played, rounds_restored)
     VALUES (?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT (player_id, kingdom_id) DO UPDATE SET
       first_restored_at = COALESCE(first_restored_at, excluded.first_restored_at),
       best_score        = MAX(best_score, excluded.best_score),
       best_correct      = MAX(best_correct, excluded.best_correct),
       rounds_played     = rounds_played + 1,
       rounds_restored   = rounds_restored + excluded.rounds_restored`
  );

  return {
    find(playerId, kingdomId) {
      return toProgress(selectOne.get(playerId, kingdomId));
    },
    listForPlayer(playerId) {
      return selectForPlayer.all(playerId).map(toProgress);
    },
    listUnlockedBySession(sessionId) {
      return selectUnlockedBy.all(sessionId).map((row) => row.kingdom_id);
    },
    unlock(playerId, kingdomId, at, sessionId = null) {
      upsertUnlock.run(playerId, kingdomId, at, sessionId);
    },
    recordRound(playerId, kingdomId, { score, correct, restored, at }) {
      upsertRound.run(playerId, kingdomId, restored ? at : null, score, correct, restored ? 1 : 0);
      return toProgress(selectOne.get(playerId, kingdomId));
    },
  };
}
