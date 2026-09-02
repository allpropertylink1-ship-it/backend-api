import { Request, Response, NextFunction } from "express"
import { verifyAccessToken, JwtPayload } from "../lib/jwt"

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload
    }
  }
}

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.access_token
  if (!token) {
    res.status(401).json({ error: "Authentication required" })
    return
  }

  try {
    const payload = verifyAccessToken(token)
    req.user = payload
    next()
  } catch {
    res.status(401).json({ error: "Invalid or expired token" })
  }
}

// Optional authentication - populates req.user if token exists, but doesn't require it
export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.access_token
  if (!token) {
    next()
    return
  }
  try {
    const payload = verifyAccessToken(token)
    req.user = payload
  } catch {}
  next()
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: "Insufficient permissions" })
      return
    }
    next()
  }
}
