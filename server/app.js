// Configures the Express app, database services, API routes, middleware, and error handling.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { openDatabase } from "./database/connection.js";
import { createPlayerRepository } from "./repositories/playerRepository.js";
import { createSessionRepository } from "./repositories/sessionRepository.js";
import { createLoginChallengeRepository } from "./repositories/loginChallengeRepository.js";
import { createGameRepository } from "./repositories/gameRepository.js";
import { createProgressRepository } from "./repositories/progressRepository.js";
import { createAchievementRepository } from "./repositories/achievementRepository.js";
import { createLeaderboardRepository } from "./repositories/leaderboardRepository.js";
import { createAuthService } from "./services/authService.js";
import { createGameService } from "./services/gameService.js";
import { createProgressService } from "./services/progressService.js";
import { createAdaptiveService } from "./services/adaptiveService.js";
import { createAchievementService } from "./services/achievementService.js";
import { createLeaderboardService } from "./services/leaderboardService.js";
import { createPuzzleSource } from "./services/puzzleSource.js";
import { BananaApiError } from "./services/bananaService.js";
import { createAuthenticate } from "./middleware/auth.js";
import { requireJsonForWrites } from "./middleware/requireJson.js";
import { securityHeaders } from "./middleware/securityHeaders.js";
import { createRateLimit } from "./middleware/rateLimit.js";
import { createAuthRouter } from "./routes/authRoutes.js";
import { createGameRouter } from "./routes/gameRoutes.js";
import { createKingdomRouter, createPlayerRouter } from "./routes/playerRoutes.js";
import { createLeaderboardRouter } from "./routes/leaderboardRoutes.js";
import { createQuoteRouter } from "./routes/quoteRoutes.js";
import { createQuoteService } from "./services/quoteService.js";
import { HttpError } from "./utils/httpError.js";

const clientDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");

export function createApp({
  db = openDatabase(config.databaseFile),
  now = Date.now,
  fetchPuzzle,
  fetchImage,
  allowFallback,
  fetchQuotes,
  limits = config.limits,
} = {}) {
  const players = createPlayerRepository(db);
  const sessions = createSessionRepository(db);
  const games = createGameRepository(db);
  const progress = createProgressRepository(db);
  const progressService = createProgressService({ progress });
  const challenges = createLoginChallengeRepository(db);
  const authService = createAuthService({ players, sessions, challenges, now });
  const puzzleSource = createPuzzleSource({ fetchPuzzle, fetchImage, allowFallback });
  const adaptiveService = createAdaptiveService({ games });
  const achievementService = createAchievementService({ achievements: createAchievementRepository(db), games, progress });
  const quoteService = createQuoteService({ fetchQuotes, now });
  const leaderboardService = createLeaderboardService({ leaderboard: createLeaderboardRepository(db) });
  const gameService = createGameService({
    games, players, puzzleSource, progressService, adaptiveService, achievementService, now,
  });

  function runMaintenance() {
    const at = now();
    return {
      expiredSessions: sessions.deleteExpired(at),
      expiredLoginChallenges: challenges.deleteExpired(at),
      purgedImages: games.purgeOldImages(at - limits.imageRetentionDays * 24 * 60 * 60 * 1000),
    };
  }
  runMaintenance();

  const puzzleLimit = createRateLimit({
    limit: limits.puzzlesPerWindow,
    windowMs: limits.puzzleWindowMs,
    key: (req) => `player:${req.player?.id ?? req.ip}`,
    message: "You are requesting puzzles too quickly. Please wait a moment.",
    now,
  });
  const registerLimit = createRateLimit({
    limit: limits.registrationsPerHour,
    windowMs: 60 * 60 * 1000,
    key: (req) => `ip:${req.ip}`,
    message: "Too many new accounts from this address. Please try again later.",
    now,
  });

  const twoFactorLimit = createRateLimit({
    limit: 30,
    windowMs: 10 * 60 * 1000,
    key: (req) => `2fa:${req.ip}`,
    message: "Too many code attempts. Please wait a few minutes.",
    now,
  });

  const app = express();
  app.locals.runMaintenance = runMaintenance;

  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(express.json({ limit: "1kb" }));

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", game: "The Missing Piece" });
  });

  app.use("/api", requireJsonForWrites, createAuthenticate(authService));
  app.post("/api/auth/register", registerLimit);
  app.post("/api/auth/login/2fa", twoFactorLimit);
  app.post(["/api/games/start", "/api/games/:id/next"], puzzleLimit);
  app.use("/api/auth", createAuthRouter(authService));
  app.use("/api/kingdoms", createKingdomRouter(gameService));
  app.use("/api/players", createPlayerRouter(gameService, achievementService));
  app.use("/api/leaderboard", createLeaderboardRouter(leaderboardService));
  app.use("/api/games", createGameRouter(gameService));
  app.use("/api/quotes", createQuoteRouter(quoteService));

  app.use("/api", (req, res) => {
    res.status(404).json({ error: "Unknown API endpoint" });
  });

  app.use(express.static(clientDir));

  app.use((req, res) => {
    res.status(404).sendFile(path.join(clientDir, "404.html"));
  });

  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err instanceof BananaApiError) {
      console.error(err.message);
      return res.status(502).json({ error: "The puzzle service is unavailable. Please try again." });
    }
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Request body must be valid JSON" });
    }
    if (err.expose && err.status >= 400 && err.status < 500) {
      const message = err.status === 413 ? "Request body is too large" : "Bad request";
      return res.status(err.status).json({ error: message });
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
