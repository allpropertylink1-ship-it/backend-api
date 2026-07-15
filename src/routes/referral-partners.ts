import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"

const router = Router()

router.post("/lookup", async (req: Request, res: Response) => {
  try {
    const { partnerCode } = req.body
    if (!partnerCode || typeof partnerCode !== "string") {
      res.status(400).json({ error: "partnerCode is required" }); return
    }
    const agent = await prisma.referralPartner.findUnique({
      where: { partnerCode: partnerCode.trim().toUpperCase() },
      select: { id: true, fullName: true, phone: true, status: true },
    })
    if (!agent) {
      res.status(404).json({ error: "Invalid partner code. Please check and try again." }); return
    }
    if (agent.status !== "ACTIVE") {
      res.status(403).json({ error: "This representative is currently inactive" }); return
    }
    res.json({ agent })
  } catch (error) {
    console.error("[REFERRAL-PARTNERS]", "Lookup error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
