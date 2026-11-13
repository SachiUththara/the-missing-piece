// Tests the main game features, including scoring, puzzle rounds, timers, 
// kingdom unlocking, player progress, adaptive difficulty, hints, and answer validation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../server/database/connection.js";
import { createPlayerRepository } from "../server/repositories/playerRepository.js";
import { createGameRepository } from "../server/repositories/gameRepository.js";
import { createGameService } from "../server/services/gameService.js";
import { scoreAnswer } from "../server/services/scoringService.js";
import { createProgressRepository } from "../server/repositories/progressRepository.js";
import { createProgressService } from "../server/services/progressService.js";
import { createAdaptiveService, chooseTier } from "../server/services/adaptiveService.js";

function setup() {
  const db = openDatabase(":memory:");
  const clock = { time: 1_000_000 };
  const players = createPlayerRepository(db);
  const games = createGameRepository(db);
  const puzzleSource = {
    next: async () => ({
      source: "banana",
      imageUrl: "https://example.test/p.png",
      imageType: "image/png",
      imageData: Buffer.from([1, 2, 3]),
      solution: 7,
    }),
  };
  const progress = createProgressRepository(db);
  const progressService = createProgressService({ progress });
  const adaptiveService = createAdaptiveService({ games });
  const service = createGameService({ games, players, puzzleSource, progressService, adaptiveService, now: () => clock.time });
  const player = players.create({ username: "tester", displayName: "Tester", passwordHash: "x", createdAt: 0 });
  progress.unlock(player.id, "frozen-peaks", 0);
  return { db, clock, players, games, progress, service, playerId: player.id };
}

async function answerAll(service, playerId, sessionId, answers) {
  let state;
  for (let i = 0; i < answers.length; i++) {
    if (i > 0) await service.nextQuestion(playerId, sessionId);
    state = service.submitAnswer(playerId, sessionId, i + 1, answers[i]).state;
  }
  return state;
}

// ---------- scoring rules ----------

test("scoring: +100/+10 for correct, nothing otherwise, +50 speed bonus when quick", () => {
  assert.deepEqual(scoreAnswer({ outcome: "correct" }), { points: 100, xp: 10, speedBonus: 0 });
  assert.deepEqual(scoreAnswer({ outcome: "wrong" }), { points: 0, xp: 0, speedBonus: 0 });
  assert.deepEqual(scoreAnswer({ outcome: "timeout" }), { points: 0, xp: 0, speedBonus: 0 });
  assert.equal(scoreAnswer({ outcome: "correct", timeLimitSeconds: 45, elapsedMs: 10_000 }).points, 150);
  assert.equal(scoreAnswer({ outcome: "correct", timeLimitSeconds: 45, elapsedMs: 30_000 }).points, 100);
});

// ---------- rounds ----------

test("a new round starts with puzzle 1, 3 lives, and no answer revealed", async () => {
  const { service, playerId } = setup();
  const state = await service.startGame(playerId, "enchanted-forest");
  assert.equal(state.status, "active");
  assert.equal(state.questionNumber, 1);
  assert.equal(state.totalQuestions, 5);
  assert.equal(state.livesRemaining, 3);
  assert.equal(state.question.deadlineAt, null, "Enchanted Forest is untimed");
  assert.equal(JSON.stringify(state).includes("correctAnswer"), false);
});

test("unknown or locked kingdoms cannot be started", async () => {
  const { service, playerId } = setup();
  await assert.rejects(service.startGame(playerId, "atlantis"), { status: 400 });
  await assert.rejects(service.startGame(playerId, "lost-castle"), { status: 400 });
});

test("a correct answer scores and is added to the player's saved totals", async () => {
  const { service, players, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  const { result, state } = service.submitAnswer(playerId, sessionId, 1, 7);
  assert.equal(result.outcome, "correct");
  assert.equal(result.correctAnswer, 7, "revealed after answering");
  assert.equal(state.score, 100);
  assert.equal(state.livesRemaining, 3);
  assert.equal(players.findById(playerId).totalPoints, 100);
});

test("a wrong answer costs a life and scores nothing", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  const { result, state } = service.submitAnswer(playerId, sessionId, 1, 3);
  assert.equal(result.outcome, "wrong");
  assert.equal(state.livesRemaining, 2);
  assert.equal(state.score, 0);
  assert.equal(state.canContinue, true);
});

test("five answers complete the round; 4+ correct restores the kingdom", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  const state = await answerAll(service, playerId, sessionId, [7, 7, 1, 7, 7]);
  assert.equal(state.status, "completed");
  const results = service.getResults(playerId, sessionId);
  assert.equal(results.outcome, "restored");
  assert.equal(results.correctCount, 4);
  assert.equal(results.score, 400);
  assert.equal(results.questions.length, 5);
});

