// Manages kingdom unlocking and player progression by checking unlock requirements, 
// recording completed rounds, unlocking subsequent kingdoms after successful restoration, and providing progress summaries.
import { KINGDOMS, getKingdom } from "../game/kingdoms.js";

export function createProgressService({ progress }) {
  function isUnlocked(playerId, kingdom) {
    if (!kingdom.requires) return true;
    return progress.find(playerId, kingdom.id)?.unlockedAt != null;
  }

  function lockedMessage(kingdom) {
    const required = getKingdom(kingdom.requires);
    return `Restore ${required.name} to unlock ${kingdom.name}`;
  }

  function onRoundEnded(session, { passed, at }) {
    progress.recordRound(session.playerId, session.kingdomId, {
      score: session.score,
      correct: session.correctCount,
      restored: passed,
      at,
    });
    if (!passed) return [];

    const unlocked = [];
    for (const kingdom of KINGDOMS) {
      if (kingdom.requires !== session.kingdomId || !kingdom.playable) continue;
      if (isUnlocked(session.playerId, kingdom)) continue;
      progress.unlock(session.playerId, kingdom.id, at, session.id);
      unlocked.push(kingdom);
    }
    return unlocked.map(({ id, name }) => ({ id, name }));
  }

  function unlockedBySession(sessionId) {
    return progress.listUnlockedBySession(sessionId).map((id) => ({ id, name: getKingdom(id).name }));
  }
  function getProgress(playerId) {
    const rows = new Map(progress.listForPlayer(playerId).map((row) => [row.kingdomId, row]));
    return KINGDOMS.map((kingdom) => {
      const row = rows.get(kingdom.id);
      const unlocked = kingdom.playable && isUnlocked(playerId, kingdom);
      return {
        kingdomId: kingdom.id,
        unlocked,
        restored: row?.firstRestoredAt != null,
        lockedReason: kingdom.playable && !unlocked ? lockedMessage(kingdom) : null,
        bestScore: row?.bestScore ?? 0,
        bestCorrect: row?.bestCorrect ?? 0,
        roundsPlayed: row?.roundsPlayed ?? 0,
        roundsRestored: row?.roundsRestored ?? 0,
      };
    });
  }

  return { isUnlocked, lockedMessage, onRoundEnded, unlockedBySession, getProgress };
}
