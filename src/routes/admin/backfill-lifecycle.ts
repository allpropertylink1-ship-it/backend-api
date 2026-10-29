import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

/**
 * POST /api/admin/backfill-lifecycle
 * One-time maintenance: backfill soldAt for existing non-AVAILABLE properties
 * and seed lifecyclePolicy defaults in PlatformSettings.
 * Admin-only, idempotent.
 */
router.post(
  "/",
  requireAdmin,
  requirePermission("settings", "write"),
  async (_req: Request, res: Response) => {
    try {
      // 1. Backfill soldAt for existing SOLD/RENTED properties missing it.
      const nonAvailableProps = await prisma.property.findMany({
        where: {
          status: { not: "AVAILABLE" },
          soldAt: null,
        },
        select: { id: true, status: true, updatedAt: true, title: true },
      })

      for (const prop of nonAvailableProps) {
        await prisma.property.update({
          where: { id: prop.id },
          data: { soldAt: prop.updatedAt },
        })
      }

      // 2. Seed lifecyclePolicy defaults (idempotent merge).
      const settings = await prisma.platformSettings.findUnique({
        where: { id: "singleton" },
      })
      const currentSettings = (settings?.settings as Record<string, unknown>) || {}
      const lifecyclePolicy = {
        checkDays: [30, 75, 120],
        escalationAfterUnconfirmedChecks: 3,
        archiveRetentionDays: 60,
        inactiveRetentionDays: 30,
        binRetentionDays: 3,
      }
      await prisma.platformSettings.upsert({
        where: { id: "singleton" },
        create: { id: "singleton", settings: { ...currentSettings, lifecyclePolicy } },
        update: { settings: { ...currentSettings, lifecyclePolicy } },
      })

      await prisma.auditLog.create({
        data: {
          action: "ADMIN_BACKFILL_LIFECYCLE",
          entityType: "SYSTEM",
          entityId: "backfill-lifecycle",
          newData: {
            propertiesBackfilled: nonAvailableProps.length,
            propertyIds: nonAvailableProps.map((p) => p.id),
            lifecyclePolicy,
          } as unknown as Parameters<typeof prisma.auditLog.create>[0]["data"]["newData"],
        },
      })

      res.json({
        success: true,
        propertiesBackfilled: nonAvailableProps.length,
        lifecyclePolicy,
      })
    } catch (error) {
      console.error("[ADMIN/BACKFILL-LIFECYCLE]", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

export default router