test("a completed round with fewer than 4 correct is 'incomplete'", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  await answerAll(service, playerId, sessionId, [7, 7, 7, 1, 1]);
  assert.equal(service.getResults(playerId, sessionId).outcome, "incomplete");
});

test("losing all 3 lives ends the round early (game over)", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  const state = await answerAll(service, playerId, sessionId, [1, 2, 3]);
  assert.equal(state.status, "failed");
  assert.equal(state.livesRemaining, 0);
  await assert.rejects(service.nextQuestion(playerId, sessionId), { status: 409 });
  assert.equal(service.getResults(playerId, sessionId).outcome, "out-of-lives");
});

test("each puzzle can be answered only once", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  service.submitAnswer(playerId, sessionId, 1, 7);
  assert.throws(() => service.submitAnswer(playerId, sessionId, 1, 7), { status: 409 });
});

test("answers must be for the current puzzle, and the next puzzle waits for an answer", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  assert.throws(() => service.submitAnswer(playerId, sessionId, 2, 7), { status: 409 });
  await assert.rejects(service.nextQuestion(playerId, sessionId), { status: 409 });
});

test("the database refuses a duplicate puzzle number in the same round", async () => {
  const { service, games, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  assert.throws(
    () =>
      games.createAttempt({
        sessionId, questionNumber: 1, source: "banana", imageUrl: null, imageType: "image/png",
        imageData: Buffer.from([0]), correctAnswer: 1, issuedAt: 0, deadlineAt: null,
      }),
    /UNIQUE/
  );
});

test("results are only available after the round has ended", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  assert.throws(() => service.getResults(playerId, sessionId), { status: 409 });
});

test("another player's round is not found", async () => {
  const { service, players, playerId } = setup();
  const other = players.create({ username: "other", displayName: "Other", passwordHash: "x", createdAt: 0 });
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  assert.throws(() => service.getState(other.id, sessionId), { status: 404 });
  assert.throws(() => service.submitAnswer(other.id, sessionId, 1, 7), { status: 404 });
});

test("starting a new round abandons the active one", async () => {
  const { service, playerId } = setup();
  const first = await service.startGame(playerId, "enchanted-forest");
  await service.startGame(playerId, "frozen-peaks");
  assert.equal(service.getResults(playerId, first.sessionId).outcome, "abandoned");
});

// ---------- timers (Frozen Peaks: 45 seconds) ----------

test("timed puzzles have a server deadline of 45 seconds", async () => {
  const { service, clock, playerId } = setup();
  const state = await service.startGame(playerId, "frozen-peaks");
  assert.equal(state.question.deadlineAt, clock.time + 45_000);
});

test("a quick correct answer in Frozen Peaks earns the speed bonus", async () => {
  const { service, clock, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "frozen-peaks");
  clock.time += 5_000;
  const { result, state } = service.submitAnswer(playerId, sessionId, 1, 7);
  assert.equal(result.speedBonus, 50);
  assert.equal(state.score, 150);
});

test("an answer after the deadline counts as a timeout, even if correct", async () => {
  const { service, clock, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "frozen-peaks");
  clock.time += 50_000;
  const { result, state } = service.submitAnswer(playerId, sessionId, 1, 7);
  assert.equal(result.outcome, "timeout");
  assert.equal(state.livesRemaining, 2);
  assert.equal(state.score, 0);
});

test("the browser cannot expire a puzzle before its time is up", async () => {
  const { service, clock, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "frozen-peaks");
  clock.time += 10_000;
  assert.throws(() => service.expireQuestion(playerId, sessionId, 1), { status: 409 });
  clock.time += 35_000;
  const { result } = service.expireQuestion(playerId, sessionId, 1);
  assert.equal(result.outcome, "timeout");
});

test("untimed puzzles cannot be expired", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "enchanted-forest");
  assert.throws(() => service.expireQuestion(playerId, sessionId, 1), { status: 409 });
});

test("an unanswered timed puzzle is resolved as a timeout when the player returns", async () => {
  const { service, clock, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "frozen-peaks");
  clock.time += 10 * 60_000; // player closed the tab and came back 10 minutes later
  const state = service.getState(playerId, sessionId);
  assert.equal(state.livesRemaining, 2);
  assert.equal(state.lastResult.outcome, "timeout");
  assert.equal(state.canContinue, true);
});

