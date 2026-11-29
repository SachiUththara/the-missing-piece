// Tests Desert kingdom gameplay, gambling mechanics, scoring, rewards,
// achievements, progression, time limits, and database migration compatibility.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../server/database/connection.js";
import { livesLost, scoreAnswer } from "../server/services/scoringService.js";
import { getAchievement } from "../server/game/achievements.js";
import { registeredClient, startTestServer } from "./helpers.js";

const stubBanana = {
  fetchPuzzle: async () => ({ imageUrl: "https://example.test/p.png", solution: 7 }),
  fetchImage: async () => ({ contentType: "image/png", body: Buffer.from([1]) }),
  now: () => 5_000_000,
};

let ctx;
before(async () => (ctx = await startTestServer(stubBanana)));
after(() => ctx.close());

// answers: numbers, or { answer, gamble } objects.
async function playRound(client, kingdomId, answers) {
  const start = await client.post("/api/games/start", { kingdomId });
  const first = await start.json();
  const sessionId = first.sessionId;
  let body;
  for (let n = 1; n <= answers.length; n++) {
    if (n > 1) await client.post(`/api/games/${sessionId}/next`);
    const step = typeof answers[n - 1] === "number" ? { answer: answers[n - 1] } : answers[n - 1];
    body = await (await client.post(`/api/games/${sessionId}/answer`, { questionNumber: n, ...step })).json();
    if (body.state.status !== "active") break;
  }
  return { sessionId, first, last: body };
}

// A player who has restored the Forest and Frozen Peaks.
async function desertPlayer(name) {
  const p = await registeredClient(ctx, name);
  await playRound(p, "enchanted-forest", [7, 7, 7, 7, 7]);
  await playRound(p, "frozen-peaks", [7, 7, 7, 7, 7]);
  return p;
}

const ids = (list) => list.map((a) => a.id).sort();

test("scoring: a won gamble scores the kingdom's gamble points; a lost gamble costs its lives", () => {
  const gamble = { points: 200, livesLost: 2 };
  assert.deepEqual(scoreAnswer({ outcome: "correct", gamble }), { points: 200, xp: 10, speedBonus: 0 });
  assert.deepEqual(scoreAnswer({ outcome: "wrong", gamble }), { points: 0, xp: 0, speedBonus: 0 });
  assert.equal(livesLost({ outcome: "wrong", gamble }), 2);
  assert.equal(livesLost({ outcome: "wrong" }), 1);
  assert.equal(livesLost({ outcome: "correct", gamble }), 0);
});

test("the Desert is locked until Frozen Peaks is restored", async () => {
  const p = await registeredClient(ctx, "sandless");
  await playRound(p, "enchanted-forest", [7, 7, 7, 7, 7]);
  const res = await p.post("/api/games/start", { kingdomId: "desert-of-secrets" });
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /Restore Frozen Peaks/);
});

test("restoring Frozen Peaks unlocks the Desert of Secrets", async () => {
  const p = await registeredClient(ctx, "climber");
  await playRound(p, "enchanted-forest", [7, 7, 7, 7, 7]);
  const { last } = await playRound(p, "frozen-peaks", [7, 7, 7, 7, 1]);
  assert.deepEqual(last.unlockedKingdoms, [{ id: "desert-of-secrets", name: "Desert of Secrets" }]);
});

test("a Desert round has 2 puzzles, 2 lives, a 20 s timer and gambling", async () => {
  const p = await desertPlayer("nomad");
  const state = await (await p.post("/api/games/start", { kingdomId: "desert-of-secrets" })).json();
  assert.equal(state.totalQuestions, 2);
  assert.equal(state.passMark, 2);
  assert.equal(state.livesRemaining, 2);
  assert.equal(state.maxLives, 2);
  assert.equal(state.question.deadlineAt - state.question.issuedAt, 20_000);
  assert.equal(state.kingdom.timeLimitSeconds, 20);
  assert.equal(state.kingdom.adaptive, false);
  assert.equal(state.kingdom.speedBonus, false);
  assert.equal(state.question.hintAvailable, false);
  assert.equal(state.question.gambleAvailable, true);
  assert.deepEqual(state.kingdom.gamble, { points: 200, livesLost: 2 });
  assert.equal(state.kingdom.imageUrl, "/assets/kingdoms/desert-of-secrets.jpg");
});

test("a won gamble scores 200 and is recorded on the puzzle", async () => {
  const p = await desertPlayer("bold");
  const { sessionId } = await (await p.post("/api/games/start", { kingdomId: "desert-of-secrets" })).json();
  const body = await (await p.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7, gamble: true })).json();
  assert.equal(body.result.outcome, "correct");
  assert.equal(body.result.pointsAwarded, 200);
  assert.equal(body.result.gambled, true);
  assert.equal(body.state.score, 200);
  assert.equal(body.state.livesRemaining, 2);
});

