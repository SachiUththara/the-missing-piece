// Deletes all database files after explicit confirmation.
import fs from "node:fs";
import { config } from "../server/config.js";

if (!process.argv.includes("--yes")) {
  console.log(`This deletes every player, round and score in:\n  ${config.databaseFile}`);
  console.log("Stop the server first, then run:  npm run reset-data -- --yes");
  process.exit(1);
}

let removed = 0;
for (const suffix of ["", "-wal", "-shm"]) {
  const file = config.databaseFile + suffix;
  if (fs.existsSync(file)) {
    fs.rmSync(file);
    removed += 1;
  }
}
console.log(removed ? "Database deleted. It will be recreated, empty, when the server starts." : "No database found - nothing to delete.");
