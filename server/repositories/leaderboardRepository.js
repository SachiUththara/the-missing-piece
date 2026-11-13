// Manages leaderboard data by retrieving top players, calculating rankings, and counting ranked players.
export function createLeaderboardRepository(db) {
  const selectTop = db.prepare(
    `SELECT p.id, p.display_name, p.total_points, p.total_xp,
            (SELECT COUNT(*) FROM player_progress pp
             WHERE pp.player_id = p.id AND pp.first_restored_at IS NOT NULL) AS kingdoms_restored,
            (SELECT COUNT(*) FROM player_achievements pa WHERE pa.player_id = p.id) AS achievements
     FROM players p
     WHERE p.total_points > 0
     ORDER BY p.total_points DESC, p.total_xp DESC, p.id ASC
     LIMIT ?`
  );
  // Rank = 1 + number of players ahead in the same ordering.
  const selectRank = db.prepare(
    `SELECT COUNT(*) + 1 AS rank FROM players
     WHERE total_points > ?1
        OR (total_points = ?1 AND (total_xp > ?2 OR (total_xp = ?2 AND id < ?3)))`
  );
  const selectCount = db.prepare("SELECT COUNT(*) AS n FROM players WHERE total_points > 0");

  return {
    listTop(limit) {
      return selectTop.all(limit).map((row) => ({
        playerId: row.id,
        displayName: row.display_name,
        totalPoints: row.total_points,
        totalXp: row.total_xp,
        kingdomsRestored: row.kingdoms_restored,
        achievements: row.achievements,
      }));
    },
    rankOf({ id, totalPoints, totalXp }) {
      return selectRank.get(totalPoints, totalXp, id).rank;
    },
    countRanked() {
      return selectCount.get().n;
    },
  };
}
