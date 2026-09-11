import { Request, Response, NextFunction } from "express"
import { verifyAccessToken, JwtPayload } from "../lib/jwt"
import { prisma } from "../lib/prisma"

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload
    }
  }
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.access_token
  if (!token) {
    res.status(401).json({ error: "Authentication required" })
    return
  }

  try {
    const payload = verifyAccessToken(token)
    req.user = payload
    // Suspended / banned / deleted accounts lose API access even with a
    // still-valid token. Rep + admin tokens are exempt here: rep standing is
    // enforced via resolveAplAgentId, admins via requireAdmin.
    if (payload.authMethod !== "agent" && payload.authMethod !== "admin") {
      const row = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: { accountStatus: true, deletedAt: true },
      })
      if (!row || row.deletedAt || row.accountStatus !== "ACTIVE") {
        res.status(401).json({ error: "Account is not active" })
        return
      }
    }
    next()
  } catch {
    res.status(401).json({ error: "Invalid or expired token" })
  }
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
