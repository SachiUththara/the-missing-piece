// Converts a database player row into a player object.  
function toPlayer(row) {
  // Check whether a player record exists.
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    passwordHash: row.password_hash, // Hashed password for authentication.
    totalPoints: row.total_points,
    totalXp: row.total_xp,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    totpSecret: row.totp_secret ?? null,
    totpEnabled: row.totp_enabled === 1,
    totpLastStep: row.totp_last_step ?? null,
  };
}

// Creates functions to handle player related database operations.
export function createPlayerRepository(db) {
  const insert = db.prepare(
    `INSERT INTO players (username, display_name, password_hash, created_at)
     VALUES (?, ?, ?, ?)`
  );
  const selectById = db.prepare("SELECT * FROM players WHERE id = ?");
  const selectByUsername = db.prepare("SELECT * FROM players WHERE username = ?");
  const updateLogin = db.prepare("UPDATE players SET last_login_at = ? WHERE id = ?");
  const updateScore = db.prepare(
    `UPDATE players SET total_points = total_points + ?, total_xp = total_xp + ?
     WHERE id = ?`
  );

  // Two factor login
  const updateTotp = db.prepare("UPDATE players SET totp_secret = ?, totp_enabled = ?, totp_last_step = ? WHERE id = ?");
  const updateTotpStep = db.prepare("UPDATE players SET totp_last_step = ? WHERE id = ?");

  return {
    create({ username, displayName, passwordHash, createdAt }) {
      const { lastInsertRowid } = insert.run(username, displayName, passwordHash, createdAt);
      return toPlayer(selectById.get(lastInsertRowid));
    },
    findById(id) {
      return toPlayer(selectById.get(id));
    },
    findByUsername(username) {
      return toPlayer(selectByUsername.get(username));
    },
    recordLogin(id, at) {
      updateLogin.run(at, id);
    },
    setTwoFactor(id, { secret, enabled, lastStep = null }) {
      updateTotp.run(secret, enabled ? 1 : 0, lastStep, id);
      return toPlayer(selectById.get(id));
    },
    recordTwoFactorStep(id, step) {
      updateTotpStep.run(step, id);
    },
    addScore(id, points, xp) {
      updateScore.run(points, xp, id);
      return toPlayer(selectById.get(id));
    },
  };
}
