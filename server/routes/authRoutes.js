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
    const result = await authService.login(req.body ?? {}, req.ip);
    if (result.twoFactorRequired) {
      return res.json({ twoFactorRequired: true, challengeToken: result.challengeToken, expiresAt: result.expiresAt });
    }
    authService.logout(req.sessionToken);
    setSessionCookie(res, result);
    res.json({ player: result.player });
  });

  router.post("/login/2fa", (req, res) => {
    const session = authService.completeTwoFactorLogin(req.body ?? {});
    authService.logout(req.sessionToken);
    setSessionCookie(res, session);
    res.json({ player: session.player });
  });

  router.post("/2fa/setup", requireAuth, (req, res) => {
    res.json(authService.beginTwoFactorSetup(req.player.id));
  });
  router.post("/2fa/enable", requireAuth, (req, res) => {
    res.json({ player: authService.confirmTwoFactorSetup(req.player.id, req.body ?? {}) });
  });
  router.post("/2fa/disable", requireAuth, async (req, res) => {
    res.json({ player: await authService.disableTwoFactor(req.player.id, req.body ?? {}) });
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
