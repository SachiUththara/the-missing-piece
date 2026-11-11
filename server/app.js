import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The folder with the web pages: ../client next to this server folder.
const clientDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");

export function createApp() {
  const app = express();
  app.use(express.json({ limit: "1kb" }));

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", game: "The Missing Piece" });
  });

  app.use(express.static(clientDir));
  return app;
}