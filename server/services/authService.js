// Handles player registration, login, password verification, session management, and authentication.
import { createHash, randomBytes } from "node:crypto";
import { config } from "../config.js";
import { hashPassword, verifyPassword } from "./passwordService.js";
import { createLoginLimiter } from "./loginLimiter.js";
import { levelForXp } from "./scoringService.js";
import { generateSecret, otpauthUrl, verifyTotp } from "./totpService.js";
import { HttpError } from "../utils/httpError.js";

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const DISPLAY_NAME_MAX = 30;
// Two-factor login: how long the "enter your code" step stays valid, and how many wrong codes it allows.
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CHALLENGE_MAX_ATTEMPTS = 5;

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
    twoFactorEnabled: Boolean(player.totpEnabled),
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
  challenges = null, // login_challenges repository (two-factor login)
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

    if (player.totpEnabled && challenges) {
      const challengeToken = randomBytes(32).toString("base64url");
      const createdAt = now();
      challenges.create({ tokenHash: hashToken(challengeToken), playerId: player.id, createdAt, expiresAt: createdAt + CHALLENGE_TTL_MS });
      return { twoFactorRequired: true, challengeToken, expiresAt: createdAt + CHALLENGE_TTL_MS };
    }

    players.recordLogin(player.id, now());
    return startSession(players.findById(player.id));
  }

  function completeTwoFactorLogin({ challengeToken, code } = {}) {
    const challenge = typeof challengeToken === "string" && challengeToken ? challenges.findByTokenHash(hashToken(challengeToken)) : null;
    if (!challenge || challenge.expiresAt <= now()) {
      if (challenge) challenges.delete(challenge.id);
      throw new HttpError(401, "This login has expired. Please enter your password again.");
    }
    if (challenge.attempts >= CHALLENGE_MAX_ATTEMPTS) {
      challenges.delete(challenge.id);
      throw new HttpError(429, "Too many wrong codes. Please enter your password again.");
    }
    const player = players.findById(challenge.playerId);
    const step = player?.totpEnabled
      ? verifyTotp(player.totpSecret, String(code ?? "").trim(), now(), { afterStep: player.totpLastStep })
      : null;
    if (step === null) {
      challenges.recordAttempt(challenge.id);
      throw new HttpError(401, "That code is not right. Check the code in your authenticator app.");
    }
    challenges.delete(challenge.id);
    players.recordTwoFactorStep(player.id, step); // the same code can't be used again
    players.recordLogin(player.id, now());
    return startSession(players.findById(player.id));
  }

  function beginTwoFactorSetup(playerId) {
    const player = players.findById(playerId);
    if (player.totpEnabled) throw new HttpError(409, "Two-factor login is already on");
    const secret = generateSecret();
    players.setTwoFactor(playerId, { secret, enabled: false });
    return { secret, otpauthUrl: otpauthUrl(secret, player.username) };
  }

  function confirmTwoFactorSetup(playerId, { code } = {}) {
    const player = players.findById(playerId);
    if (player.totpEnabled) throw new HttpError(409, "Two-factor login is already on");
    if (!player.totpSecret) throw new HttpError(409, "Start the setup first");
    const step = verifyTotp(player.totpSecret, String(code ?? "").trim(), now());
    if (step === null) throw new HttpError(400, "That code is not right. Check the code in your authenticator app.");
    return publicPlayer(players.setTwoFactor(playerId, { secret: player.totpSecret, enabled: true, lastStep: step }));
  }

  // Switching it off needs both the password and a current code.
  async function disableTwoFactor(playerId, { password, code } = {}) {
    const player = players.findById(playerId);
    if (!player.totpEnabled) throw new HttpError(409, "Two-factor login is already off");
    const passwordOk = await verifyPassword(typeof password === "string" ? password : "", player.passwordHash);
    const step = verifyTotp(player.totpSecret, String(code ?? "").trim(), now(), { afterStep: player.totpLastStep });
    if (!passwordOk || step === null) throw new HttpError(401, "Password or code is not right");
    challenges?.deleteForPlayer(playerId);
    return publicPlayer(players.setTwoFactor(playerId, { secret: null, enabled: false }));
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

  return {
    register, login, completeTwoFactorLogin, beginTwoFactorSetup, confirmTwoFactorSetup, disableTwoFactor,
    authenticate, logout, sessionTtlMs,
  };
}