test("a lost gamble costs both lives and ends the round at once", async () => {
  const p = await desertPlayer("reckless");
  const { last, sessionId } = await playRound(p, "desert-of-secrets", [{ answer: 1, gamble: true }]);
  assert.equal(last.state.status, "failed");
  assert.equal(last.state.livesRemaining, 0);
  assert.equal(last.restoredKingdom, null);
  const results = await (await p.get(`/api/games/${sessionId}/results`)).json();
  assert.equal(results.outcome, "out-of-lives");
  assert.equal(results.questions[0].gambled, true);
});

test("the Desert keeps 20 s even when the adaptive tier would shorten other timers", async () => {
  const p = await desertPlayer("swift"); // 10 quick correct answers: Advanced tier
  const frozen = await (await p.post("/api/games/start", { kingdomId: "frozen-peaks" })).json();
  assert.equal(frozen.tier.id, "advanced");
  assert.equal(frozen.kingdom.timeLimitSeconds, 30, "Frozen Peaks adapts: 45 s -> 30 s");
  const desert = await (await p.post("/api/games/start", { kingdomId: "desert-of-secrets" })).json();
  assert.equal(desert.kingdom.timeLimitSeconds, 20);
  assert.equal(desert.tier.reason, "Fixed time limit in this kingdom");
});

test("a quick correct answer in the Desert scores 100 - no speed bonus", async () => {
  const p = await desertPlayer("quick");
  const { last } = await playRound(p, "desert-of-secrets", [7]);
  assert.equal(last.result.pointsAwarded, 100);
  assert.equal(last.result.speedBonus, 0);
});

test("1 of 2 correct completes the round but does not restore the Desert", async () => {
  const p = await desertPlayer("halfway");
  const { last, sessionId } = await playRound(p, "desert-of-secrets", [7, 1]);
  assert.equal(last.state.status, "completed");
  assert.equal(last.restoredKingdom, null);
  const results = await (await p.get(`/api/games/${sessionId}/results`)).json();
  assert.equal(results.outcome, "incomplete");
  assert.equal(results.passMark, 2);
  assert.equal(results.crystalBonus, 0);
});

test("Perfect Round needs a full 5-puzzle round, not a 2-puzzle Desert round", () => {
  const perfect = getAchievement("perfect-round");
  assert.equal(perfect.earned({ session: { status: "completed", totalQuestions: 2, correctCount: 2 } }), false);
  assert.equal(perfect.earned({ session: { status: "completed", totalQuestions: 5, correctCount: 5 } }), true);
});

test("a normal wrong answer in the Desert costs one life", async () => {
  const p = await desertPlayer("careful");
  const { last } = await playRound(p, "desert-of-secrets", [1]);
  assert.equal(last.state.livesRemaining, 1);
  assert.equal(last.state.status, "active");
});

test("gambling is refused outside the Desert, and must be true or false", async () => {
  const p = await registeredClient(ctx, "forester");
  const { sessionId } = await (await p.post("/api/games/start", { kingdomId: "enchanted-forest" })).json();
  const forest = await p.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7, gamble: true });
  assert.equal(forest.status, 400);
  const bad = await p.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7, gamble: "yes" });
  assert.equal(bad.status, 400);
  const state = await (await p.get(`/api/games/${sessionId}/current`)).json();
  assert.equal(state.question.gambleAvailable, false, "the Forest offers no gamble");
  assert.equal(state.livesRemaining, 3, "a refused request changes nothing");
});

test("restoring the Desert adds the Sun Crystal bonus and reports the restored kingdom", async () => {
  const p = await desertPlayer("sunseeker");
  const before = await (await p.get("/api/auth/me")).json();
  const { last, sessionId } = await playRound(p, "desert-of-secrets", [7, 7]);
  assert.equal(last.state.status, "completed");
  assert.equal(last.state.score, 350, "2 x 100 + 150 crystal bonus");
  assert.deepEqual(last.restoredKingdom, {
    id: "desert-of-secrets",
    name: "Desert of Secrets",
    imageUrl: "/assets/kingdoms/desert-of-secrets.jpg",
    crystal: "Sun Crystal",
    crystalBonus: 150,
    correctCount: 2,
    totalQuestions: 2,
    score: 350,
  });
  const results = await (await p.get(`/api/games/${sessionId}/results`)).json();
  assert.equal(results.outcome, "restored");
  assert.equal(results.crystalBonus, 150);
  assert.equal(results.kingdom.crystal, "Sun Crystal");
  const afterMe = await (await p.get("/api/auth/me")).json();
  assert.equal(afterMe.player.totalPoints - before.player.totalPoints, 350, "the bonus is added to the leaderboard total");
  const games = await (await p.get("/api/players/me/games")).json();
  assert.equal(games.stats.kingdomsRestored, 3, "a 2 of 2 Desert counts as restored on the dashboard");
});

