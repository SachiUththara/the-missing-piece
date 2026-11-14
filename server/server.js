// Starts the game server, runs scheduled maintenance, and handles graceful shutdown.
import { createApp } from "./app.js";
import { config } from "./config.js";
import { openDatabase } from "./database/connection.js";

const db = openDatabase(config.databaseFile);
const app = createApp({ db });

const server = app.listen(config.port, () => {
  console.log(`The Missing Piece is running at http://localhost:${config.port}`);
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${config.port} is already in use - is the game already running in another window?`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

setInterval(() => app.locals.runMaintenance(), 60 * 60 * 1000).unref();

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

function shutDown(signal) {
  console.log(`${signal} received - shutting down`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref(); 
}
process.on("SIGINT", () => shutDown("SIGINT"));
process.on("SIGTERM", () => shutDown("SIGTERM"));
