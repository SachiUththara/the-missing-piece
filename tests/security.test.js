// Tests application security, error handling, rate limiting, SQL injection protection, 
// input validation, and automatic cleanup of expired puzzle images.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registeredClient, startTestServer } from "./helpers.js";

const stubBanana = {
  fetchPuzzle: async () => ({ imageUrl: "https://example.test/p.png", solution: 7 }),
  fetchImage: async () => ({ contentType: "image/png", body: Buffer.from([1, 2, 3]) }),
};

async function withServer(options, run) {
  const ctx = await startTestServer({ ...stubBanana, ...options });
  try {
    await run(ctx);
  } finally {
    ctx.close();
  }
}

test("every response carries the security headers (CSP, nosniff, framing, referrer)", () =>
  withServer({}, async (ctx) => {
    for (const path of ["/login.html", "/api/health"]) {
      const res = await fetch(ctx.base + path);
      const csp = res.headers.get("content-security-policy");
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /script-src 'self'/);
      assert.match(csp, /frame-ancestors 'self'/);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
      assert.equal(res.headers.get("referrer-policy"), "no-referrer");
      assert.equal(res.headers.get("x-powered-by"), null, "technology not advertised");
    }
  }));

test("unknown pages get a friendly 404 page; unknown API paths get JSON", () =>
  withServer({}, async (ctx) => {
    const page = await fetch(`${ctx.base}/no-such-page`);
    assert.equal(page.status, 404);
    assert.match(page.headers.get("content-type"), /text\/html/);
    assert.match(await page.text(), /real missing piece/);

    const api = await fetch(`${ctx.base}/api/no-such-endpoint`);
    assert.equal(api.status, 404);
    assert.deepEqual(await api.json(), { error: "Unknown API endpoint" });
  }));

test("an oversized request body is refused with 413, not a server error", () =>
  withServer({}, async (ctx) => {
    const res = await fetch(`${ctx.base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "x", password: "a".repeat(5000) }),
    });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { error: "Request body is too large" });
  }));

test("requesting puzzles too fast is rate limited per player (429 + Retry-After)", () =>
  withServer({ limits: { puzzlesPerWindow: 3, puzzleWindowMs: 60_000, registrationsPerHour: 30, imageRetentionDays: 7 } }, async (ctx) => {
    const greedy = await registeredClient(ctx, "greedy");
    const other = await registeredClient(ctx, "patient");
    const { sessionId } = await (await greedy.post("/api/games/start", { kingdomId: "enchanted-forest" })).json();
    for (let n = 1; n <= 2; n++) {
      await greedy.post(`/api/games/${sessionId}/answer`, { questionNumber: n, answer: 7 });
      assert.equal((await greedy.post(`/api/games/${sessionId}/next`)).status, 201);
    }
    await greedy.post(`/api/games/${sessionId}/answer`, { questionNumber: 3, answer: 7 });
    const limited = await greedy.post(`/api/games/${sessionId}/next`);
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) > 0);
    assert.equal((await other.post("/api/games/start", { kingdomId: "enchanted-forest" })).status, 201, "other players unaffected");
  }));

test("registering many accounts from one address is rate limited", () =>
  withServer({ limits: { puzzlesPerWindow: 60, puzzleWindowMs: 60_000, registrationsPerHour: 2, imageRetentionDays: 7 } }, async (ctx) => {
    const client = ctx.newClient();
    for (const name of ["first_acc", "second_acc"]) {
      assert.equal((await client.post("/api/auth/register", { username: name, password: "password123" })).status, 201);
    }
    assert.equal((await client.post("/api/auth/register", { username: "third_acc", password: "password123" })).status, 429);
  }));

test("SQL injection attempts are treated as plain text", () =>
  withServer({}, async (ctx) => {
    await registeredClient(ctx, "victim", "victim-password");
    const attacker = ctx.newClient();
    const login = await attacker.post("/api/auth/login", { username: "victim' --", password: "x' OR '1'='1" });
    assert.equal(login.status, 401, "no bypass, no server error");
    const register = await attacker.post("/api/auth/register", { username: "x'); DROP TABLE players;--", password: "password123" });
    assert.equal(register.status, 400, "rejected by the username rule");
    const stillThere = await ctx.newClient().post("/api/auth/login", { username: "victim", password: "victim-password" });
    assert.equal(stillThere.status, 200, "players table intact");
  }));

test("display names are stored and returned as plain data; control characters are refused", () =>
  withServer({}, async (ctx) => {
    const client = ctx.newClient();
    const html = '<img src=x onerror="alert(1)">';
    const res = await client.post("/api/auth/register", { username: "html_name", displayName: html, password: "password123" });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).player.displayName, html, "the browser shows it with textContent, never as HTML");

    const bad = await ctx.newClient().post("/api/auth/register", { username: "ctrl_name", displayName: "Nova\u0000\nAdmin", password: "password123" });
    assert.equal(bad.status, 400);
  }));

test("old finished rounds lose their stored images but keep their results; active rounds keep theirs", async () => {
  let time = 1_000_000;
  const now = () => time;
  await withServer({ now }, async (ctx) => {
    const p = await registeredClient(ctx, "archivist");
    const old = await (await p.post("/api/games/start", { kingdomId: "enchanted-forest" })).json();
    for (let n = 1; n <= 3; n++) {
      if (n > 1) await p.post(`/api/games/${old.sessionId}/next`);
      await p.post(`/api/games/${old.sessionId}/answer`, { questionNumber: n, answer: 1 }); // out of lives
    }
    const current = await (await p.post("/api/games/start", { kingdomId: "enchanted-forest" })).json();

    time += 8 * 24 * 60 * 60 * 1000; // 8 days later (retention is 7)
    // The session cookie also expires after 7 days, so log in again.
    await p.post("/api/auth/login", { username: "archivist", password: "correct-horse" });
    const purged = ctx.app.locals.runMaintenance().purgedImages;
    assert.equal(purged, 3);
    assert.equal((await p.get(`/api/games/${old.sessionId}/questions/1/image`)).status, 404);
    assert.equal((await p.get(`/api/games/${old.sessionId}/results`)).status, 200, "results are kept");
    assert.equal((await p.get(`/api/games/${current.sessionId}/questions/1/image`)).status, 200, "active round untouched");
  });
});
