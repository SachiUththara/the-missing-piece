import { createApp } from "./app.js";
import { config } from "./config.js";

const app = createApp();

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