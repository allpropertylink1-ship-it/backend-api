import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const VALID_TYPES = ["OWNER", "AGENT", "BNB", "SERVICE_PROVIDER", "FUNDI"] as const

const router = Router()

router.get("/", requireAdmin, requirePermission("settings", "read"), async (_req: Request, res: Response) => {
  try {
    const rates = await prisma.commissionRate.findMany({ orderBy: { claimType: "asc" } })
    const byType: Record<string, { id: string; amount: number; active: boolean }> = {}
    for (const r of rates) {
      byType[r.claimType] = { id: r.id, amount: Number(r.amount), active: r.active }
    }
    res.json({ rates, byType })
  } catch (error) {
    console.error("[ADMIN/COMMISSION-RATES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:claimType", requireAdmin, requirePermission("settings", "write"), async (req: Request, res: Response) => {
  try {
    const claimType = String(req.params.claimType).toUpperCase()
    if (!VALID_TYPES.includes(claimType as any)) {
      res.status(400).json({ error: "Invalid claim type" }); return
    }
    const { amount, active } = req.body
    if (amount !== undefined && (typeof amount !== "number" || amount <= 0)) {
      res.status(400).json({ error: "amount must be a positive number" }); return
    }

    const rate = await prisma.commissionRate.upsert({
      where: { claimType },
      update: {
        ...(amount !== undefined ? { amount } : {}),
        ...(active !== undefined ? { active } : {}),
      },
      create: { claimType, amount: amount ?? 0, active: active ?? true },
    })

    res.json({ rate: { id: rate.id, claimType: rate.claimType, amount: Number(rate.amount), active: rate.active } })
  } catch (error) {
    console.error("[ADMIN/COMMISSION-RATES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
