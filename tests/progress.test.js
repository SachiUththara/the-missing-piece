// Tests kingdom unlocking, restoration tracking, player progress statistics, 
// XP level calculation, and database migration backfilling, including preserving previously unlocked kingdoms.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { migrate, openDatabase } from "../server/database/connection.js";
import { createPlayerRepository } from "../server/repositories/playerRepository.js";
import { createProgressRepository } from "../server/repositories/progressRepository.js";
import { createGameRepository } from "../server/repositories/gameRepository.js";
import { createProgressService } from "../server/services/progressService.js";
import { getKingdom } from "../server/game/kingdoms.js";
import { levelForXp } from "../server/services/scoringService.js";

function setup() {
  const db = openDatabase(":memory:");
  const players = createPlayerRepository(db);
  const progress = createProgressRepository(db);
  const service = createProgressService({ progress });
  const { id: playerId } = players.create({ username: "p", displayName: "P", passwordHash: "x", createdAt: 0 });
  // Real game_sessions rows, because unlocked_by_session_id is a foreign key.
  const games = createGameRepository(db);
  for (let i = 0; i < 10; i++) {
    games.createSession({ playerId, kingdomId: "enchanted-forest", totalQuestions: 5, livesRemaining: 3, timeLimitSeconds: null, startedAt: 0 });
  }
  return { db, progress, service, playerId };
}

const round = (playerId, kingdomId, correctCount, score, id = 1) => ({ id, playerId, kingdomId, correctCount, score });

test("a new player can enter only kingdoms without a requirement", () => {
  const { service, playerId } = setup();
  assert.equal(service.isUnlocked(playerId, getKingdom("enchanted-forest")), true);
  assert.equal(service.isUnlocked(playerId, getKingdom("frozen-peaks")), false);
  assert.equal(service.lockedMessage(getKingdom("frozen-peaks")), "Restore Enchanted Forest to unlock Frozen Peaks");
});

test("restoring the Forest unlocks Frozen Peaks (once)", () => {
  const { service, playerId } = setup();
  const unlocked = service.onRoundEnded(round(playerId, "enchanted-forest", 4, 400, 7), { passed: true, at: 100 });
  assert.deepEqual(unlocked, [{ id: "frozen-peaks", name: "Frozen Peaks" }]);
  assert.equal(service.isUnlocked(playerId, getKingdom("frozen-peaks")), true);
  assert.deepEqual(service.unlockedBySession(7), [{ id: "frozen-peaks", name: "Frozen Peaks" }]);

  const again = service.onRoundEnded(round(playerId, "enchanted-forest", 5, 500, 8), { passed: true, at: 200 });
  assert.deepEqual(again, [], "already unlocked: nothing new");
});

test("a round that did not restore the kingdom unlocks nothing", () => {
  const { service, playerId } = setup();
  assert.deepEqual(service.onRoundEnded(round(playerId, "enchanted-forest", 3, 300), { passed: false, at: 1 }), []);
  assert.equal(service.isUnlocked(playerId, getKingdom("frozen-peaks")), false);
});

test("restoring Frozen Peaks unlocks the Desert of Secrets; restoring the Desert unlocks nothing more", () => {
  const { service, playerId } = setup();
  service.onRoundEnded(round(playerId, "enchanted-forest", 5, 500), { passed: true, at: 1 });
  assert.equal(service.isUnlocked(playerId, getKingdom("desert-of-secrets")), false);
  assert.equal(service.lockedMessage(getKingdom("desert-of-secrets")), "Restore Frozen Peaks to unlock Desert of Secrets");
  assert.deepEqual(service.onRoundEnded(round(playerId, "frozen-peaks", 5, 750, 2), { passed: true, at: 2 }), [
    { id: "desert-of-secrets", name: "Desert of Secrets" },
  ]);
  assert.equal(service.isUnlocked(playerId, getKingdom("desert-of-secrets")), true);
  assert.deepEqual(service.onRoundEnded(round(playerId, "desert-of-secrets", 5, 650, 3), { passed: true, at: 3 }), []);
});

