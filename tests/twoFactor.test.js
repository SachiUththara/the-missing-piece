// Two factor login, switching it on and off, and the two step login.
import { test } from "node:test";
import assert from "node:assert/strict";
import { base32Decode, base32Encode, codeForStep, otpauthUrl, totpCode, verifyTotp } from "../server/services/totpService.js";
import { registeredClient, startTestServer } from "./helpers.js";

const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890")); 

test("TOTP matches the official RFC 6238 test values", () => {
  for (const [seconds, expected] of [[59, "94287082"], [1111111109, "07081804"], [1234567890, "89005924"], [2000000000, "69279037"]]) {
    assert.equal(codeForStep(RFC_SECRET, Math.floor(seconds / 30), 8), expected, `T = ${seconds}`);
  }
  assert.equal(base32Decode(RFC_SECRET).toString(), "12345678901234567890");
});

test("a code is accepted in its own 30 seconds and the next, not later, and never twice", () => {
  const now = 1_111_111_109_000;
  const code = totpCode(RFC_SECRET, now);
  const step = verifyTotp(RFC_SECRET, code, now);
  assert.notEqual(step, null);
  assert.equal(verifyTotp(RFC_SECRET, code, now + 30_000), step, "allowed: one step of clock difference");
  assert.equal(verifyTotp(RFC_SECRET, code, now + 60_000), null, "too old");
  assert.equal(verifyTotp(RFC_SECRET, code, now, { afterStep: step }), null, "already used");
  assert.equal(verifyTotp(RFC_SECRET, "12345", now), null, "must be 6 digits");
  assert.match(otpauthUrl(RFC_SECRET, "nova"), /^otpauth:\/\/totp\/The%20Missing%20Piece%3Anova\?secret=GEZDGNBV/);
});

async function setup() {
  const clock = { time: 1_700_000_000_000 };
  const ctx = await startTestServer({ now: () => clock.time });
  return { clock, ctx };
}

// Logs in a fresh player and switches two-factor login on; returns the secret.
async function playerWith2fa(ctx, clock, name) {
  const p = await registeredClient(ctx, name);
  const { secret, otpauthUrl: url } = await (await p.post("/api/auth/2fa/setup")).json();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.ok(url.startsWith("otpauth://totp/"));
  const res = await p.post("/api/auth/2fa/enable", { code: totpCode(secret, clock.time) });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).player.twoFactorEnabled, true);
  clock.time += 30_000; // next time step, so the setup code isn't reused
  return { p, secret };
}

test("switching it on needs a correct code from the app", async () => {
  const { ctx } = await setup();
  try {
    assert.equal((await ctx.newClient().post("/api/auth/2fa/setup")).status, 401, "login required");
    const p = await registeredClient(ctx, "careful");
    assert.equal((await p.post("/api/auth/2fa/enable", { code: "123456" })).status, 409, "setup must come first");
    await p.post("/api/auth/2fa/setup");
    assert.equal((await p.post("/api/auth/2fa/enable", { code: "000000" })).status, 400, "wrong code");
    assert.equal((await (await p.get("/api/auth/me")).json()).player.twoFactorEnabled, false);
  } finally {
    ctx.close();
  }
});

test("with two-factor on, the password alone gives no session; the right code does", async () => {
  const { clock, ctx } = await setup();
  try {
    const { secret } = await playerWith2fa(ctx, clock, "guarded");
    const b = ctx.newClient();
    const step1 = await (await b.post("/api/auth/login", { username: "guarded", password: "correct-horse" })).json();
    assert.equal(step1.twoFactorRequired, true);
    assert.equal(typeof step1.challengeToken, "string");
    assert.equal(step1.player, undefined, "no player data yet");
    assert.equal(b.cookie(), "", "no session cookie yet");
    assert.equal((await b.get("/api/auth/me")).status, 401);

    const wrong = await b.post("/api/auth/login/2fa", { challengeToken: step1.challengeToken, code: "000000" });
    assert.equal(wrong.status, 401);

    const ok = await b.post("/api/auth/login/2fa", { challengeToken: step1.challengeToken, code: totpCode(secret, clock.time) });
    assert.equal(ok.status, 200);
    assert.notEqual(b.cookie(), "", "session cookie set after the code");
    assert.equal((await (await b.get("/api/auth/me")).json()).player.username, "guarded");

    const again = await b.post("/api/auth/login/2fa", { challengeToken: step1.challengeToken, code: totpCode(secret, clock.time) });
    assert.equal(again.status, 401, "a challenge works only once");
  } finally {
    ctx.close();
  }
});

