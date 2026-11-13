// Builds the leaderboard with player rankings, levels, scores, achievements, restored kingdoms, and the current player's position.
import { levelForXp } from "./scoringService.js";

export const LEADERBOARD_SIZE = 10;

export function createLeaderboardService({ leaderboard }) {
  function getLeaderboard(player) {
    const top = leaderboard.listTop(LEADERBOARD_SIZE);
    const entries = top.map((row, index) => ({
      rank: index + 1,
      displayName: row.displayName,
      level: levelForXp(row.totalXp),
      totalPoints: row.totalPoints,
      kingdomsRestored: row.kingdomsRestored,
      achievements: row.achievements,
      isYou: row.playerId === player.id,
    }));
    return {
      entries,
      rankedPlayers: leaderboard.countRanked(),
      you: {
        displayName: player.displayName,
        totalPoints: player.totalPoints,
        level: levelForXp(player.totalXp),
        // Players without points are not ranked yet.
        rank: player.totalPoints > 0 ? leaderboard.rankOf(player) : null,
      },
    };
  }

  return { getLeaderboard };
}
