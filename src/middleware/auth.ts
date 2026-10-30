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

  let payload: JwtPayload
  try {
    payload = verifyAccessToken(token)
  } catch {
    res.status(401).json({ error: "Invalid or expired token" })
    return
  }
  req.user = payload
  // Suspended / banned accounts lose API access even with a still-valid
  // token. DELETED accounts are deliberately let through here so a soft-
  // deleted user can reach POST /api/user/reactivate within the 30-day
  // window; the reactivate handler enforces the DELETED + 30-day check.
  // Rep + admin tokens are exempt here: rep standing is enforced via
  // resolveAplAgentId, admins via requireAdmin.
  // A database outage must NOT invalidate sessions: lookup failures are a
  // 500 (fail closed, session intact), never a 401.
  if (payload.authMethod !== "agent" && payload.authMethod !== "admin") {
    try {
      const row = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: { accountStatus: true, deletedAt: true },
      })
      if (!row || (row.accountStatus !== "ACTIVE" && row.accountStatus !== "DELETED")) {
        res.status(403).json({ error: "Account is not active. Please contact support.", code: "ACCOUNT_INACTIVE" })
        return
      }
    } catch {
      res.status(500).json({ error: "Internal server error" })
      return
    }
  }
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
