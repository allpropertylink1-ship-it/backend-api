import { Router, Request, Response } from "express"
import { config } from "../config"
import { prisma } from "../lib/prisma"
import { verifyDlrSignature } from "../services/sms"
import { verifyWhatsAppSignature } from "../services/whatsapp"
import { markNoLongerAvailable } from "../lib/listing-lifecycle"
import { Prisma } from "@prisma/client"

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
    const status = body.status ?? body.deliveryStatus ?? "?"
    const reference = body.reference ?? body.trackingId ?? undefined
    console.log(
      "[WEBHOOK/DLR]",
      `ref=${reference ?? "?"} status=${status} msisdn=${body.msisdn ?? "?"} cost=${body.cost ?? "?"} sender=${body.sender ?? "?"} via=${check.reason}`,
    )
    // Delivery truth: reconcile the report against the send receipt.
    // At-least-once delivery — update is idempotent on messageId + status.
    if (reference) {
      try {
        const delivered = /deliver/i.test(status)
        await prisma.smsLog.updateMany({
          where: { messageId: reference },
          data: {
            deliveryStatus: status,
            ...(delivered ? { deliveredAt: new Date() } : {}),
            ...(body.cost ? { cost: body.cost } : {}),
          },
        })
      } catch (error) {
        console.error("[WEBHOOK/DLR]", "Failed to persist report:", error instanceof Error ? error.message : error)
      }
    }
    res.json({ received: true })
  } catch (error) {
    console.error("[WEBHOOK/DLR]", "Handler error:", error instanceof Error ? error.message : error)
    res.json({ received: true })
  }
})

// ---- WhatsApp Cloud API webhooks (Meta) ----

// GET: Meta's subscription-verification handshake. Must reply with the raw
// hub.challenge when hub.verify_token matches; anything else → 403.
router.get("/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"]
  const token = req.query["hub.verify_token"]
  const challenge = req.query["hub.challenge"]
  if (mode === "subscribe" && typeof token === "string" && token === config.whatsapp.verifyToken && typeof challenge === "string") {
    res.set("Content-Type", "text/plain").send(challenge)
    return
  }
  res.status(403).end()
})

// POST: delivery/read status pushes. Verify X-Hub-Signature-256 (HMAC-SHA256
// of the RAW body with the app secret), then reconcile the wamid idempotently.
// Respond 200 fast; never 5xx on bad payloads (Meta backs off/retries those).
// Meta POSTs carry no Origin → passes the CSRF middleware (server-to-server).
router.post("/whatsapp", async (req, res) => {
  try {
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}))
    const check = verifyWhatsAppSignature(rawBody, req.headers["x-hub-signature-256"] as string | undefined, config.whatsapp.appSecret)
    if (!check.ok) {
      console.warn("[WEBHOOK/WHATSAPP]", "Rejected status:", check.reason)
      res.status(401).json({ error: "Invalid webhook signature" })
      return
    }

    // Normalize payload shape (single or multiple status objects).
    const body = (req.body ?? {}) as {
      entry?: { changes?: { value?: { statuses?: { id?: string; status?: string; errors?: { code?: number }[] }[] } }[] }[]
    }
    const statuses: { id?: string; status?: string; errors?: { code?: number }[] }[] = []
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const s of change.value?.statuses ?? []) statuses.push(s)
      }
    }

    for (const s of statuses) {
      if (!s.id) continue
      const status = s.status ?? "?"
      const delivered = status === "delivered" || status === "read"
      const failed = status === "failed"
      const error = s.errors?.[0]?.code
      console.log(`[WEBHOOK/WHATSAPP] wamid=${s.id} status=${status}${error ? ` error=${error}` : ""} via=${check.reason}`)
      try {
        await prisma.whatsAppLog.updateMany({
          where: { messageId: s.id },
          data: {
            deliveryStatus: status,
            ...(delivered ? { deliveredAt: new Date() } : {}),
            ...(failed && error ? { error: String(error) } : {}),
          },
        })
      } catch (e) {
        console.error("[WEBHOOK/WHATSAPP]", "Failed to persist status:", e instanceof Error ? e.message : e)
      }
    }
    res.json({ received: true })
  } catch (error) {
    console.error("[WEBHOOK/WHATSAPP]", "Handler error:", error instanceof Error ? error.message : error)
    res.json({ received: true })
  }
})

// ---- Off-platform MLS / external sale webhook ----
//
// POST /api/webhooks/external-sale
// Body: { propertyId or slug, status: "SOLD" | "RENTED", source, externalReference }
// Auth: X-External-Sale-Secret header == EXTERNAL_SALE_WEBHOOK_SECRET
//
// Server-to-server POST carries no Origin, so it passes the CSRF middleware.
// Respond 200 fast and never 5xx on bad payloads (caller may retry).
router.post("/external-sale", async (req: Request, res: Response) => {
  try {
    const secret = config.externalSale.webhookSecret
    if (!secret) {
      console.warn("[WEBHOOK/EXTERNAL-SALE]", "Misconfigured: EXTERNAL_SALE_WEBHOOK_SECRET not set")
      res.status(500).json({ error: "Webhook not configured" })
      return
    }

    const provided = req.headers["x-external-sale-secret"] as string | undefined
    if (!provided || provided !== secret) {
      console.warn("[WEBHOOK/EXTERNAL-SALE]", "Rejected: invalid secret")
      res.status(401).json({ error: "Invalid webhook secret" })
      return
    }

    const { propertyId, slug, status, source, externalReference } = req.body as {
      propertyId?: string
      slug?: string
      status?: string
      source?: string
      externalReference?: string
    }

    if (!status || !["SOLD", "RENTED"].includes(status)) {
      res.status(400).json({ error: "status must be SOLD or RENTED" })
      return
    }
    if (!propertyId && !slug) {
      res.status(400).json({ error: "propertyId or slug is required" })
      return
    }

    let targetId = propertyId
    if (!targetId && slug) {
      const row = await prisma.property.findUnique({
        where: { slug: String(slug) },
        select: { id: true },
      })
      if (!row) {
        res.status(404).json({ error: "Property not found" })
        return
      }
      targetId = row.id
    }

    if (!targetId) {
      res.status(400).json({ error: "Unable to resolve property" })
      return
    }

    // Mark the building no longer available (admin actor — no real user).
    await markNoLongerAvailable({
      propertyId: targetId,
      level: "BUILDING",
      status: status as "SOLD" | "RENTED",
      actor: { userId: null, isAdmin: true },
    })

    // Audit log PROPERTY_STATUS_CHANGE with source for the off-platform sale.
    try {
      await prisma.auditLog.create({
        data: {
          action: "PROPERTY_STATUS_CHANGE",
          entityType: "PROPERTY",
          entityId: targetId,
          newData: {
            status,
            level: "BUILDING",
            source: source ?? null,
            externalReference: externalReference ?? null,
            via: "EXTERNAL_SALE_WEBHOOK",
          } as unknown as Prisma.InputJsonValue,
          ipAddress: req.ip || null,
          userId: null,
        },
      })
    } catch {}

    res.json({ received: true, propertyId: targetId, status })
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Internal server error"
    if (msg.includes("not found")) {
      res.status(404).json({ error: msg })
      return
    }
    if (msg.includes("authorized")) {
      res.status(403).json({ error: msg })
      return
    }
    console.error("[WEBHOOK/EXTERNAL-SALE]", "Handler error:", msg)
    res.json({ received: true })
  }
})

export default router
