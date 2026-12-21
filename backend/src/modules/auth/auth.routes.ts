import { Router } from "express";
import { loginSchema, signupSchema } from "./auth.schema.js";
import { createAuthService, type AuthRepository } from "./auth.service.js";
import { requireAuth } from "../../middleware/auth.js";
import { createSlidingWindowRateLimiter } from "../../middleware/rateLimit.js";
import { HttpError } from "../../middleware/errorHandler.js";

export function createAuthRouter(repo?: AuthRepository): Router {
  const router = Router();
  const authService = createAuthService(repo);

  const authRateLimiter = createSlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
  });

  router.post("/signup", authRateLimiter, async (req, res, next) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "validation_error",
          parsed.error.issues[0]?.message ?? "Invalid signup input"
        );
      }
      const result = await authService.signup(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", authRateLimiter, async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "validation_error",
          parsed.error.issues[0]?.message ?? "Invalid login input"
        );
      }
      const result = await authService.login(parsed.data);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Useful authenticated endpoint to verify JWT & role server-side.
  router.get("/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
