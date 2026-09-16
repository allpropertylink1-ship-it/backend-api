import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { verifyRefreshToken } from "../lib/jwt"
import { DEFAULT_SETTINGS } from "./admin/settings"

const router = Router()

// Public site-status read. No auth — consumed by frontends (incl. middleware)
// to decide whether to show the maintenance page. Responds with ONLY the
// maintenance fields plus `preview`; never exposes other platform settings.
//
// Preview bypass: a JWT signed with the REFRESH secret carrying
// purpose === "maintenance-bypass" (issued via
// POST /api/admin/maintenance-bypass) is accepted from the `apl_bypass`
// cookie or the `?bypass=` query param. Invalid/expired tokens simply yield
// preview: false — validation failures never block the response.
router.get("/", async (req: Request, res: Response) => {
  try {
    const row = await prisma.platformSettings.findUnique({ where: { id: "singleton" } })
    const merged = { ...DEFAULT_SETTINGS, ...((row?.settings as Record<string, unknown>) || {}) }
    const q = req.query.bypass
    const queryToken = Array.isArray(q) ? q[0] : typeof q === "string" ? q : undefined
    const rawToken = req.cookies?.["apl_bypass"] ?? queryToken
    let preview = false
    if (typeof rawToken === "string" && rawToken.length > 0) {
      try {
        const payload = verifyRefreshToken(rawToken) as unknown as { purpose?: unknown }
        preview = payload.purpose === "maintenance-bypass"
      } catch {
        preview = false
      }
    }
    res.set("Cache-Control", "public, max-age=30")
    res.json({
      maintenanceMode: merged.maintenanceMode === true,
      maintenanceTitle: String(merged.maintenanceTitle ?? DEFAULT_SETTINGS.maintenanceTitle),
      maintenanceMessage: String(merged.maintenanceMessage ?? DEFAULT_SETTINGS.maintenanceMessage),
      preview,
    })
  } catch (error) {
    console.error("[SITE-STATUS]", "Status read error:", error instanceof Error ? error.message : error)
    // Fail OPEN: never block the site on a status-read failure.
    res.set("Cache-Control", "public, max-age=30")
    res.json({
      maintenanceMode: false,
      maintenanceTitle: DEFAULT_SETTINGS.maintenanceTitle,
      maintenanceMessage: DEFAULT_SETTINGS.maintenanceMessage,
      preview: false,
    })
  }
})

export default router
