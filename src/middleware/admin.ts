import { Request, Response, NextFunction } from "express"
import { Permissions } from "../lib/permissions"
import { verifyAccessToken } from "../lib/jwt"

declare global {
  namespace Express {
    interface Request {
      adminId?: string
      adminEmail?: string
      adminRole?: string
      adminPermissions?: Permissions
    }
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.access_token
  if (!token) {
    res.status(401).json({ error: "Authentication required" })
    return
  }

  try {
    const payload = verifyAccessToken(token)
    if (payload.authMethod !== "admin" || !payload.adminId) {
      res.status(403).json({ error: "Admin access required" })
      return
    }
    req.adminId = payload.adminId
    req.adminEmail = payload.email
    req.adminRole = payload.role
    req.adminPermissions = payload.permissions as Permissions | undefined
    next()
  } catch {
    res.status(401).json({ error: "Invalid or expired token" })
  }
}