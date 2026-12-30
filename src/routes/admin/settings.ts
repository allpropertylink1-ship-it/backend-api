import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { normalizeNotificationPolicy } from "../../lib/notification-policy"

export const DEFAULT_SETTINGS = { autoShareMetaOnApproval: false, aiDraftModel: "", platformName: "All Property Link", platformUrl: "https://allpropertylink.com", contactEmail: "info@allpropertylink.com", fromName: "All Property Link", fromEmail: "noreply@allpropertylink.com", replyTo: "info@allpropertylink.com", businessNumber: "+254 700 000 000", responseTime: "1hour", maintenanceMode: false, maintenanceTitle: "We'll be back shortly", maintenanceMessage: "Our site is currently undergoing scheduled maintenance. Thank you for your patience and understanding." }

const router = Router()

router.get("/", requireAdmin, requirePermission("settings", "read"), async (_req: Request, res: Response) => {
  try {
    const settings = await prisma.platformSettings.findUnique({ where: { id: "singleton" } })
    res.json({ settings: (settings?.settings as Record<string, string>) || DEFAULT_SETTINGS })
  } catch (error) {
    console.error("[ADMIN/SETTINGS]", "Settings get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

async function saveSettings(req: Request, res: Response) {
  try {
    const body = { ...req.body } as Record<string, unknown>
    // The notification channel policy is a nested matrix — sanitize it so
    // only known categories/channels/booleans persist (never committed junk).
    if (body.notificationPolicy !== undefined) {
      body.notificationPolicy = normalizeNotificationPolicy(body.notificationPolicy) as unknown
    }
    const merged = { ...DEFAULT_SETTINGS, ...body }
    await prisma.platformSettings.upsert({
      where: { id: "singleton" },
      update: { settings: merged },
      create: { id: "singleton", settings: merged },
    })
    await prisma.auditLog.create({
      data: {
        action: "UPDATE_SETTINGS",
        entityType: "SETTINGS",
        newData: { ...req.body, adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SETTINGS]", "Settings save error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
}

// PATCH (documented) + PUT (admin panel api.put) share one handler.
router.patch("/", requireAdmin, requirePermission("settings", "write"), saveSettings)
router.put("/", requireAdmin, requirePermission("settings", "write"), saveSettings)

export default router