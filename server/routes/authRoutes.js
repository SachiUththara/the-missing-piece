// Defines authentication routes for player registration, login, logout, and retrieving the current player's details.
import { Router } from "express";
import { clearSessionCookie, requireAuth, setSessionCookie } from "../middleware/auth.js";

export function createAuthRouter(authService) {
  const router = Router();

  router.post("/register", async (req, res) => {
    const session = await authService.register(req.body ?? {});
    authService.logout(req.sessionToken); // drop any previous login on this browser
    setSessionCookie(res, session);
    res.status(201).json({ player: session.player });
  });

  router.post("/login", async (req, res) => {
    const session = await authService.login(req.body ?? {}, req.ip);
    authService.logout(req.sessionToken); // a fresh token on every login
    setSessionCookie(res, session);
    res.json({ player: session.player });
  });

  router.post("/logout", (req, res) => {
    authService.logout(req.sessionToken);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get("/me", requireAuth, (req, res) => {
    res.json({ player: req.player });
  });

  return router;
}
