import { Request, Response, NextFunction } from "express"
import { PermissionSection, Permissions, hasPermission } from "../lib/permissions"

export function requirePermission(section: PermissionSection, action: "read" | "write" = "read") {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.adminRole === "SUPER_ADMIN") {
      next()
      return
    }
    const perms = req.adminPermissions as Permissions | undefined
    if (!perms || !hasPermission(perms, section, action)) {
      res.status(403).json({ error: `No ${action} access to ${section}` })
      return
    }
    next()
  }
}
