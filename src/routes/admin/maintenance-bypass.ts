import { Router, Request, Response } from "express"
import jwt from "jsonwebtoken"
import { config } from "../../config"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { auditLogStore } from "../../lib/audit"
import { JwtPayload } from "../../lib/jwt"

const router = Router()

// Issues a short-lived maintenance preview-bypass token. The token is signed
// with the REFRESH secret (12h expiry) and validated server-side by
// GET /api/site-status (purpose === "maintenance-bypass"). The raw token is
// handed to the admin, who opens it on the main site via /api/bypass — that
// route stores it in the `apl_bypass` cookie without validating.
router.post("/", requireAdmin, requirePermission("settings", "write"), async (req: Request, res: Response) => {
  try {
    const payload = {
      userId: "maintenance-bypass",
      adminId: req.adminId,
      email: req.adminEmail ?? "",
      role: "ADMIN",
      authMethod: "admin",
      purpose: "maintenance-bypass",
    } as unknown as JwtPayload
    const token = jwt.sign(payload, config.jwt.refreshSecret, { expiresIn: "12h" })
    try {
      await auditLogStore.create({
        action: "ISSUE_MAINTENANCE_BYPASS",
        entityType: "MAINTENANCE_BYPASS",
        newData: { adminId: req.adminId, adminEmail: req.adminEmail },
        adminId: req.adminId,
      })
    } catch (auditError) {
      // The token is already issued — an audit-log failure must not surface
      // as an API error (same pattern as admin/feature-flags.ts).
      console.error(
        "[ADMIN/MAINTENANCE-BYPASS]",
        "Audit log failed for ISSUE_MAINTENANCE_BYPASS:",
        auditError instanceof Error ? auditError.message : auditError
      )
    }
    res.json({ token })
  } catch (error) {
    console.error("[ADMIN/MAINTENANCE-BYPASS]", "Issue error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
