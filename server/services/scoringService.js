// Calculates player scores, experience points, levels, speed bonuses, and lives lost based on puzzle results and game rules.
import { HINT_POINTS } from "../game/kingdoms.js";

export const POINTS_PER_CORRECT = 100;
export const XP_PER_CORRECT = 10;
export const SPEED_BONUS_POINTS = 50;
export const SPEED_BONUS_FRACTION = 1 / 3;

export const XP_PER_LEVEL = 100;

export function levelForXp(xp) {
  return Math.floor(xp / XP_PER_LEVEL) + 1;
}

export function scoreAnswer({ outcome, timeLimitSeconds = null, elapsedMs = 0, hintUsed = false, gamble = null }) {
  if (outcome !== "correct") return { points: 0, xp: 0, speedBonus: 0 };
  if (hintUsed) return { points: HINT_POINTS, xp: XP_PER_CORRECT, speedBonus: 0 };
  if (gamble) return { points: gamble.points, xp: XP_PER_CORRECT, speedBonus: 0 };

  const quick =
    timeLimitSeconds !== null && elapsedMs <= timeLimitSeconds * 1000 * SPEED_BONUS_FRACTION;
  const speedBonus = quick ? SPEED_BONUS_POINTS : 0;
  return { points: POINTS_PER_CORRECT + speedBonus, xp: XP_PER_CORRECT, speedBonus };
}

export function livesLost({ outcome, gamble = null }) {
  if (outcome === "correct") return 0;
  return gamble ? gamble.livesLost : 1;
}