test("restoring the Forest reports its image and crystal without a bonus", async () => {
  const p = await registeredClient(ctx, "sprout");
  const { last } = await playRound(p, "enchanted-forest", [7, 7, 7, 7, 7]);
  assert.equal(last.restoredKingdom.imageUrl, "/assets/kingdoms/enchanted-forest.jpg");
  assert.equal(last.restoredKingdom.crystal, "Emerald Crystal");
  assert.equal(last.restoredKingdom.crystalBonus, 0);
  const lost = await playRound(p, "enchanted-forest", [7, 7, 1, 1, 7]);
  assert.equal(lost.last.restoredKingdom, null, "3 of 5 does not restore the kingdom");
});

test("two won gambles earn Desert Daredevil; restoring all three kingdoms earns Keeper of the Crystals", async () => {
  const p = await desertPlayer("legend");
  const { last } = await playRound(p, "desert-of-secrets", [{ answer: 7, gamble: true }, { answer: 7, gamble: true }]);
  assert.equal(last.state.score, 550, "2 x 200 + 150");
  assert.deepEqual(ids(last.achievements), ["crystal-keeper", "desert-daredevil"]);
  const { achievements } = await (await p.get("/api/players/me/achievements")).json();
  assert.deepEqual(achievements.map((a) => a.id), [
    "first-victory", "perfect-round", "speed-solver", "desert-daredevil", "crystal-keeper",
  ]);
});

test("the server enforces the 20 s limit: a timeout costs one life", async () => {
  const clock = { time: 1_000_000 };
  const own = await startTestServer({ ...stubBanana, now: () => clock.time });
  try {
    const p = await registeredClient(own, "sandglass");
    for (const kingdomId of ["enchanted-forest", "frozen-peaks"]) {
      const { sessionId } = await (await p.post("/api/games/start", { kingdomId })).json();
      for (let n = 1; n <= 5; n++) {
        if (n > 1) await p.post(`/api/games/${sessionId}/next`);
        await p.post(`/api/games/${sessionId}/answer`, { questionNumber: n, answer: 7 });
      }
    }
    const { sessionId } = await (await p.post("/api/games/start", { kingdomId: "desert-of-secrets" })).json();
    clock.time += 18_000; // the server allows 1 s early for clock differences
    assert.equal((await p.post(`/api/games/${sessionId}/timeout`, { questionNumber: 1 })).status, 409, "not yet");
    clock.time += 2_000;
    const body = await (await p.post(`/api/games/${sessionId}/timeout`, { questionNumber: 1 })).json();
    assert.equal(body.result.outcome, "timeout");
    assert.equal(body.state.livesRemaining, 1);
    await p.post(`/api/games/${sessionId}/next`);
    clock.time += 25_000; // answered too late
    const late = await (await p.post(`/api/games/${sessionId}/answer`, { questionNumber: 2, answer: 7, gamble: true })).json();
    assert.equal(late.result.outcome, "timeout");
    assert.equal(late.state.livesRemaining, 0, "a late gamble still costs both lives");
  } finally {
    own.close();
  }
});

test("upgrading a v1.0.0 database (migration 005) keeps rounds and defaults the new columns", () => {
  const db = new DatabaseSync(":memory:");
  const sql = (name) => fs.readFileSync(new URL(`../server/database/migrations/${name}`, import.meta.url), "utf8");
  for (const name of ["001_players_and_sessions.sql", "002_game_sessions.sql", "003_player_progress.sql", "004_adaptive_and_achievements.sql"]) {
    db.exec(sql(name));
  }
  db.exec("PRAGMA user_version = 4");
  const playerId = db.prepare("INSERT INTO players (username, display_name, password_hash, created_at) VALUES ('old', 'Old', 'x', 0)").run().lastInsertRowid;
  const sessionId = db.prepare(
    `INSERT INTO game_sessions (player_id, kingdom_id, status, total_questions, lives_remaining, correct_count, score, started_at, completed_at)
     VALUES (?, 'enchanted-forest', 'completed', 5, 3, 5, 500, 0, 10)`
  ).run(playerId).lastInsertRowid;
  db.prepare(
    `INSERT INTO puzzle_attempts (session_id, question_number, source, image_type, image_data, correct_answer, issued_at, outcome, points_awarded)
     VALUES (?, 1, 'fallback', 'image/svg+xml', x'00', 7, 0, 'correct', 100)`
  ).run(sessionId);

  migrate(db);
  assert.ok(db.prepare("PRAGMA user_version").get().user_version >= 5, "upgraded to at least version 5");
  assert.deepEqual({ ...db.prepare("SELECT score, crystal_bonus FROM game_sessions").get() }, { score: 500, crystal_bonus: 0 });
  assert.equal(db.prepare("SELECT gambled FROM puzzle_attempts").get().gambled, 0);
});
