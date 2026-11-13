// Handles requests to view available kingdoms, completed games, player progress, and achievements.
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";

export function createKingdomRouter(gameService) {
  const router = Router();
  router.get("/", requireAuth, (req, res) => {
    res.json({ kingdoms: gameService.listKingdoms(req.player.id) });
  });
  return router;
}

export function createPlayerRouter(gameService, achievementService) {
  const router = Router();
  router.get("/me/games", requireAuth, (req, res) => {
    res.json(gameService.getPlayerGames(req.player.id));
  });

  router.get("/me/progress", requireAuth, (req, res) => {
    res.json({ kingdoms: gameService.getProgress(req.player.id) });
  });

  router.get("/me/achievements", requireAuth, (req, res) => {
    res.json({ achievements: achievementService.listForPlayer(req.player.id) });
  });
  return router;
}
