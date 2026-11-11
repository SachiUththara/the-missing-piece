// Converts a database session record into a JavaScript object.
function toSession(row) {
  // Check whether a session record exists.
  if (!row) return null;
  return {
    id: row.id,
    tokenHash: row.token_hash,
    playerId: row.player_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

// Creates functions to handle session-related database operations.
export function createSessionRepository(db) {
  const insert = db.prepare(
    `INSERT INTO auth_sessions (token_hash, player_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`
  );
  const selectByHash = db.prepare("SELECT * FROM auth_sessions WHERE token_hash = ?");
  const deleteByHash = db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?");
  const deleteExpired = db.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?");

  return {
    create({ tokenHash, playerId, createdAt, expiresAt }) {
      insert.run(tokenHash, playerId, createdAt, expiresAt);
    },
    findByTokenHash(tokenHash) {
      return toSession(selectByHash.get(tokenHash));
    },
    deleteByTokenHash(tokenHash) {
      deleteByHash.run(tokenHash);
    },
    deleteExpired(now) {
      return deleteExpired.run(now).changes;
    },
  };
}
