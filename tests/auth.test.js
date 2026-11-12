// Tests password security, cookie parsing, login rate limiting, authentication, session management, API protection, and player data isolation.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../server/services/passwordService.js";
import { createLoginLimiter } from "../server/services/loginLimiter.js";
import { parseCookies } from "../server/utils/cookies.js";
import { registeredClient, startTestServer } from "./helpers.js";

const stubBanana = {
  fetchPuzzle: async () => ({ imageUrl: "https://example.test/p.png", solution: 7 }),
  fetchImage: async () => ({ contentType: "image/png", body: Buffer.from([0x89, 0x50]) }),
};

let ctx;
before(async () => (ctx = await startTestServer(stubBanana)));
after(() => ctx.close());

// ---------- unit tests ----------

test("password hashes are salted and verifiable", async () => {
  const a = await hashPassword("secret-password");
  const b = await hashPassword("secret-password");
  assert.match(a, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(a, b, "same password, different salt, different hash");
  assert.equal(await verifyPassword("secret-password", a), true);
  assert.equal(await verifyPassword("wrong-password", a), false);
  assert.equal(await verifyPassword("anything", "not-a-hash"), false);
});

test("cookie header parsing", () => {
  const cookies = parseCookies("a=1; tmp_session=abc%3D; b=2");
  assert.equal(cookies.tmp_session, "abc=");
  assert.equal(cookies.b, "2");
  assert.equal(Object.keys(parseCookies(undefined)).length, 0);
});

test("login limiter blocks after 5 failures and recovers after the window", () => {
  let time = 0;
  const limiter = createLoginLimiter({ now: () => time });
  for (let i = 0; i < 5; i++) limiter.recordFailure("k");
  assert.ok(limiter.retryAfterSeconds("k") > 0);
  time += 15 * 60 * 1000;
  assert.equal(limiter.retryAfterSeconds("k"), 0);
});

// ---------- API tests ----------

test("register creates an account, stores only a hash, and logs in", async () => {
  const client = ctx.newClient();
  const res = await client.post("/api/auth/register", {
    username: "ada",
    displayName: "Explorer Ada",
    password: "analytical-engine",
  });
  assert.equal(res.status, 201);
  const { player } = await res.json();
  assert.equal(player.displayName, "Explorer Ada");
  assert.equal("passwordHash" in player, false, "hash never sent to the browser");

  const row = ctx.db.prepare("SELECT password_hash FROM players WHERE username = 'ada'").get();
  assert.match(row.password_hash, /^scrypt\$/);
  assert.equal(row.password_hash.includes("analytical-engine"), false);

  const me = await client.get("/api/auth/me");
  assert.equal(me.status, 200);
});

test("session cookie is HttpOnly and SameSite=Lax, and the DB stores only its hash", async () => {
  const client = ctx.newClient();
  const res = await client.post("/api/auth/register", { username: "cookie_check", password: "password123" });
  const setCookie = res.headers.getSetCookie()[0];
  assert.match(setCookie, /^tmp_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  const token = client.cookie().split("=")[1];
  const stored = ctx.db.prepare("SELECT token_hash FROM auth_sessions").all().map((r) => r.token_hash);
  assert.equal(stored.includes(token), false, "raw token is not stored");
});

test("duplicate username (any case) is rejected", async () => {
  await registeredClient(ctx, "Duplicate");
  const res = await ctx.newClient().post("/api/auth/register", { username: "dUPLICATE", password: "password123" });
  assert.equal(res.status, 409);
});

test("invalid registration input is rejected", async () => {
  const client = ctx.newClient();
  for (const body of [
    { username: "ab", password: "password123" },
    { username: "has space", password: "password123" },
    { username: "validname", password: "short" },
    { username: 123, password: "password123" },
  ]) {
    const res = await client.post("/api/auth/register", body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test("login with the wrong password is refused with a generic message", async () => {
  await registeredClient(ctx, "grace", "right-password");
  const wrong = await ctx.newClient().post("/api/auth/login", { username: "grace", password: "wrong-password" });
  const unknown = await ctx.newClient().post("/api/auth/login", { username: "nobody_here", password: "whatever1" });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal((await wrong.json()).error, (await unknown.json()).error, "does not reveal which usernames exist");
});

test("login with the right password works (username is case-insensitive)", async () => {
  await registeredClient(ctx, "Linus", "kernel-hacker");
  const client = ctx.newClient();
  const res = await client.post("/api/auth/login", { username: "linus", password: "kernel-hacker" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).player.username, "Linus");
  assert.equal((await client.get("/api/auth/me")).status, 200);
});

test("repeated wrong passwords are rate limited (429)", async () => {
  await registeredClient(ctx, "target", "real-password");
  const attacker = ctx.newClient();
  for (let i = 0; i < 5; i++) {
    await attacker.post("/api/auth/login", { username: "target", password: `guess-${i}` });
  }
  const res = await attacker.post("/api/auth/login", { username: "target", password: "real-password" });
  assert.equal(res.status, 429);
});

test("game endpoints require login (401)", async () => {
  const anonymous = ctx.newClient();
  assert.equal((await anonymous.post("/api/games/start", { kingdomId: "enchanted-forest" })).status, 401);
  assert.equal((await anonymous.get("/api/players/me/games")).status, 401);
  assert.equal((await anonymous.get("/api/kingdoms")).status, 401);
  assert.equal((await anonymous.get("/api/auth/me")).status, 401);
});

test("a forged session cookie is not accepted", async () => {
  const client = ctx.newClient();
  client.setCookie("tmp_session=made-up-token");
  assert.equal((await client.get("/api/auth/me")).status, 401);
});

test("logout ends the session on the server, not just in the browser", async () => {
  const client = await registeredClient(ctx, "leaver");
  const stolenCopy = client.cookie();
  assert.equal((await client.post("/api/auth/logout")).status, 204);
  assert.equal((await client.get("/api/auth/me")).status, 401);

  const replay = ctx.newClient();
  replay.setCookie(stolenCopy);
  assert.equal((await replay.get("/api/auth/me")).status, 401, "old cookie is useless after logout");
});

test("sessions expire after the configured lifetime", async () => {
  let time = 1_000_000;
  const local = await startTestServer({ ...stubBanana, now: () => time });
  try {
    const client = await registeredClient(local, "sleepy");
    assert.equal((await client.get("/api/auth/me")).status, 200);
    time += 8 * 24 * 60 * 60 * 1000; // 8 days later (lifetime is 7)
    assert.equal((await client.get("/api/auth/me")).status, 401);
  } finally {
    local.close();
  }
});

test("POST requests that are not JSON are refused (CSRF protection)", async () => {
  const res = await fetch(`${ctx.base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "username=a&password=b",
  });
  assert.equal(res.status, 415);
});

test("two players keep separate identities and separate scores", async () => {
  const alice = await registeredClient(ctx, "alice");
  const bob = await registeredClient(ctx, "bob");

  const a = await (await alice.post("/api/games/start", { kingdomId: "enchanted-forest" })).json();
  await alice.post(`/api/games/${a.sessionId}/answer`, { questionNumber: 1, answer: 7 });
  const b = await (await bob.post("/api/games/start", { kingdomId: "enchanted-forest" })).json();
  await bob.post(`/api/games/${b.sessionId}/answer`, { questionNumber: 1, answer: 1 });

  const aliceMe = (await (await alice.get("/api/auth/me")).json()).player;
  const bobMe = (await (await bob.get("/api/auth/me")).json()).player;
  assert.equal(aliceMe.username, "alice");
  assert.equal(bobMe.username, "bob");
  assert.equal(aliceMe.totalPoints, 100);
  assert.equal(bobMe.totalPoints, 0);
});

test("a player cannot see or answer another player's game", async () => {
  const owner = await registeredClient(ctx, "owner");
  const intruder = await registeredClient(ctx, "intruder");
  const { sessionId } = await (await owner.post("/api/games/start", { kingdomId: "enchanted-forest" })).json();

  assert.equal((await intruder.get(`/api/games/${sessionId}/current`)).status, 404);
  assert.equal((await intruder.get(`/api/games/${sessionId}/questions/1/image`)).status, 404);
  assert.equal((await intruder.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7 })).status, 404);
  assert.equal((await owner.post(`/api/games/${sessionId}/answer`, { questionNumber: 1, answer: 7 })).status, 200);
});