test("player stats count finished rounds and distinct restored kingdoms", async () => {
  const { service, playerId } = setup();
  for (let round = 0; round < 2; round++) {
    const { sessionId } = await service.startGame(playerId, "enchanted-forest");
    await answerAll(service, playerId, sessionId, [7, 7, 7, 7, 7]);
  }
  const { stats, recentGames, activeGame } = service.getPlayerGames(playerId);
  assert.deepEqual(stats, { gamesPlayed: 2, kingdomsRestored: 1, bestScore: 500 }, "same kingdom twice counts once");
  assert.equal(recentGames[0].passed, true);
  assert.equal(activeGame, null);
});

function freshPlayer(players, name) {
  return players.create({ username: name, displayName: name, passwordHash: "x", createdAt: 0 }).id;
}

test("a locked kingdom cannot be started (403 with the reason)", async () => {
  const { service, players } = setup();
  const newcomer = freshPlayer(players, "newcomer");
  await assert.rejects(service.startGame(newcomer, "frozen-peaks"), {
    status: 403,
    message: "Restore Enchanted Forest to unlock Frozen Peaks",
  });
  const kingdoms = service.listKingdoms(newcomer);
  assert.equal(kingdoms.find((k) => k.id === "enchanted-forest").unlocked, true);
  assert.equal(kingdoms.find((k) => k.id === "frozen-peaks").unlocked, false);
});

test("restoring the Forest unlocks Frozen Peaks, reported in the answer and in the results", async () => {
  const { service, players } = setup();
  const hero = freshPlayer(players, "hero");
  const { sessionId } = await service.startGame(hero, "enchanted-forest");
  for (let n = 1; n <= 4; n++) {
    if (n > 1) await service.nextQuestion(hero, sessionId);
    assert.deepEqual(service.submitAnswer(hero, sessionId, n, 7).unlockedKingdoms, []);
  }
  await service.nextQuestion(hero, sessionId);
  const last = service.submitAnswer(hero, sessionId, 5, 1); // 4/5 is enough
  assert.deepEqual(last.unlockedKingdoms, [{ id: "frozen-peaks", name: "Frozen Peaks" }]);
  assert.deepEqual(service.getResults(hero, sessionId).unlockedKingdoms, [{ id: "frozen-peaks", name: "Frozen Peaks" }]);
  const frozen = await service.startGame(hero, "frozen-peaks");
  assert.equal(frozen.kingdom.id, "frozen-peaks");
});

test("failed, incomplete and abandoned rounds do not unlock anything", async () => {
  const { service, players } = setup();
  const p = freshPlayer(players, "unlucky");
  const failed = await service.startGame(p, "enchanted-forest");
  await answerAll(service, p, failed.sessionId, [1, 1, 1]);
  const incomplete = await service.startGame(p, "enchanted-forest");
  await answerAll(service, p, incomplete.sessionId, [7, 7, 7, 1, 1]);
  const abandoned = await service.startGame(p, "enchanted-forest");
  await answerAll(service, p, abandoned.sessionId, [7, 7, 7, 7]);
  await service.startGame(p, "enchanted-forest"); // abandons the 4/4 round
  assert.equal(service.listKingdoms(p).find((k) => k.id === "frozen-peaks").unlocked, false);
  const forest = service.getProgress(p).find((k) => k.kingdomId === "enchanted-forest");
  assert.equal(forest.roundsPlayed, 2, "abandoned rounds are not counted");
  assert.equal(forest.bestScore, 300);
});

test("a timed-out last puzzle that ends a winning round still unlocks (lazy resolution)", async () => {
  const { service, players, progress, clock } = setup();
  const p = freshPlayer(players, "sleeper");
  progress.unlock(p, "frozen-peaks", 0);
  const { sessionId } = await service.startGame(p, "frozen-peaks");
  for (let n = 1; n <= 4; n++) {
    if (n > 1) await service.nextQuestion(p, sessionId);
    service.submitAnswer(p, sessionId, n, 7);
  }
  await service.nextQuestion(p, sessionId);
  clock.time += 60_000; // player walks away on puzzle 5
  const results = service.getResults(p, sessionId);
  assert.equal(results.outcome, "restored");
  assert.equal(service.getProgress(p).find((k) => k.kingdomId === "frozen-peaks").restored, true);
});

const attempts = (correct, wrong, seconds) => [
  ...Array.from({ length: correct }, () => ({ outcome: "correct", timeTakenMs: seconds * 1000 })),
  ...Array.from({ length: wrong }, () => ({ outcome: "wrong", timeTakenMs: seconds * 1000 })),
];

test("chooseTier: the specification's example (80% correct, 18 s) is Advanced", () => {
  assert.equal(chooseTier(attempts(8, 2, 18)).tier, "advanced");
});

