import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { DEFAULT_SETTINGS } from "./admin/settings"

const router = Router()

// Public site-status read. No auth — consumed by frontends (incl. middleware)
// to decide whether to show the maintenance page. Responds with ONLY the
// maintenance fields; never exposes other platform settings.
router.get("/", async (_req: Request, res: Response) => {
  try {
    const row = await prisma.platformSettings.findUnique({ where: { id: "singleton" } })
    const merged = { ...DEFAULT_SETTINGS, ...((row?.settings as Record<string, unknown>) || {}) }
    res.set("Cache-Control", "public, max-age=30")
    res.json({
      maintenanceMode: merged.maintenanceMode === true,
      maintenanceTitle: String(merged.maintenanceTitle ?? DEFAULT_SETTINGS.maintenanceTitle),
      maintenanceMessage: String(merged.maintenanceMessage ?? DEFAULT_SETTINGS.maintenanceMessage),
    })
  } catch (error) {
    console.error("[SITE-STATUS]", "Status read error:", error instanceof Error ? error.message : error)
    // Fail OPEN: never block the site on a status-read failure.
    res.set("Cache-Control", "public, max-age=30")
    res.json({
      maintenanceMode: false,
      maintenanceTitle: DEFAULT_SETTINGS.maintenanceTitle,
      maintenanceMessage: DEFAULT_SETTINGS.maintenanceMessage,
    })
  }
})

export default router
