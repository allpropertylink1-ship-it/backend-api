import { Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma"

export async function resolveAplAgentId(req: any, res: Response, next: NextFunction) {
  try {
    if (!req.user?.aplAgentId) {
      return res.status(400).json({ error: "Not linked to an APL representative" })
    }
    next()
  } catch { res.status(500).json({ error: "Internal error" }) }
}
