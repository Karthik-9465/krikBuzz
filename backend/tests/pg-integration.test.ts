/**
 * Real PostgreSQL Integration Test Suite (opt-in via TEST_DATABASE_URL).
 *
 * Skips cleanly when TEST_DATABASE_URL is not set so unit tests stay fast
 * without fabricating a false PostgreSQL pass.
 *
 * IMPORTANT: Only ever point TEST_DATABASE_URL at a dedicated test database,
 * never production.
 *
 * Run against real PostgreSQL:
 *   $env:TEST_DATABASE_URL="postgresql://user:pass@127.0.0.1:<port>/<test-db>"
 *   npm --prefix backend run test:integration
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { runSeed } from "../src/db/seed.js";
import { checkDatabaseHealth, closePool, getPool } from "../src/db/pool.js";
import { BallSimulator } from "../src/modules/simulator/ballSimulator.js";

// Load root .env so `TEST_DATABASE_URL` is picked up when running via npm/Vitest.
// Existing shell environment variables still take precedence (dotenv default).
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const describePg = TEST_DB_URL ? describe : describe.skip;

// Integration tests talk to a real PostgreSQL database (potentially over an SSH tunnel),
// so they get a dedicated timeout separate from Vitest's 5000ms unit-test default.
const PG_TEST_TIMEOUT_MS = 30_000;
const PG_HOOK_TIMEOUT_MS = 20_000;

describePg("Real PostgreSQL Integration Verification", () => {
  const testAdminEmail = "pg-test-admin@krikbuzz.local";
  const testAdminPassword = "TestAdminPassword123!";
  const testFanEmail = `pg-fan-${Date.now()}@example.com`;
  const testFanPassword = "TestFanPassword123!";
  let simulator: BallSimulator | null = null;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL!;
    process.env.JWT_SECRET = "integration-test-jwt-secret-key-at-least-32-chars";
    process.env.ADMIN_EMAIL = testAdminEmail;
    process.env.ADMIN_PASSWORD = testAdminPassword;
    process.env.ADMIN_NAME = "PG Test Admin";
  }, PG_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    try {
      if (simulator) {
        await simulator.stop();
        simulator = null;
      }
      // Clean up test user rows created during this run.
      await getPool()
        .query("DELETE FROM users WHERE email = ANY($1::text[])", [
          [testAdminEmail, testFanEmail],
        ])
        .catch(() => {});
    } finally {
      await closePool();
    }
  }, PG_HOOK_TIMEOUT_MS);

  it(
    "1. connects to PostgreSQL and passes health check",
    async () => {
      const healthy = await checkDatabaseHealth();
      expect(healthy).toBe(true);
    },
    PG_TEST_TIMEOUT_MS
  );

  it(
    "2. runs migrations 001 through 005 in order and is idempotent",
    async () => {
      await runMigrations();
      const { rows } = await getPool().query<{ filename: string }>(
        "SELECT filename FROM schema_migrations ORDER BY filename ASC"
      );
      expect(rows.map((r) => r.filename)).toEqual([
        "001_initial_schema.sql",
        "002_balls_and_outbox.sql",
        "003_predictions.sql",
        "004_chat_messages.sql",
        "005_innings_summaries.sql",
      ]);

      const secondRun = await runMigrations();
      expect(secondRun).toEqual([]);
    },
    PG_TEST_TIMEOUT_MS
  );

  it(
    "3. seeds demo match and admin idempotently without overwriting",
    async () => {
      await runSeed();
      await runSeed();

      const matchRes = await getPool().query("SELECT id FROM matches WHERE id = 'demo'");
      expect(matchRes.rowCount).toBe(1);

      const adminRes = await getPool().query<{ role: string }>(
        "SELECT role FROM users WHERE email = $1",
        [testAdminEmail]
      );
      expect(adminRes.rowCount).toBe(1);
      expect(adminRes.rows[0]?.role).toBe("admin");
    },
    PG_TEST_TIMEOUT_MS
  );

  it(
    "4. supports signup, login, matches, balls, and transactional simulator+outbox",
    async () => {
      // Use a long interval so the background setInterval never races with the manual tick() below.
      simulator = new BallSimulator({ matchId: "demo", intervalMs: 60_000 });
      const app = createApp({
        getSimulator: (id) => (id === "demo" ? simulator : null),
      });

      try {
        // Signup fan (client-supplied admin role must be ignored)
        const signup = await request(app).post("/api/auth/signup").send({
          email: testFanEmail,
          password: testFanPassword,
          name: "PG Fan",
          role: "admin",
        });
        expect(signup.status).toBe(201);
        expect(signup.body.user.role).toBe("fan");

        // Login admin
        const adminLogin = await request(app).post("/api/auth/login").send({
          email: testAdminEmail,
          password: testAdminPassword,
        });
        expect(adminLogin.status).toBe(200);
        expect(adminLogin.body.user.role).toBe("admin");

        // Verify matches endpoint includes demo
        const matchesRes = await request(app).get("/api/matches");
        expect(matchesRes.status).toBe(200);
        expect(matchesRes.body.matches.some((m: { id: string }) => m.id === "demo")).toBe(true);

        // Start simulator (acquires PostgreSQL advisory lock) and execute one deterministic tick
        const simStatus = await simulator.start();
        expect(simStatus.hasLock).toBe(true);

        const beforeRes = await getPool().query<{ last_seq: string }>(
          "SELECT last_seq FROM matches WHERE id = 'demo'"
        );
        const beforeSeq = Number(beforeRes.rows[0].last_seq);

        const ball = await simulator.tick();
        expect(ball).not.toBeNull();
        expect(ball!.seq).toBe(beforeSeq + 1);

        // Verify outbox event persisted atomically in the same transaction
        const outboxRes = await getPool().query(
          "SELECT seq, event_type FROM event_outbox WHERE match_id = 'demo' AND seq = $1",
          [ball!.seq]
        );
        expect(outboxRes.rowCount).toBe(1);
        expect(outboxRes.rows[0].event_type).toBe("ball");

        // Verify REST retrieval returns the persisted ball
        const ballsRes = await request(app).get(`/api/matches/demo/balls?since=${beforeSeq}`);
        expect(ballsRes.status).toBe(200);
        expect(ballsRes.body.balls[0]?.seq).toBe(ball!.seq);
      } finally {
        await simulator.stop();
        simulator = null;
      }
    },
    PG_TEST_TIMEOUT_MS
  );
});
