// Tests the main game features, including puzzle gameplay, scoring, time limits, 
// kingdom unlocking, player progress, offline fallback, and data persistence.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { BananaApiError } from "../server/services/bananaService.js";
import { registeredClient, startTestServer } from "./helpers.js";

const clock = { time: 5_000_000 };
const stubBanana = {
  fetchPuzzle: async () => ({ imageUrl: "https://example.test/p.png", solution: 7 }),
  fetchImage: async () => ({ contentType: "image/png", body: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }),
  now: () => clock.time,
};

let ctx;
let player;
before(async () => {
  ctx = await startTestServer(stubBanana);
  player = await registeredClient(ctx, "gamer");
});
after(() => ctx.close());

const start = (client, kingdomId = "enchanted-forest") =>
  client.post("/api/games/start", { kingdomId }).then((res) => res.json());

// Plays a winning Enchanted Forest round (5/5), which unlocks Frozen Peaks.
async function restoreForest(client) {
  const { sessionId } = await start(client);
  let body;
  for (let n = 1; n <= 5; n++) {
    if (n > 1) await client.post(`/api/games/${sessionId}/next`);
    body = await (await client.post(`/api/games/${sessionId}/answer`, { questionNumber: n, answer: 7 })).json();
  }
  return { sessionId, body };
}

test("health endpoint reports the game name", async () => {
  const res = await fetch(`${ctx.base}/api/health`);
  assert.deepEqual(await res.json(), { status: "ok", game: "The Missing Piece" });
});

test("kingdom list shows exactly three playable kingdoms with their images and rules", async () => {
  const { kingdoms } = await (await player.get("/api/kingdoms")).json();
  assert.deepEqual(kingdoms.map((k) => k.id), ["enchanted-forest", "frozen-peaks", "desert-of-secrets"]);
  assert.equal(kingdoms.every((k) => k.playable), true);
  assert.equal(kingdoms.find((k) => k.id === "frozen-peaks").timeLimitSeconds, 45);
  const desert = kingdoms.find((k) => k.id === "desert-of-secrets");
  assert.equal(desert.startingLives, 2);
  assert.deepEqual(desert.gamble, { points: 200, livesLost: 2 });
  assert.deepEqual(desert.crystal, { name: "Sun Crystal", bonusPoints: 150 });
  for (const k of kingdoms) assert.match(k.imageUrl, /^\/assets\/kingdoms\/[a-z-]+\.jpg$/);
});

test("every kingdom image (from the specification PDF) is served by the server as JPEG", async () => {
  const { kingdoms } = await (await player.get("/api/kingdoms")).json();
  for (const k of kingdoms) {
    const res = await fetch(ctx.base + k.imageUrl);
    assert.equal(res.status, 200, k.imageUrl);
    assert.match(res.headers.get("content-type"), /image\/jpeg/);
  }
});

test("starting a game returns puzzle 1 without its answer", async () => {
  const res = await player.post("/api/games/start", { kingdomId: "enchanted-forest" });
  assert.equal(res.status, 201);
  const state = await res.json();
  assert.equal(state.questionNumber, 1);
  assert.equal(state.livesRemaining, 3);
  assert.match(state.question.imageUrl, /^\/api\/games\/\d+\/questions\/1\/image$/);
  assert.equal(JSON.stringify(state).includes("correctAnswer"), false);
  assert.equal(JSON.stringify(state).includes("example.test"), false, "original image URL not revealed");
});

test("the puzzle image is served from our server", async () => {
  const state = await start(player);
  const res = await player.get(state.question.imageUrl);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
});

