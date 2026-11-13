// Defines an authenticated API route for retrieving the player leaderboard.
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";

export function createLeaderboardRouter(leaderboardService) {
  const router = Router();
  router.get("/", requireAuth, (req, res) => {
    res.json(leaderboardService.getLeaderboard(req.player));
  });
  return router;
}
