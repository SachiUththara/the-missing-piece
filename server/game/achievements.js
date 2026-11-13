// Defines the game's achievement catalogue, including earning conditions for victories, perfect rounds, 
// speed solving, successful gambles, and completing all kingdoms, with a helper to retrieve achievements by ID.
import { GAME_RULES, KINGDOMS } from "./kingdoms.js";

export const ACHIEVEMENTS = Object.freeze(
  [
    {
      id: "first-victory",
      name: "First Victory",
      icon: "🏆",
      description: "Restore your first kingdom (at least 4 of 5 correct).",
      earned: ({ passed }) => passed,
    },
    {
      id: "perfect-round",
      name: "Perfect Round",
      icon: "💎",
      description: "Find all 5 missing pieces in one round.",
      // Full length rounds only: a 2-puzzle Desert round does not count.
      earned: ({ session }) =>
        session.status === "completed" &&
        session.totalQuestions >= GAME_RULES.questionsPerSession &&
        session.correctCount === session.totalQuestions,
    },
    {
      id: "speed-solver",
      name: "Speed Solver",
      icon: "⚡",
      description: "Earn the speed bonus on 3 puzzles in one round.",
      earned: ({ attempts }) => attempts.filter((attempt) => attempt.speedBonus > 0).length >= 3,
    },
    {
      id: "desert-daredevil",
      name: "Desert Daredevil",
      icon: "🎲",
      description: "Win 2 gambles in one Desert of Secrets round.",
      earned: ({ attempts }) => attempts.filter((attempt) => attempt.gambled && attempt.outcome === "correct").length >= 2,
    },
    {
      id: "crystal-keeper",
      name: "Keeper of the Crystals",
      icon: "🔮",
      description: "Restore all three kingdoms and recover every Energy Crystal.",
      earned: ({ restoredKingdoms }) => restoredKingdoms >= KINGDOMS.length,
    },
  ].map(Object.freeze)
);

export function getAchievement(id) {
  return ACHIEVEMENTS.find((achievement) => achievement.id === id) ?? null;
}