test("a full round: answer, next, answer ... then results", async () => {
  const { sessionId } = await start(player);
  const answers = [7, 7, 7, 2, 7];
  let state;
  for (let n = 1; n <= 5; n++) {
    if (n > 1) {
      const next = await player.post(`/api/games/${sessionId}/next`);
      assert.equal(next.status, 201);
    }
    const res = await player.post(`/api/games/${sessionId}/answer`, { questionNumber: n, answer: answers[n - 1] });
    ({ state } = await res.json());
  }
  assert.equal(state.status, "completed");
  assert.equal(state.canContinue, false);

  const results = await (await player.get(`/api/games/${sessionId}/results`)).json();
  assert.equal(results.outcome, "restored");
  assert.equal(results.correctCount, 4);
  assert.equal(results.score, 400);
  assert.deepEqual(results.questions.map((q) => q.outcome), ["correct", "correct", "correct", "wrong", "correct"]);
});

test("a modified browser cannot award itself points or lives", async () => {
  const { sessionId } = await start(player);
  const res = await player.post(`/api/games/${sessionId}/answer`, {
    questionNumber: 1,
    answer: 3,
    score: 99999,
    livesRemaining: 99,
    correct: true,
  });
  const { result, state } = await res.json();
  assert.equal(result.outcome, "wrong");
  assert.equal(state.score, 0);
  assert.equal(state.livesRemaining, 2);
});

test("answering twice, answering the wrong puzzle, and skipping ahead are refused", async () => {
  const { sessionId } = await start(player);
  assert.equal((await player.post(`/api/games/${sessionId}/next`)).status, 409, "must answer first");
  assert.equal((await player.post(`/api/games/${sessionId}/answer`, { questionNumber: 2, answer: 7 })).status, 409);
  assert.equal((await player.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7 })).status, 200);
  assert.equal((await player.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7 })).status, 409);
});

test("invalid input is rejected with 400", async () => {
  const { sessionId } = await start(player);
  assert.equal((await player.post("/api/games/start", {})).status, 400);
  assert.equal((await player.post("/api/games/start", { kingdomId: "lost-castle" })).status, 400);
  for (const body of [{ questionNumber: 1, answer: "7" }, { questionNumber: 1, answer: -1 }, { questionNumber: "x", answer: 1 }]) {
    assert.equal((await player.post(`/api/games/${sessionId}/answer`, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await player.get("/api/games/abc/current")).status, 404);
});

test("results are refused while the round is still being played", async () => {
  const { sessionId } = await start(player);
  assert.equal((await player.get(`/api/games/${sessionId}/results`)).status, 409);
});

test("Frozen Peaks: the server enforces the round's time limit", async () => {
  const timed = await registeredClient(ctx, "timed_player");
  await restoreForest(timed); 
  const state = await start(timed, "frozen-peaks");
  assert.equal(state.tier.id, "advanced");
  assert.equal(state.kingdom.timeLimitSeconds, 30);
  assert.equal(state.question.deadlineAt - state.question.issuedAt, 30_000);
  assert.equal(typeof state.serverNow, "number");

  const early = await timed.post(`/api/games/${state.sessionId}/timeout`, { questionNumber: 1 });
  assert.equal(early.status, 409, "cannot time out early");

  clock.time += 30_000;
  const { result, state: after } = await (
    await timed.post(`/api/games/${state.sessionId}/timeout`, { questionNumber: 1 })
  ).json();
  assert.equal(result.outcome, "timeout");
  assert.equal(after.livesRemaining, 2);
});

test("player games summary shows the active round and finished rounds", async () => {
  const fresh = await registeredClient(ctx, "summary_player");
  const { sessionId } = await start(fresh);
  let summary = await (await fresh.get("/api/players/me/games")).json();
  assert.equal(summary.activeGame.sessionId, sessionId);
  assert.equal(summary.stats.gamesPlayed, 0);

  for (let n = 1; n <= 3; n++) {
    if (n > 1) await fresh.post(`/api/games/${sessionId}/next`);
    await fresh.post(`/api/games/${sessionId}/answer`, { questionNumber: n, answer: 0 });
  }
  summary = await (await fresh.get("/api/players/me/games")).json();
  assert.equal(summary.activeGame, null);
  assert.equal(summary.stats.gamesPlayed, 1);
  assert.equal(summary.recentGames[0].status, "failed");
});

test("falls back to an offline puzzle when the Banana API is down", async () => {
  const down = await startTestServer({
    fetchPuzzle: async () => {
      throw new BananaApiError("down");
    },
    allowFallback: true,
  });
  try {
    const client = await registeredClient(down);
    const state = await start(client);
    assert.equal(state.question.source, "fallback");
    const image = await client.get(state.question.imageUrl);
    assert.match(image.headers.get("content-type"), /^image\/svg\+xml/);
  } finally {
    down.close();
  }
});

test("returns 502 when the Banana API is down and fallback is disabled", async () => {
  const down = await startTestServer({
    fetchPuzzle: async () => {
      throw new BananaApiError("down");
    },
    allowFallback: false,
  });
  try {
    const client = await registeredClient(down);
    const res = await client.post("/api/games/start", { kingdomId: "enchanted-forest" });
    assert.equal(res.status, 502);
  } finally {
    down.close();
  }
});

test("game data survives a server restart (stored in SQLite)", async () => {
  const first = await startTestServer(stubBanana);
  const client = await registeredClient(first, "persistent");
  const { sessionId } = await start(client);
  await client.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7 });
  first.close();

  const second = await startTestServer({ ...stubBanana, db: first.db }); // same database, new server
  try {
    const again = second.newClient();
    again.setCookie(client.cookie());
    const state = await (await again.get(`/api/games/${sessionId}/current`)).json();
    assert.equal(state.score, 100);
    assert.equal((await again.get(`/api/games/${sessionId}/questions/1/image`)).status, 200);
  } finally {
    second.close();
  }
});

