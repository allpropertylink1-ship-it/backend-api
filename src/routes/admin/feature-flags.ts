import { Router, Request, Response } from "express"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { featureFlagStore, validateFlagKey, validateAllowList } from "../../lib/feature-flags"
import { auditLogStore } from "../../lib/audit"

const router = Router()

router.get("/", requireAdmin, requirePermission("settings", "read"), async (_req: Request, res: Response) => {
  try {
    const flags = await featureFlagStore.list()
    res.json({ data: flags })
  } catch (error) {
    console.error("[ADMIN/FEATURE-FLAGS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", requireAdmin, requirePermission("settings", "write"), async (req: Request, res: Response) => {
  try {
    const { key, enabled, allowList, description } = req.body ?? {}

    const keyError = validateFlagKey(key)
    if (keyError) {
      res.status(400).json({ error: keyError })
      return
    }
    if (enabled !== undefined && typeof enabled !== "boolean") {
      res.status(400).json({ error: "enabled must be a boolean" })
      return
    }
    const { list, error: listError } = validateAllowList(allowList)
    if (listError) {
      res.status(400).json({ error: listError })
      return
    }
    if (description !== undefined && typeof description !== "string") {
      res.status(400).json({ error: "description must be a string" })
      return
    }

    const normalized = {
      key: (key as string).trim(),
      enabled: enabled ?? false,
      allowList: list,
      description: description ?? null,
    }

    await featureFlagStore.upsert(normalized)
    try {
      await auditLogStore.create({
        action: "UPDATE_FEATURE_FLAG",
        entityType: "FEATURE_FLAG",
        entityId: normalized.key,
        newData: { ...normalized, adminEmail: req.adminEmail },
        adminId: req.adminId,
      })
    } catch (auditError) {
      // The flag write succeeded — an audit-log failure must not surface as an
      // API error (that confused the UI into showing a phantom failure).
      console.error(
        "[ADMIN/FEATURE-FLAGS]",
        "Audit log failed for UPDATE_FEATURE_FLAG:",
        auditError instanceof Error ? auditError.message : auditError
      )
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/FEATURE-FLAGS]", "Upsert error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:key", requireAdmin, requirePermission("settings", "write"), async (req: Request, res: Response) => {
  try {
    const keyError = validateFlagKey(req.params.key)
    if (keyError) {
      res.status(400).json({ error: keyError })
      return
    }
    const key = req.params.key as string
    try {
      await featureFlagStore.remove(key)
    } catch (error) {
      if ((error as { code?: string })?.code === "P2025") {
        res.status(404).json({ error: "Feature flag not found" })
        return
      }
      throw error
    }
    try {
      await auditLogStore.create({
        action: "DELETE_FEATURE_FLAG",
        entityType: "FEATURE_FLAG",
        entityId: key,
        newData: { key, adminEmail: req.adminEmail },
        adminId: req.adminId,
      })
    } catch (auditError) {
      console.error(
        "[ADMIN/FEATURE-FLAGS]",
        "Audit log failed for DELETE_FEATURE_FLAG:",
        auditError instanceof Error ? auditError.message : auditError
      )
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/FEATURE-FLAGS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
