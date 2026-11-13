// Determines adaptive difficulty tiers based on recent puzzle accuracy and solving speed, 
// configures round time limits and hint availability, and provides tier display labels.
import { ADAPTIVE_RULES } from "../game/kingdoms.js";

function percent(value) {
  return `${Math.round(value * 100)}%`;
}

// Pure function: recent attempts in, tier decision out (easy to unit-test).
export function chooseTier(recentAttempts, rules = ADAPTIVE_RULES) {
  const { advanced, supportive } = rules.tiers;
  const count = recentAttempts.length;
  if (count < rules.minimumPuzzles) {
    return {
      tier: "standard",
      reason: `Standard settings until you have answered ${rules.minimumPuzzles} puzzles`,
      accuracy: null,
      averageSeconds: null,
    };
  }

  const correct = recentAttempts.filter((attempt) => attempt.outcome === "correct").length;
  const accuracy = correct / count;
  const averageSeconds = recentAttempts.reduce((sum, attempt) => sum + attempt.timeTakenMs, 0) / count / 1000;
  const summary = `${percent(accuracy)} correct, ${averageSeconds.toFixed(1)} s average over your last ${count} puzzles`;

  let tier = "standard";
  if (accuracy >= advanced.minAccuracy && averageSeconds <= advanced.maxAverageSeconds) tier = "advanced";
  else if (accuracy < supportive.maxAccuracy || averageSeconds > supportive.minAverageSeconds) tier = "supportive";

  return { tier, reason: summary, accuracy, averageSeconds };
}

export function createAdaptiveService({ games, rules = ADAPTIVE_RULES }) {
  // Settings for a new round in `kingdom` for this player.
  function settingsFor(playerId, kingdom) {
    if (!kingdom.timeLimitSeconds) {
      return { tier: "standard", timeLimitSeconds: null, hintsAllowed: false, reason: "Untimed kingdom" };
    }
    const decision = chooseTier(games.listRecentAttempts(playerId, rules.recentPuzzles), rules);
    const tier = rules.tiers[decision.tier];
    return {
      tier: decision.tier,
      timeLimitSeconds: Math.round(kingdom.timeLimitSeconds * tier.timeFactor),
      hintsAllowed: tier.hints,
      reason: decision.reason,
    };
  }

  return { settingsFor };
}

export function tierLabel(tier, rules = ADAPTIVE_RULES) {
  return rules.tiers[tier]?.label ?? tier;
}
