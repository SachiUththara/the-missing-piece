// Defines the authenticated API route for retrieving random inspirational quotes.
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";

export function createQuoteRouter(quoteService) {
  const router = Router();
  router.get("/random", requireAuth, async (req, res) => {
    res.set("Cache-Control", "no-store").json({ quote: await quoteService.randomQuote() });
  });
  return router;
}
