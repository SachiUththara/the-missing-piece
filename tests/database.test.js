// Tests the player and session repositories to make sure database operations work correctly,
// including creating players, finding records, updating scores, managing sessions, and removing expired sessions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../server/database/connection.js";
import { createPlayerRepository } from "../server/repositories/playerRepository.js";
import { createSessionRepository } from "../server/repositories/sessionRepository.js";

function setup() {
  const db = openDatabase(":memory:");
  return { db, players: createPlayerRepository(db), sessions: createSessionRepository(db) };
}

const nova = { username: "Nova", displayName: "Explorer Nova", passwordHash: "scrypt$x", createdAt: 1 };

test("migrations run and record the schema version", () => {
  const { db } = setup();
  const { user_version } = db.prepare("PRAGMA user_version").get();
  assert.ok(user_version >= 1);
});

test("creates and finds a player", () => {
  const { players } = setup();
  const created = players.create(nova);
  assert.equal(created.username, "Nova");
  assert.equal(created.totalPoints, 0);
  assert.equal(players.findById(created.id).displayName, "Explorer Nova");
});

test("usernames are unique, ignoring upper/lower case", () => {
  const { players } = setup();
  players.create(nova);
  assert.equal(players.findByUsername("nOvA").username, "Nova");
  assert.throws(() => players.create({ ...nova, username: "NOVA" }), /UNIQUE/);
});

test("addScore adds to the running totals", () => {
  const { players } = setup();
  const { id } = players.create(nova);
  players.addScore(id, 100, 10);
  const updated = players.addScore(id, 100, 10);
  assert.equal(updated.totalPoints, 200);
  assert.equal(updated.totalXp, 20);
});

test("sessions are stored by token hash and can be deleted", () => {
  const { players, sessions } = setup();
  const { id } = players.create(nova);
  sessions.create({ tokenHash: "abc", playerId: id, createdAt: 1, expiresAt: 100 });
  assert.equal(sessions.findByTokenHash("abc").playerId, id);
  sessions.deleteByTokenHash("abc");
  assert.equal(sessions.findByTokenHash("abc"), null);
});

test("expired sessions can be cleaned up", () => {
  const { players, sessions } = setup();
  const { id } = players.create(nova);
  sessions.create({ tokenHash: "old", playerId: id, createdAt: 1, expiresAt: 50 });
  sessions.create({ tokenHash: "new", playerId: id, createdAt: 1, expiresAt: 500 });
  assert.equal(sessions.deleteExpired(100), 1);
  assert.ok(sessions.findByTokenHash("new"));
});
