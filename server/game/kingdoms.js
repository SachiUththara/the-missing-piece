// Defines the game rules, difficulty levels, scoring hints, kingdom details, and helper functions for managing game settings.
export const GAME_RULES = Object.freeze({
  questionsPerSession: 5,
  startingLives: 3,
  passMark: 4, // correct answers needed (out of 5) to restore a kingdom
  answerGraceMs: 1500, // allowance for network delay after a deadline
});
export const ADAPTIVE_RULES = Object.freeze({
  recentPuzzles: 10, // look at the last 10 answered puzzles
  minimumPuzzles: 5, // fewer than this: standard tier
  tiers: Object.freeze({
    advanced: Object.freeze({
      label: "Advanced",
      minAccuracy: 0.8, // at least 80% correct...
      maxAverageSeconds: 20, // ...and answering in 20 s or less on average
      timeFactor: 2 / 3, // 45 s -> 30 s
      hints: false,
    }),
    standard: Object.freeze({ label: "Standard", timeFactor: 1, hints: false }),
    supportive: Object.freeze({
      label: "Supportive",
      maxAccuracy: 0.5, // below 50% correct...
      minAverageSeconds: 35, // ...or slower than 35 s on average
      timeFactor: 4 / 3, // 45 s -> 60 s
      hints: true,
    }),
  }),
});

export const HINT_POINTS = 50;

export const KINGDOMS = Object.freeze([
  {
    id: "enchanted-forest",
    order: 1,
    name: "Enchanted Forest",
    description: "Learn the ways of the missing piece. No countdown - take your time.",
    timeLimitSeconds: null,
    imageUrl: "/assets/kingdoms/enchanted-forest.jpg",
    crystal: Object.freeze({ name: "Emerald Crystal", bonusPoints: 0 }),
    playable: true,
  },
  {
    id: "frozen-peaks",
    requires: "enchanted-forest",
    order: 2,
    name: "Frozen Peaks",
    description: "The ice is cracking: 45 seconds per puzzle, with a bonus for quick answers.",
    timeLimitSeconds: 45,
    imageUrl: "/assets/kingdoms/frozen-peaks.jpg",
    crystal: Object.freeze({ name: "Frost Crystal", bonusPoints: 0 }),
    playable: true,
  },
  {
    id: "desert-of-secrets",
    requires: "frozen-peaks",
    order: 3,
    name: "Desert of Secrets",
    description: "2 puzzles, 20 seconds each, 2 lives. Gamble on a puzzle for double points - but a wrong gamble costs both lives.",
    timeLimitSeconds: 20,
    questions: 2,
    passMark: 2,
    adaptive: false,
    speedBonus: false,
    startingLives: 2,
    gamble: Object.freeze({ points: 200, livesLost: 2 }),
    imageUrl: "/assets/kingdoms/desert-of-secrets.jpg",
    crystal: Object.freeze({ name: "Sun Crystal", bonusPoints: 150 }),
    playable: true,
  },
].map(Object.freeze));

export function startingLivesFor(kingdom, rules = GAME_RULES) {
  return kingdom.startingLives ?? rules.startingLives;
}

export function questionsFor(kingdom, rules = GAME_RULES) {
  return kingdom.questions ?? rules.questionsPerSession;
}

export function passMarkFor(kingdom, rules = GAME_RULES) {
  return kingdom.passMark ?? rules.passMark;
}

export function getKingdom(id) {
  return KINGDOMS.find((kingdom) => kingdom.id === id) ?? null;
}