test("chooseTier: standard, supportive and too-few-puzzles cases", () => {
  assert.equal(chooseTier(attempts(7, 3, 18)).tier, "standard", "70% correct is not advanced");
  assert.equal(chooseTier(attempts(9, 1, 25)).tier, "standard", "accurate but not fast enough");
  assert.equal(chooseTier(attempts(4, 6, 10)).tier, "supportive", "under 50% correct");
  assert.equal(chooseTier(attempts(9, 1, 40)).tier, "supportive", "slower than 35 s on average");
  const few = chooseTier(attempts(4, 0, 5));
  assert.equal(few.tier, "standard");
  assert.match(few.reason, /until you have answered 5 puzzles/);
  assert.match(chooseTier(attempts(8, 2, 18)).reason, /^80% correct, 18\.0 s average over your last 10 puzzles$/);
});

test("a new player gets the standard 45 s; a strong record gives 30 s; a weak record gives 60 s + hints", async () => {
  const { service, players, progress, clock } = setup();
  const strong = freshPlayer(players, "strong");
  const weak = freshPlayer(players, "weak");
  for (const p of [strong, weak]) progress.unlock(p, "frozen-peaks", 0);

  const first = await service.startGame(strong, "frozen-peaks");
  assert.deepEqual([first.tier.id, first.kingdom.timeLimitSeconds, first.tier.hintsAllowed], ["standard", 45, false]);

  const good = await service.startGame(strong, "enchanted-forest");
  await answerAll(service, strong, good.sessionId, [7, 7, 7, 7, 7]); // fast and correct
  const advanced = await service.startGame(strong, "frozen-peaks");
  assert.deepEqual([advanced.tier.id, advanced.kingdom.timeLimitSeconds], ["advanced", 30]);
  assert.equal(advanced.question.deadlineAt - advanced.question.issuedAt, 30_000);

  for (let round = 0; round < 2; round++) {
    const bad = await service.startGame(weak, "enchanted-forest");
    await answerAll(service, weak, bad.sessionId, [1, 1, 1]); // three wrong answers each round
  }
  const supportive = await service.startGame(weak, "frozen-peaks");
  assert.deepEqual([supportive.tier.id, supportive.kingdom.timeLimitSeconds, supportive.tier.hintsAllowed], ["supportive", 60, true]);
  assert.equal(supportive.question.hintAvailable, true);
  assert.equal(supportive.question.hint, null, "no hint text until asked");
  clock.time += 1; // keep the clock moving
});

test("untimed kingdoms are never adapted and never offer hints", async () => {
  const { service, players } = setup();
  const weak = freshPlayer(players, "weak_forest");
  const bad = await service.startGame(weak, "enchanted-forest");
  await answerAll(service, weak, bad.sessionId, [1, 1, 1]);
  const again = await service.startGame(weak, "enchanted-forest");
  assert.deepEqual([again.tier.id, again.kingdom.timeLimitSeconds, again.tier.hintsAllowed], ["standard", null, false]);
});

async function supportiveRound(service, players, progress, name) {
  const weak = freshPlayer(players, name);
  progress.unlock(weak, "frozen-peaks", 0);
  for (let round = 0; round < 2; round++) {
    const bad = await service.startGame(weak, "enchanted-forest");
    await answerAll(service, weak, bad.sessionId, [1, 1, 1]);
  }
  const { sessionId } = await service.startGame(weak, "frozen-peaks");
  return { weak, sessionId };
}

test("a hint tells whether the answer is even or odd, once, and halves the points", async () => {
  const { service, players, progress } = setup();
  const { weak, sessionId } = await supportiveRound(service, players, progress, "hinted");
  const { hint, state } = service.requestHint(weak, sessionId, 1);
  assert.equal(hint, "The missing piece is an odd number."); // the stub answer is 7
  assert.equal(state.question.hint, hint, "the hint stays visible after a reload");
  assert.equal(state.question.hintAvailable, false);
  assert.throws(() => service.requestHint(weak, sessionId, 1), { status: 409 });

  const { result } = service.submitAnswer(weak, sessionId, 1, 7);
  assert.deepEqual([result.outcome, result.pointsAwarded, result.speedBonus, result.hintUsed], ["correct", 50, 0, true]);
});

test("hints are refused outside the supportive tier and for a puzzle that is not current", async () => {
  const { service, playerId } = setup();
  const { sessionId } = await service.startGame(playerId, "frozen-peaks");
  assert.throws(() => service.requestHint(playerId, sessionId, 1), { status: 403 });
  assert.throws(() => service.requestHint(playerId, sessionId, 2), { status: 409 });
});

test("the speed bonus is stored with the attempt", async () => {
  const { service, playerId, games } = setup();
  const { sessionId } = await service.startGame(playerId, "frozen-peaks");
  service.submitAnswer(playerId, sessionId, 1, 7);
  assert.equal(games.findAttempt(sessionId, 1).speedBonus, 50);
});