test("a new player sees Frozen Peaks locked and cannot start it (403)", async () => {
  const newcomer = await registeredClient(ctx, "newcomer");
  const { kingdoms } = await (await newcomer.get("/api/kingdoms")).json();
  const frozen = kingdoms.find((k) => k.id === "frozen-peaks");
  assert.equal(frozen.unlocked, false);
  assert.equal(frozen.lockedReason, "Restore Enchanted Forest to unlock Frozen Peaks");
  const res = await newcomer.post("/api/games/start", { kingdomId: "frozen-peaks" });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "Restore Enchanted Forest to unlock Frozen Peaks");
});

test("restoring the Forest unlocks Frozen Peaks for that player only", async () => {
  const winner = await registeredClient(ctx, "winner");
  const other = await registeredClient(ctx, "other_player");
  const { sessionId, body } = await restoreForest(winner);
  assert.deepEqual(body.unlockedKingdoms, [{ id: "frozen-peaks", name: "Frozen Peaks" }]);

  const results = await (await winner.get(`/api/games/${sessionId}/results`)).json();
  assert.deepEqual(results.unlockedKingdoms, [{ id: "frozen-peaks", name: "Frozen Peaks" }]);
  assert.equal((await winner.post("/api/games/start", { kingdomId: "frozen-peaks" })).status, 201);
  assert.equal((await other.post("/api/games/start", { kingdomId: "frozen-peaks" })).status, 403, "progress is per player");
});

test("progress endpoint reports unlocks, best scores and rounds per kingdom", async () => {
  const p = await registeredClient(ctx, "progress_player");
  await restoreForest(p);
  const { kingdoms } = await (await p.get("/api/players/me/progress")).json();
  const forest = kingdoms.find((k) => k.kingdomId === "enchanted-forest");
  const frozen = kingdoms.find((k) => k.kingdomId === "frozen-peaks");
  assert.deepEqual(
    { restored: forest.restored, bestScore: forest.bestScore, roundsPlayed: forest.roundsPlayed },
    { restored: true, bestScore: 500, roundsPlayed: 1 }
  );
  assert.equal(frozen.unlocked, true);
  assert.equal(frozen.restored, false);
});

test("the logged-in player includes a level based on XP", async () => {
  const p = await registeredClient(ctx, "levelled");
  assert.equal((await (await p.get("/api/auth/me")).json()).player.level, 1);
  await restoreForest(p); // 5 correct = 50 XP
  await restoreForest(p); // 100 XP
  assert.equal((await (await p.get("/api/auth/me")).json()).player.level, 2);
});
