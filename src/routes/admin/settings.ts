import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const DEFAULT_SETTINGS = { platformName: "All Property Link", platformUrl: "https://allpropertylink.com", contactEmail: "info@allpropertylink.com", fromName: "All Property Link", fromEmail: "noreply@allpropertylink.com", replyTo: "info@allpropertylink.com", businessNumber: "+254 700 000 000", responseTime: "1hour" }

const router = Router()

router.get("/", requireAdmin, requirePermission("settings", "read"), async (_req: Request, res: Response) => {
  try {
    const auditLog = await prisma.auditLog.findFirst({ where: { action: "UPDATE_SETTINGS" }, orderBy: { createdAt: "desc" }, select: { newData: true } })
    res.json({ settings: (auditLog?.newData as Record<string, string>) || DEFAULT_SETTINGS })
  } catch (error) {
    console.error("[ADMIN/SETTINGS]", "Settings get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", requireAdmin, requirePermission("settings", "write"), async (req: Request, res: Response) => {
  try {
    await prisma.auditLog.create({ data: { action: "UPDATE_SETTINGS", entityType: "SETTINGS", newData: { ...req.body, adminId: req.adminId, adminEmail: req.adminEmail } } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SETTINGS]", "Settings save error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