test("progress keeps the best score and counts rounds", () => {
  const { service, playerId } = setup();
  service.onRoundEnded(round(playerId, "enchanted-forest", 2, 200), { passed: false, at: 1 });
  service.onRoundEnded(round(playerId, "enchanted-forest", 5, 500, 2), { passed: true, at: 2 });
  service.onRoundEnded(round(playerId, "enchanted-forest", 4, 400, 3), { passed: true, at: 3 });
  const forest = service.getProgress(playerId).find((k) => k.kingdomId === "enchanted-forest");
  assert.deepEqual(
    { bestScore: forest.bestScore, bestCorrect: forest.bestCorrect, roundsPlayed: forest.roundsPlayed, roundsRestored: forest.roundsRestored, restored: forest.restored },
    { bestScore: 500, bestCorrect: 5, roundsPlayed: 3, roundsRestored: 2, restored: true }
  );
});

test("getProgress lists the three kingdoms with lock reasons", () => {
  const { service, playerId } = setup();
  const list = service.getProgress(playerId);
  assert.deepEqual(list.map((k) => k.kingdomId), ["enchanted-forest", "frozen-peaks", "desert-of-secrets"]);
  assert.equal(list[0].unlocked, true);
  assert.equal(list[1].lockedReason, "Restore Enchanted Forest to unlock Frozen Peaks");
  assert.equal(list[2].unlocked, false);
  assert.equal(list[2].lockedReason, "Restore Frozen Peaks to unlock Desert of Secrets");
});

test("level goes up every 100 XP", () => {
  assert.equal(levelForXp(0), 1);
  assert.equal(levelForXp(99), 1);
  assert.equal(levelForXp(100), 2);
  assert.equal(levelForXp(730), 8);
});

test("upgrading a Milestone 3 database back-fills progress and keeps Frozen Peaks for Forest winners", () => {
  const db = new DatabaseSync(":memory:");
  const sql = (name) => fs.readFileSync(new URL(`../server/database/migrations/${name}`, import.meta.url), "utf8");
  db.exec(sql("001_players_and_sessions.sql"));
  db.exec(sql("002_game_sessions.sql"));
  db.exec("PRAGMA user_version = 2");
  const addPlayer = db.prepare("INSERT INTO players (username, display_name, password_hash, created_at) VALUES (?, ?, 'x', 0)");
  const winner = addPlayer.run("winner", "Winner").lastInsertRowid;
  const loser = addPlayer.run("loser", "Loser").lastInsertRowid;
  const addRound = db.prepare(
    `INSERT INTO game_sessions (player_id, kingdom_id, status, total_questions, lives_remaining, correct_count, score, started_at, completed_at)
     VALUES (?, ?, ?, 5, 1, ?, ?, 0, ?)`
  );
  addRound.run(winner, "enchanted-forest", "completed", 4, 400, 50);
  addRound.run(winner, "enchanted-forest", "failed", 1, 100, 60);
  addRound.run(loser, "enchanted-forest", "completed", 3, 300, 70);
  addRound.run(loser, "frozen-peaks", "abandoned", 0, 0, 80);

  migrate(db);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version >= 3, true);

  const progress = createProgressRepository(db);
  const service = createProgressService({ progress });
  assert.equal(service.isUnlocked(Number(winner), getKingdom("frozen-peaks")), true);
  assert.equal(service.isUnlocked(Number(loser), getKingdom("frozen-peaks")), false);
  assert.deepEqual(
    (({ bestScore, roundsPlayed, roundsRestored, firstRestoredAt }) => ({ bestScore, roundsPlayed, roundsRestored, firstRestoredAt }))(
      progress.find(Number(winner), "enchanted-forest")
    ),
    { bestScore: 400, roundsPlayed: 2, roundsRestored: 1, firstRestoredAt: 50 }
  );
  assert.equal(progress.find(Number(loser), "frozen-peaks"), null, "abandoned rounds are not counted");
});
