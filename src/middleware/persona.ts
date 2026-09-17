import { Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma"

// Rejects APL Representative tokens on user-only endpoints.
// Rep identity is authMethod === "agent" (+ aplAgentId); their staff surface
// lives under /api/agent/* and /api/claims/*, never under /api/user/*.
export function rejectRep(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.authMethod === "agent") {
    res.status(403).json({ error: "APL Representatives cannot use this endpoint" })
    return
  }
  next()
}

// Requires the caller's user row to hold at least one of the given userTypes.
// Used to keep CUSTOMERs (and unrelated types) off listing/service creation.
export function requireUserTypes(...types: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    try {
      const row = await prisma.user.findUnique({
        where: { id: req.user.userId },
        select: { userTypes: true },
      })
      const held = (row?.userTypes ?? []) as string[]
      if (held.length === 0) {
        res.status(403).json({ error: "Please complete identity verification and choose your account type first.", code: "TYPE_REQUIRED" })
        return
      }
      if (!types.some((t) => held.includes(t))) {
        res.status(403).json({ error: "Your account type cannot perform this action" })
        return
      }
      next()
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
}
