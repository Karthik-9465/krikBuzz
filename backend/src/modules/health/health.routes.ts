import { Router } from "express";

export const healthRouter = Router();

/**
 * Required competition contract: GET /api/health -> { "status": "ok" }
 */
healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok" });
});
