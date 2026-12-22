import { z } from "zod";
import dotenv from "dotenv";

// Load .env from repo root or backend directory during local dev.
dotenv.config();
dotenv.config({ path: "../.env" });

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CORS_ORIGIN: z.string().optional().default(""),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
    JWT_EXPIRES_IN: z.string().min(1).default("24h"),
    ADMIN_EMAIL: z.string().email().optional().or(z.literal("")),
    ADMIN_PASSWORD: z.string().min(8).optional().or(z.literal("")),
    ADMIN_NAME: z.string().min(1).default("Match Admin"),
    DEMO_FAN_EMAIL: z.string().email().optional().or(z.literal("")),
    DEMO_FAN_PASSWORD: z.string().min(8).optional().or(z.literal("")),
    DEMO_FAN_NAME: z.string().min(1).default("Demo Fan"),
    SIM_INTERVAL_MS: z.coerce.number().int().min(250).max(60000).default(2000),
    GROQ_API_KEY: z.string().optional().default(""),
    GROQ_MODEL: z.string().optional().default(""),
    OPENROUTER_API_KEY: z.string().optional().default(""),
    OPENROUTER_MODEL: z.string().optional().default(""),
    AI_PRIMARY_PROVIDER: z.enum(["groq", "openrouter"]).default("groq"),
    AI_FALLBACK_PROVIDER: z.enum(["groq", "openrouter"]).default("openrouter"),
    AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
    AI_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(1),
  })
  .superRefine((val, ctx) => {
    // Enforce stronger JWT secret in production.
    if (val.NODE_ENV === "production" && val.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_SECRET"],
        message: "JWT_SECRET must be at least 32 characters in production",
      });
    }
    if ((val.ADMIN_EMAIL && !val.ADMIN_PASSWORD) || (!val.ADMIN_EMAIL && val.ADMIN_PASSWORD)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ADMIN_EMAIL"],
        message: "Both ADMIN_EMAIL and ADMIN_PASSWORD must be provided together",
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}
