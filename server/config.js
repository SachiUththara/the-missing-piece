// Main project settings, including API URLs, databse details, session settings and limits used in application.
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = {
  port: Number(process.env.PORT) || 3000,
  bananaApiUrl:
    process.env.BANANA_API_URL ||
    "https://marcconrad.com/uob/banana/api.php?out=json",
  bananaTimeoutMs: Number(process.env.BANANA_TIMEOUT_MS) || 10000,
  allowFallbackPuzzles: process.env.ALLOW_FALLBACK_PUZZLES !== "false",

  quotesApiUrl: process.env.QUOTES_API_URL || "https://zenquotes.io/api/quotes",
  quotesTimeoutMs: Number(process.env.QUOTES_TIMEOUT_MS) || 5000,
  quoteCacheHours: Number(process.env.QUOTE_CACHE_HOURS) || 6,

  databaseFile: process.env.DATABASE_FILE || path.join(projectRoot, "data", "the-missing-piece.sqlite"),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS) || 168, 
  secureCookies: process.env.SECURE_COOKIES === "true",

  limits: {
    puzzlesPerWindow: Number(process.env.PUZZLE_RATE_LIMIT) || 60, 
    puzzleWindowMs: 10 * 60 * 1000, 
    registrationsPerHour: Number(process.env.REGISTER_RATE_LIMIT) || 30, 
    imageRetentionDays: Number(process.env.IMAGE_RETENTION_DAYS) || 7, 
  },
};
