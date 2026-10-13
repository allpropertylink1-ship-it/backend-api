import { Router, Request, Response } from "express"
import { config } from "../config"
import { verifyDlrSignature } from "../services/sms"

const router = Router()

interface DlrPayload {
  status?: string
  deliveryStatus?: string
  reference?: string
  trackingId?: string
  msisdn?: string
  cost?: string
  sender?: string
  deliveryTime?: string
}

// POST /api/webhooks/mobilesasa-dlr — MobileSasa delivery-report push.
// Register the URL once in the portal. At-least-once delivery: dedupe on
// reference + status. Respond 200 fast; never 5xx on bad payloads (provider
// retries those). CSRF passes: server-to-server POSTs carry no Origin.
router.post("/mobilesasa-dlr", async (req: Request, res: Response) => {
  try {
    const secret = config.sms.mobilesasa.webhookSecret
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body ?? {})
    const check = verifyDlrSignature(
      rawBody,
      req.headers["x-mobilesasa-signature"] as string | undefined,
      req.headers["x-mobilesasa-secret"] as string | undefined,
      secret,
    )
    if (!check.ok) {
      console.warn("[WEBHOOK/DLR]", "Rejected report:", check.reason)
      res.status(401).json({ error: "Invalid webhook signature" })
      return
    }

    const body = (req.body ?? {}) as DlrPayload
    console.log(
      "[WEBHOOK/DLR]",
      `ref=${body.reference ?? "?"} status=${body.status ?? body.deliveryStatus ?? "?"} msisdn=${body.msisdn ?? "?"} cost=${body.cost ?? "?"} sender=${body.sender ?? "?"} via=${check.reason}`,
    )
    res.json({ received: true })
  } catch (error) {
    console.error("[WEBHOOK/DLR]", "Handler error:", error instanceof Error ? error.message : error)
    res.json({ received: true })
  }
})

export default router
