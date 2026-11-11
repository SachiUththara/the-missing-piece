// Handles the database connection runs the required databse migrations to check the database is ready before application starts
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

// Function for loads all migration files and arranges them by version number.
function loadMigrations() {
  return fs
    .readdirSync(migrationsDir)
    .filter((file) => /^\d{3}_.+\.sql$/.test(file))
    .sort()
    .map((file) => ({
      version: Number(file.slice(0, 3)),
      name: file,
      sql: fs.readFileSync(path.join(migrationsDir, file), "utf8"),
    }));
}

// Function for run the database changes as one transaction so all changes are saved together.
export function transaction(db, work) {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// Function for check and run any database migrations that have not been applied yet.
export function migrate(db) {
  const current = db.prepare("PRAGMA user_version").get().user_version;
  for (const migration of loadMigrations()) {
    if (migration.version <= current) continue;
    transaction(db, () => {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
}

// Function for open the database using the given file path or creates a temporary database for testing.
export function openDatabase(file) {
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON");
  if (file !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL"); // Helps protect database changes if the server stops unexpectedly.
  }
  migrate(db);
  return db;
}
