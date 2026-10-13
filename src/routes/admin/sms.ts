import { Router, Request, Response } from "express"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { getSmsBalance, lookupDlr } from "../../services/sms"

const router = Router()

// GET /api/admin/sms/balance — MobileSasa credit balance (message parts).
router.get("/balance", requireAdmin, requirePermission("settings", "read"), async (_req: Request, res: Response) => {
  try {
    const result = await getSmsBalance()
    if (!result.ok) {
      res.status(502).json({ error: "Could not read SMS balance", code: result.code, message: result.message })
      return
    }
    res.json({ balance: result.balance })
  } catch (error) {
    console.error("[ADMIN/SMS]", "Balance error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/admin/sms/dlr-lookup { messageId } — spot-check one send.
router.post("/dlr-lookup", requireAdmin, requirePermission("settings", "read"), async (req: Request, res: Response) => {
  try {
    const { messageId } = req.body
    if (!messageId || typeof messageId !== "string") {
      res.status(400).json({ error: "messageId is required" })
      return
    }
    const result = await lookupDlr(messageId)
    res.json({ ok: result.ok, code: result.code, status: result.message, messageId })
  } catch (error) {
    console.error("[ADMIN/SMS]", "DLR lookup error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
