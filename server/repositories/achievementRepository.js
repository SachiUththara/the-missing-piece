// Provides database operations for awarding achievements and retrieving a player's earned achievements or 
// achievements unlocked during a specific game session.
export function createAchievementRepository(db) {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO player_achievements (player_id, achievement_id, session_id, unlocked_at)
     VALUES (?, ?, ?, ?)`
  );
  const selectForPlayer = db.prepare(
    "SELECT achievement_id, session_id, unlocked_at FROM player_achievements WHERE player_id = ?"
  );
  const selectForSession = db.prepare(
    "SELECT achievement_id FROM player_achievements WHERE session_id = ? ORDER BY unlocked_at, achievement_id"
  );

  return {
    award(playerId, achievementId, sessionId, at) {
      return insert.run(playerId, achievementId, sessionId, at).changes === 1;
    },
    listForPlayer(playerId) {
      return selectForPlayer.all(playerId).map((row) => ({
        achievementId: row.achievement_id,
        sessionId: row.session_id,
        unlockedAt: row.unlocked_at,
      }));
    },
    listForSession(sessionId) {
      return selectForSession.all(sessionId).map((row) => row.achievement_id);
    },
  };
}
