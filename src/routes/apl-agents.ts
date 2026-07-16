import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"

const router = Router()

router.post("/lookup", async (req: Request, res: Response) => {
  try {
    const { agentCode } = req.body
    if (!agentCode || typeof agentCode !== "string") {
      res.status(400).json({ error: "agentCode is required" }); return
    }
    const agent = await prisma.aplAgent.findUnique({
      where: { agentCode: agentCode.trim().toUpperCase() },
      select: { id: true, fullName: true, phone: true, status: true },
    })
    if (!agent) {
      res.status(404).json({ error: "Invalid APL Representative code. Please check and try again." }); return
    }
    if (agent.status !== "ACTIVE") {
      res.status(403).json({ error: "This representative is currently inactive" }); return
    }
    res.json({ agent })
  } catch (error) {
    console.error("[APL-AGENTS]", "Lookup error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
