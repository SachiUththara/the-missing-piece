// Tests achievement awarding, leaderboard functionality, API security, and database migration backfilling for existing game sessions.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../server/database/connection.js";
import { registeredClient, startTestServer } from "./helpers.js";

const stubBanana = {
  fetchPuzzle: async () => ({ imageUrl: "https://example.test/p.png", solution: 7 }),
  fetchImage: async () => ({ contentType: "image/png", body: Buffer.from([1]) }),
  now: () => 9_000_000,
};

let ctx;
before(async () => (ctx = await startTestServer(stubBanana)));
after(() => ctx.close());

async function playRound(client, kingdomId, answers) {
  const { sessionId } = await (await client.post("/api/games/start", { kingdomId })).json();
  let body;
  for (let n = 1; n <= answers.length; n++) {
    if (n > 1) await client.post(`/api/games/${sessionId}/next`);
    body = await (await client.post(`/api/games/${sessionId}/answer`, { questionNumber: n, answer: answers[n - 1] })).json();
    if (body.state.status !== "active") break;
  }
  return { sessionId, last: body };
}

const ids = (list) => list.map((a) => a.id).sort();

test("a perfect first win earns First Victory and Perfect Round, reported in the answer and results", async () => {
  const p = await registeredClient(ctx, "achiever");
  const { sessionId, last } = await playRound(p, "enchanted-forest", [7, 7, 7, 7, 7]);
  assert.deepEqual(ids(last.achievements), ["first-victory", "perfect-round"]);
  assert.equal(last.achievements[0].name !== undefined, true);

  const results = await (await p.get(`/api/games/${sessionId}/results`)).json();
  assert.deepEqual(ids(results.achievements), ["first-victory", "perfect-round"]);

  const { achievements } = await (await p.get("/api/players/me/achievements")).json();
  assert.equal(achievements.length, 5);
  assert.deepEqual(achievements.filter((a) => a.unlocked).map((a) => a.id).sort(), ["first-victory", "perfect-round"]);

  const again = await playRound(p, "enchanted-forest", [7, 7, 7, 7, 7]);
  assert.deepEqual(again.last.achievements, [], "an achievement is only awarded once");
});

test("4/5 earns First Victory but not Perfect Round; a lost round earns nothing", async () => {
  const p = await registeredClient(ctx, "nearly");
  const lost = await playRound(p, "enchanted-forest", [1, 1, 1]);
  assert.deepEqual(lost.last.achievements, []);
  const won = await playRound(p, "enchanted-forest", [7, 7, 1, 7, 7]);
  assert.deepEqual(ids(won.last.achievements), ["first-victory"]);
});

test("three speed bonuses in one Frozen Peaks round earn Speed Solver", async () => {
  const p = await registeredClient(ctx, "speedy");
  await playRound(p, "enchanted-forest", [7, 7, 7, 7, 7]); // unlock Frozen Peaks
  const frozen = await playRound(p, "frozen-peaks", [7, 7, 7, 1, 1]);
  assert.deepEqual(ids(frozen.last.achievements), ["speed-solver"]);
  const results = await (await p.get(`/api/games/${frozen.sessionId}/results`)).json();
  assert.deepEqual(results.questions.map((q) => q.speedBonus), [50, 50, 50, 0, 0]);
});

test("leaderboard: ordered by points, shows only display names, marks you, and gives your rank", async () => {
  const local = await startTestServer(stubBanana);
  try {
    const top = await registeredClient(local, "top_player");
    const mid = await registeredClient(local, "mid_player");
    const zero = await registeredClient(local, "zero_player");
    await playRound(top, "enchanted-forest", [7, 7, 7, 7, 7]); // 500
    await playRound(mid, "enchanted-forest", [7, 7, 1, 1, 1]); // 200, out of lives

    const board = await (await mid.get("/api/leaderboard")).json();
    assert.deepEqual(board.entries.map((e) => [e.rank, e.displayName, e.totalPoints]), [
      [1, "Explorer top_player", 500],
      [2, "Explorer mid_player", 200],
    ]);
    assert.deepEqual(board.entries.map((e) => e.isYou), [false, true]);
    assert.equal(board.you.rank, 2);
    assert.equal(board.entries[0].kingdomsRestored, 1);
    assert.equal(board.entries[0].achievements, 2);

    const text = JSON.stringify(board);
    for (const secret of ['"top_player"', '"username"', "passwordHash", "playerId"]) {
      assert.equal(text.includes(secret), false, `leaderboard must not expose ${secret}`);
    }

    const zeroBoard = await (await zero.get("/api/leaderboard")).json();
    assert.equal(zeroBoard.you.rank, null, "no points yet: not ranked");
    assert.equal(zeroBoard.rankedPlayers, 2);
    assert.equal((await local.newClient().get("/api/leaderboard")).status, 401);
  } finally {
    local.close();
  }
});

test("upgrading a Milestone 4 database back-fills speed bonuses and achievements", () => {
  const db = new DatabaseSync(":memory:");
  const sql = (name) => fs.readFileSync(new URL(`../server/database/migrations/${name}`, import.meta.url), "utf8");
  for (const name of ["001_players_and_sessions.sql", "002_game_sessions.sql", "003_player_progress.sql"]) db.exec(sql(name));
  db.exec("PRAGMA user_version = 3");
  const player = db.prepare("INSERT INTO players (username, display_name, password_hash, created_at) VALUES ('old', 'Old', 'x', 0)").run().lastInsertRowid;
  const round = db
    .prepare(
      `INSERT INTO game_sessions (player_id, kingdom_id, status, total_questions, lives_remaining, correct_count, score, started_at, completed_at)
       VALUES (?, 'frozen-peaks', 'completed', 5, 3, 5, 750, 0, 100)`
    )
    .run(player).lastInsertRowid;
  const attempt = db.prepare(
    `INSERT INTO puzzle_attempts (session_id, question_number, source, image_type, image_data, correct_answer, issued_at, outcome, points_awarded)
     VALUES (?, ?, 'banana', 'image/png', x'00', 7, 0, 'correct', 150)`
  );
  for (let n = 1; n <= 5; n++) attempt.run(round, n);

  migrate(db);
  assert.ok(db.prepare("PRAGMA user_version").get().user_version >= 4);
  assert.equal(db.prepare("SELECT SUM(speed_bonus) AS s FROM puzzle_attempts").get().s, 250);
  const earned = db.prepare("SELECT achievement_id FROM player_achievements ORDER BY achievement_id").all().map((r) => r.achievement_id);
  assert.deepEqual(earned, ["first-victory", "perfect-round", "speed-solver"]);
  assert.equal(db.prepare("SELECT tier FROM game_sessions").get().tier, "standard", "old rounds get the default tier");
});
