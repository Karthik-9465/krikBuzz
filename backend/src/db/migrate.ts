import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPool, closePool } from "./pool.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves db/migrations whether running via tsx (src/db) or compiled JS (dist/db).
 */
function getMigrationsDir(): string {
  return path.resolve(__dirname, "../../../db/migrations");
}

export async function runMigrations(): Promise<string[]> {
  const pool = getPool();
  const migrationsDir = getMigrationsDir();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const entries = await fs.readdir(migrationsDir);
  const sqlFiles = entries.filter((f) => f.endsWith(".sql")).sort();

  const { rows } = await pool.query<{ filename: string }>(
    "SELECT filename FROM schema_migrations"
  );
  const applied = new Set(rows.map((r) => r.filename));
  const executed: string[] = [];

  for (const filename of sqlFiles) {
    if (applied.has(filename)) continue;

    const sql = await fs.readFile(path.join(migrationsDir, filename), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (filename) VALUES ($1)",
        [filename]
      );
      await client.query("COMMIT");
      executed.push(filename);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  return executed;
}

// Allow running directly via `npm run migrate`.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runMigrations()
    .then((applied) => {
      console.log(
        applied.length > 0
          ? `Applied migrations: ${applied.join(", ")}`
          : "No pending migrations."
      );
    })
    .catch((err) => {
      console.error("Migration failed:", err);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}
