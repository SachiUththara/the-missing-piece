// Handles user authentication, protects private routes, and manages session cookies.
import { config } from "../config.js";
import { parseCookies } from "../utils/cookies.js";
import { HttpError } from "../utils/httpError.js";

export const SESSION_COOKIE = "tmp_session";

export function createAuthenticate(authService) {
  return (req, res, next) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE] ?? null;
    req.sessionToken = token;
    req.player = authService.authenticate(token);
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.player) throw new HttpError(401, "Please log in to continue");
  next();
}

function cookieOptions() {
  return { httpOnly: true, sameSite: "lax", secure: config.secureCookies, path: "/" };
}

export function setSessionCookie(res, { token, expiresAt }) {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), expires: new Date(expiresAt) });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}
