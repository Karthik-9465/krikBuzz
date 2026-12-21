import bcrypt from "bcrypt";
import { getPool } from "./pool.js";
import { getEnv } from "../config/env.js";

const BCRYPT_ROUNDS = 12;

/**
 * Idempotent startup seeding:
 * - Ensures the `demo` match row exists.
 * - Creates the admin user from env vars ONLY if that email does not exist yet
 *   (existing passwords and user records are never overwritten).
 * - Optionally seeds a demo fan account if explicitly configured.
 */
export async function runSeed(): Promise<void> {
  const pool = getPool();
  const env = getEnv();

  await pool.query(
    `INSERT INTO matches (id, team_a, team_b, overs_per_innings, status, last_seq, cycle)
     VALUES ($1, $2, $3, $4, $5, 0, 1)
     ON CONFLICT (id) DO NOTHING`,
    ["demo", "India", "Australia", 10, "live"]
  );

  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    const email = env.ADMIN_EMAIL.trim().toLowerCase();
    const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
    if (existing.rowCount === 0) {
      const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, BCRYPT_ROUNDS);
      await pool.query(
        `INSERT INTO users (email, name, password_hash, role)
         VALUES ($1, $2, $3, 'admin')
         ON CONFLICT (email) DO NOTHING`,
        [email, env.ADMIN_NAME.trim(), passwordHash]
      );
    }
  }

  if (env.DEMO_FAN_EMAIL && env.DEMO_FAN_PASSWORD) {
    const email = env.DEMO_FAN_EMAIL.trim().toLowerCase();
    const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
    if (existing.rowCount === 0) {
      const passwordHash = await bcrypt.hash(env.DEMO_FAN_PASSWORD, BCRYPT_ROUNDS);
      await pool.query(
        `INSERT INTO users (email, name, password_hash, role)
         VALUES ($1, $2, $3, 'fan')
         ON CONFLICT (email) DO NOTHING`,
        [email, env.DEMO_FAN_NAME.trim(), passwordHash]
      );
    }
  }
}
