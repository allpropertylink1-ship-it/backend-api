import { Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma"

export async function resolveAplAgentId(req: any, res: Response, next: NextFunction) {
  try {
    if (!req.user?.aplAgentId) {
      return res.status(400).json({ error: "Not linked to an APL representative" })
    }
    const agent = await prisma.aplAgent.findUnique({
      where: { id: req.user.aplAgentId },
      select: { status: true, mustChangePassword: true },
    })
    if (!agent) {
      return res.status(403).json({ error: "APL representative account not found" })
    }
    if (agent.status !== "ACTIVE") {
      return res.status(403).json({ error: "APL representative account is not active" })
    }
    // First-login password change is enforced server-side: only the
    // password-change endpoints themselves are reachable until done.
    if (agent.mustChangePassword && req.path !== "/first-password-change" && req.path !== "/change-password") {
      return res.status(403).json({ error: "Password change required", mustChangePassword: true })
    }
    next()
  } catch (error) {
    console.error("[AGENT-MIDDLEWARE]", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal error" })
  }
}