test("a used code can't be used for a second login (replay)", async () => {
  const { clock, ctx } = await setup();
  try {
    const { secret } = await playerWith2fa(ctx, clock, "replay");
    const code = totpCode(secret, clock.time);
    const first = ctx.newClient();
    const c1 = (await (await first.post("/api/auth/login", { username: "replay", password: "correct-horse" })).json()).challengeToken;
    assert.equal((await first.post("/api/auth/login/2fa", { challengeToken: c1, code })).status, 200);
    const thief = ctx.newClient();
    const c2 = (await (await thief.post("/api/auth/login", { username: "replay", password: "correct-horse" })).json()).challengeToken;
    assert.equal((await thief.post("/api/auth/login/2fa", { challengeToken: c2, code })).status, 401);
  } finally {
    ctx.close();
  }
});

test("five wrong codes end the login attempt, and a challenge expires after 5 minutes", async () => {
  const { clock, ctx } = await setup();
  try {
    const { secret } = await playerWith2fa(ctx, clock, "guesser");
    const b = ctx.newClient();
    const token = (await (await b.post("/api/auth/login", { username: "guesser", password: "correct-horse" })).json()).challengeToken;
    for (let i = 0; i < 5; i++) assert.equal((await b.post("/api/auth/login/2fa", { challengeToken: token, code: "000000" })).status, 401);
    const blocked = await b.post("/api/auth/login/2fa", { challengeToken: token, code: totpCode(secret, clock.time) });
    assert.equal(blocked.status, 429, "even the right code is refused now");

    const late = (await (await b.post("/api/auth/login", { username: "guesser", password: "correct-horse" })).json()).challengeToken;
    clock.time += 5 * 60 * 1000 + 1;
    const res = await b.post("/api/auth/login/2fa", { challengeToken: late, code: totpCode(secret, clock.time) });
    assert.equal(res.status, 401);
    assert.match((await res.json()).error, /expired/);
  } finally {
    ctx.close();
  }
});

test("switching it off needs the password and a current code", async () => {
  const { clock, ctx } = await setup();
  try {
    const { p, secret } = await playerWith2fa(ctx, clock, "switcher");
    assert.equal((await p.post("/api/auth/2fa/disable", { password: "wrong-password", code: totpCode(secret, clock.time) })).status, 401);
    assert.equal((await p.post("/api/auth/2fa/disable", { password: "correct-horse", code: "000000" })).status, 401);
    const off = await p.post("/api/auth/2fa/disable", { password: "correct-horse", code: totpCode(secret, clock.time) });
    assert.equal((await off.json()).player.twoFactorEnabled, false);
    const b = ctx.newClient();
    const login = await (await b.post("/api/auth/login", { username: "switcher", password: "correct-horse" })).json();
    assert.equal(login.player.username, "switcher", "normal one-step login again");
  } finally {
    ctx.close();
  }
});

test("players without two-factor log in exactly as before, and the secret never leaves the server", async () => {
  const { ctx } = await setup();
  try {
    await registeredClient(ctx, "plain");
    const b = ctx.newClient();
    const body = await (await b.post("/api/auth/login", { username: "plain", password: "correct-horse" })).json();
    assert.equal(body.player.twoFactorEnabled, false);
    assert.equal(JSON.stringify(body).includes("totp"), false);
  } finally {
    ctx.close();
  }
});
