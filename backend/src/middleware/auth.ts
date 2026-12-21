import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { getEnv } from "../config/env.js";

export type UserRole = "fan" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

export function signAuthToken(user: AuthUser): string {
  const env = getEnv();
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"] }
  );
}

export function verifyAuthToken(token: string): AuthUser {
  const env = getEnv();
  const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  if (!decoded?.sub || !decoded?.email || !decoded?.role) {
    throw new Error("Invalid token payload");
  }
  return {
    id: decoded.sub,
    email: decoded.email,
    name: decoded.name,
    role: decoded.role,
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({
      error: "unauthorized",
      message: "Authentication required",
    });
    return;
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({
      error: "unauthorized",
      message: "Authentication required",
    });
    return;
  }

  try {
    req.user = verifyAuthToken(token);
    next();
  } catch {
    res.status(401).json({
      error: "unauthorized",
      message: "Invalid or expired token",
    });
  }
}

export function requireRole(role: UserRole) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        error: "unauthorized",
        message: "Authentication required",
      });
      return;
    }
    if (req.user.role !== role) {
      res.status(403).json({
        error: "forbidden",
        message: "Insufficient permissions",
      });
      return;
    }
    next();
  };
}
