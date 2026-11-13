// Manages achievement evaluation, awarding newly earned achievements, and retrieving achievement details for game sessions and players.
import { ACHIEVEMENTS, getAchievement } from "../game/achievements.js";

function publicAchievement({ id, name, icon, description }) {
  return { id, name, icon, description };
}

export function createAchievementService({ achievements, games, progress = null }) {
  // Returns the achievements newly earned by this round.
  function onRoundEnded(session, { passed, at }) {
    const attempts = games.listAttempts(session.id);
    const restoredKingdoms = progress
      ? progress.listForPlayer(session.playerId).filter((row) => row.firstRestoredAt !== null).length
      : 0;
    const earned = [];
    for (const achievement of ACHIEVEMENTS) {
      if (!achievement.earned({ session, attempts, passed, restoredKingdoms })) continue;
      if (achievements.award(session.playerId, achievement.id, session.id, at)) {
        earned.push(publicAchievement(achievement));
      }
    }
    return earned;
  }

  function earnedInSession(sessionId) {
    return achievements.listForSession(sessionId).map((id) => publicAchievement(getAchievement(id)));
  }

  function listForPlayer(playerId) {
    const owned = new Map(achievements.listForPlayer(playerId).map((row) => [row.achievementId, row]));
    return ACHIEVEMENTS.map((achievement) => ({
      ...publicAchievement(achievement),
      unlocked: owned.has(achievement.id),
      unlockedAt: owned.get(achievement.id)?.unlockedAt ?? null,
    }));
  }

  return { onRoundEnded, earnedInSession, listForPlayer };
}
