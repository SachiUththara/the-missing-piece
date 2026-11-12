// Handles player registration, login, password verification, session management, and authentication.
import { createHash, randomBytes } from "node:crypto";
import { config } from "../config.js";
import { hashPassword, verifyPassword } from "./passwordService.js";
import { createLoginLimiter } from "./loginLimiter.js";
import { levelForXp } from "./scoringService.js";
import { HttpError } from "../utils/httpError.js";

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const DISPLAY_NAME_MAX = 30;

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

// The only player fields that ever leave the server (never the password hash).
export function publicPlayer(player) {
  return {
    id: player.id,
    username: player.username,
    displayName: player.displayName,
    totalPoints: player.totalPoints,
    totalXp: player.totalXp,
    level: levelForXp(player.totalXp),
    createdAt: player.createdAt,
    lastLoginAt: player.lastLoginAt,
  };
}

function validateRegistration({ username, displayName, password }) {
  if (typeof username !== "string" || !USERNAME_PATTERN.test(username)) {
    throw new HttpError(400, "Username must be 3-20 letters, numbers or underscores");
  }
  if (typeof password !== "string" || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    throw new HttpError(400, `Password must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters`);
  }
  const name = typeof displayName === "string" && displayName.trim() ? displayName.trim() : username;
  
  if (/\p{Cc}/u.test(name)) throw new HttpError(400, "Display name contains invalid characters");
  if (name.length > DISPLAY_NAME_MAX) {
    throw new HttpError(400, `Display name must be at most ${DISPLAY_NAME_MAX} characters`);
  }
  return { username, displayName: name, password };
}

export function createAuthService({
  players,
  sessions,
  now = Date.now,
  sessionTtlMs = config.sessionTtlHours * 60 * 60 * 1000,
  limiter = createLoginLimiter({ now }),
}) {
  const dummyHash = hashPassword("dummy-password-for-timing");

  function startSession(player) {
    const token = randomBytes(32).toString("base64url");
    const createdAt = now();
    const expiresAt = createdAt + sessionTtlMs;
    sessions.create({ tokenHash: hashToken(token), playerId: player.id, createdAt, expiresAt });
    return { token, expiresAt, player: publicPlayer(player) };
  }

  async function register(input = {}) {
    const { username, displayName, password } = validateRegistration(input);
    if (players.findByUsername(username)) {
      throw new HttpError(409, "That username is already taken");
    }
    const passwordHash = await hashPassword(password);
    let player;
    try {
      player = players.create({ username, displayName, passwordHash, createdAt: now() });
    } catch (err) {
      if (/UNIQUE/.test(err.message)) throw new HttpError(409, "That username is already taken");
      throw err;
    }
    players.recordLogin(player.id, now());
    return startSession(players.findById(player.id));
  }

  async function login({ username, password } = {}, clientAddress = "unknown") {
    const limiterKey = `${clientAddress}|${String(username).toLowerCase()}`;
    const wait = limiter.retryAfterSeconds(limiterKey);
    if (wait > 0) {
      throw new HttpError(429, `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).`);
    }

    const player = typeof username === "string" ? players.findByUsername(username) : null;
    const valid = await verifyPassword(
      typeof password === "string" ? password : "",
      player ? player.passwordHash : await dummyHash
    );

    if (!player || !valid) {
      limiter.recordFailure(limiterKey);
      throw new HttpError(401, "Invalid username or password");
    }

    limiter.reset(limiterKey);
    players.recordLogin(player.id, now());
    return startSession(players.findById(player.id));
  }

  function authenticate(token) {
    if (typeof token !== "string" || token.length === 0) return null;
    const session = sessions.findByTokenHash(hashToken(token));
    if (!session) return null;
    if (session.expiresAt <= now()) {
      sessions.deleteByTokenHash(session.tokenHash);
      return null;
    }
    const player = players.findById(session.playerId);
    return player ? publicPlayer(player) : null;
  }

  function logout(token) {
    if (typeof token === "string" && token) sessions.deleteByTokenHash(hashToken(token));
  }

  return { register, login, authenticate, logout, sessionTtlMs };
}
