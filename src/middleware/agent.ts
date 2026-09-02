import { Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma"

export async function resolveAplAgentId(req: any, res: Response, next: NextFunction) {
  try {
    if (!req.user?.aplAgentId) {
      return res.status(400).json({ error: "Not linked to an APL representative" })
    }
    const agent = await prisma.aplAgent.findUnique({
      where: { id: req.user.aplAgentId },
      select: { status: true },
    })
    if (!agent) {
      return res.status(403).json({ error: "APL representative account not found" })
    }
    if (agent.status !== "ACTIVE") {
      return res.status(403).json({ error: "APL representative account is not active" })
    }
    next()
  } catch (error) {
    console.error("[AGENT-MIDDLEWARE]", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal error" })
  }
}

export function blockAgentFromUserRoutes(req: Request, res: Response, next: NextFunction) {
  if (req.user?.authMethod === "agent") {
    return res.status(403).json({ error: "APL Representatives cannot access this resource" })
  }
  next()
}

export function requireAgent(req: Request, res: Response, next: NextFunction) {
  if (req.user?.authMethod !== "agent") {
    return res.status(403).json({ error: "APL Representatives only" })
  }
  next()
}