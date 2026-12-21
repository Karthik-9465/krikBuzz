import type { Request, Response, NextFunction } from "express";

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyFn?: (req: Request) => string;
}

/**
 * Simple in-memory sliding-window rate limiter for Phase 1 auth endpoints.
 * Keeps timestamps per key inside the rolling window.
 */
export function createSlidingWindowRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = options.keyFn
      ? options.keyFn(req)
      : req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const cutoff = now - options.windowMs;

    const existing = buckets.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= options.maxRequests) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + options.windowMs - now) / 1000)
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: "rate_limited",
        message: "Too many requests. Please try again later.",
      });
      return;
    }

    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}
