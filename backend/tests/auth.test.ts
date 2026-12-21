import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { createApp } from "../src/app.js";
import type { AuthRepository } from "../src/modules/auth/auth.service.js";
import type { UserRole } from "../src/middleware/auth.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = "test-jwt-secret-key-that-is-at-least-32-chars";

interface StoredUser {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  created_at: Date;
}

function createInMemoryAuthRepo(seed: StoredUser[] = []): AuthRepository {
  const users = [...seed];
  return {
    async findByEmail(email) {
      return users.find((u) => u.email === email) ?? null;
    },
    async createFan({ email, name, passwordHash }) {
      const user: StoredUser = {
        id: crypto.randomUUID(),
        email,
        name,
        password_hash: passwordHash,
        role: "fan",
        created_at: new Date(),
      };
      users.push(user);
      return user;
    },
  };
}

describe("Auth API contract & RBAC", () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    const adminHash = await bcrypt.hash("AdminPass123!", 4);
    const repo = createInMemoryAuthRepo([
      {
        id: crypto.randomUUID(),
        email: "admin@krikbuzz.local",
        name: "Match Admin",
        password_hash: adminHash,
        role: "admin",
        created_at: new Date(),
      },
    ]);
    app = createApp({ authRepo: repo });
  });

  it("signs up a new user as fan even if client passes role: admin", async () => {
    const res = await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "StrongPassword123",
      name: "Virat Fan",
      role: "admin",
    });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user.email).toBe("fan@example.com");
    expect(res.body.user.name).toBe("Virat Fan");
    expect(res.body.user.role).toBe("fan");
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it("rejects duplicate email signup with 409", async () => {
    await request(app).post("/api/auth/signup").send({
      email: "dup@example.com",
      password: "StrongPassword123",
      name: "First User",
    });

    const res = await request(app).post("/api/auth/signup").send({
      email: "dup@example.com",
      password: "StrongPassword123",
      name: "Second User",
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("email_exists");
  });

  it("rejects invalid signup payload with 400", async () => {
    const res = await request(app).post("/api/auth/signup").send({
      email: "not-an-email",
      password: "123",
      name: "",
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation_error");
  });

  it("logs in with valid credentials and enforces role checks", async () => {
    const fanSignup = await request(app).post("/api/auth/signup").send({
      email: "player@example.com",
      password: "StrongPassword123",
      name: "Fan User",
    });
    const fanToken = fanSignup.body.token as string;

    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.role).toBe("fan");

    const forbiddenRes = await request(app)
      .get("/api/admin/status")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(forbiddenRes.status).toBe(403);

    const adminLogin = await request(app).post("/api/auth/login").send({
      email: "admin@krikbuzz.local",
      password: "AdminPass123!",
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe("admin");

    const adminOk = await request(app)
      .get("/api/admin/status")
      .set("Authorization", `Bearer ${adminLogin.body.token}`);
    expect(adminOk.status).toBe(200);
    expect(adminOk.body).toEqual({ status: "ok", role: "admin" });
  });

  it("returns generic 401 on wrong password or unknown email", async () => {
    const wrongPass = await request(app).post("/api/auth/login").send({
      email: "admin@krikbuzz.local",
      password: "WrongPassword!",
    });
    const unknownEmail = await request(app).post("/api/auth/login").send({
      email: "missing@example.com",
      password: "WrongPassword!",
    });

    expect(wrongPass.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPass.body.message).toBe(unknownEmail.body.message);
  });

  it("rejects unauthenticated access to protected endpoints", async () => {
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
  });
});
