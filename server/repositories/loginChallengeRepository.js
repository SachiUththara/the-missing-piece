// SQL for login_challenges, the short lived "password OK, now enter your code" step of a two-factor login.
function toChallenge(row) {
  if (!row) return null;
  return {
    id: row.id,
    tokenHash: row.token_hash,
    playerId: row.player_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    attempts: row.attempts,
  };
}

export function createLoginChallengeRepository(db) {
  const insert = db.prepare(
    "INSERT INTO login_challenges (token_hash, player_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  );
  const selectByHash = db.prepare("SELECT * FROM login_challenges WHERE token_hash = ?");
  const addAttempt = db.prepare("UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?");
  const deleteById = db.prepare("DELETE FROM login_challenges WHERE id = ?");
  const deleteForPlayer = db.prepare("DELETE FROM login_challenges WHERE player_id = ?");
  const deleteExpired = db.prepare("DELETE FROM login_challenges WHERE expires_at <= ?");

  return {
    create({ tokenHash, playerId, createdAt, expiresAt }) {
      insert.run(tokenHash, playerId, createdAt, expiresAt);
    },
    findByTokenHash(tokenHash) {
      return toChallenge(selectByHash.get(tokenHash));
    },
    recordAttempt(id) {
      addAttempt.run(id);
    },
    delete(id) {
      deleteById.run(id);
    },
    deleteForPlayer(playerId) {
      deleteForPlayer.run(playerId);
    },
    deleteExpired(now) {
      return deleteExpired.run(now).changes;
    },
  };
}
