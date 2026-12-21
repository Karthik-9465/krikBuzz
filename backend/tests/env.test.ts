import { describe, it, expect } from "vitest";
import { parseEnv } from "../src/config/env.js";

const baseEnv = {
  NODE_ENV: "development",
  PORT: "3000",
  DATABASE_URL: "postgresql://user:pass@localhost:5432/krikbuzz",
  JWT_SECRET: "a-very-secure-test-secret-value-123456",
};

describe("parseEnv", () => {
  it("parses valid development environment with defaults", () => {
    const env = parseEnv(baseEnv);
    expect(env.PORT).toBe(3000);
    expect(env.SIM_INTERVAL_MS).toBe(2000);
    expect(env.JWT_EXPIRES_IN).toBe("24h");
  });

  it("rejects missing DATABASE_URL", () => {
    expect(() => parseEnv({ ...baseEnv, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
  });

  it("enforces 32+ char JWT_SECRET in production", () => {
    expect(() =>
      parseEnv({
        ...baseEnv,
        NODE_ENV: "production",
        JWT_SECRET: "short-secret-16ch",
      })
    ).toThrow(/32 characters/);
  });

  it("rejects ADMIN_EMAIL without ADMIN_PASSWORD", () => {
    expect(() =>
      parseEnv({
        ...baseEnv,
        ADMIN_EMAIL: "admin@krikbuzz.local",
      })
    ).toThrow(/ADMIN_PASSWORD/);
  });
});
