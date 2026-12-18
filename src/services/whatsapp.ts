import crypto from "crypto"
import { config } from "../config"
import { normalizeE164 } from "../lib/phone"
import { prisma } from "../lib/prisma"

/**
 * Meta WhatsApp Cloud API — business-initiated TEMPLATE messages only.
 * Free-text is only allowed inside the 24h customer-service window after an
 * inbound user message; we never rely on that for alerts. Templates must be
 * pre-approved in the Meta dashboard; sends fail closed when the template
 * name is not in the whitelist below.
 */

const GRAPH_BASE = "https://graph.facebook.com"

// Approved template names → shape of their `components`. Keeping this
// explicit so a template change requires a deliberate PR (and Meta approval).
const TEMPLATES = {
  apl_new_listing_match: { bodyParams: 4, urlButton: true, lang: "en" },
  apl_price_drop: { bodyParams: 3, urlButton: true, lang: "en" },
  apl_check_listing: { bodyParams: 3, urlButton: true, lang: "en" },
  apl_listing_sold: { bodyParams: 3, urlButton: true, lang: "en" },
  apl_inactive_purge_warning: { bodyParams: 2, urlButton: true, lang: "en" },
  apl_listing_view_milestone: { bodyParams: 2, urlButton: true, lang: "en" },
  apl_listing_saved: { bodyParams: 3, urlButton: true, lang: "en" },
  apl_listing_shared_meta: { bodyParams: 1, urlButton: true, lang: "en" },
  apl_listing_update_reminder: { bodyParams: 1, urlButton: true, lang: "en" },

} as const

export type WhatsappTemplateName = keyof typeof TEMPLATES

export interface WhatsAppResult {
  ok: boolean
  /** Meta error code, or "OK" / "NO_TOKEN" / "NO_TEMPLATE" / "NETWORK" / "BAD_RESPONSE". */
  code: string
  message: string
  /** wamid — kept for delivery-report reconciliation. */
  messageId?: string
}

/** Best-effort delivery-truth persistence. Never throws, never blocks. */
async function persistWhatsAppLog(entry: {
  waId: string
  templateName: string
  parameters: Record<string, unknown>
  purpose?: string
  userId?: string
  ok: boolean
  code: string
  providerMessage?: string
  messageId?: string
}): Promise<void> {
  try {
    await prisma.whatsAppLog.create({
      data: { ...entry, parameters: entry.parameters as unknown as never },
    })
  } catch (error) {
    console.error("[WHATSAPP]", "Failed to persist whatsapp log:", error instanceof Error ? error.message : error)
  }
}

function templateMessageBody(name: WhatsappTemplateName, body: (string | number)[]): { type: "text"; text: string }[] {
  return body.map((b) => ({ type: "text", text: String(b) }))
}

function buildComponents(name: WhatsappTemplateName, params: { body: (string | number)[]; url?: string; buttons?: { text: string; url: string }[] }): unknown[] {
  const meta = TEMPLATES[name]
  const components: unknown[] = []
  const textParams = templateMessageBody(name, params.body.slice(0, meta.bodyParams))
  if (textParams.length > 0) {
    components.push({ type: "body", parameters: textParams })
  }
  // URL-button template: supports multiple URL buttons (for check-in: Yes/No)
  if (meta.urlButton) {
    const urls = params.buttons && params.buttons.length > 0
      ? params.buttons
      : params.url
        ? [{ text: "Open", url: params.url }]
        : []
    for (let i = 0; i < urls.length && i < 2; i++) {
      components.push({
        type: "button",
        sub_type: "url",
        index: String(i),
        parameters: [{ type: "text", text: urls[i].url }],
      })
    }
  }
  return components
}

/**
 * Send one template message. The per-user daily cap is enforced by the
 * CALLER via lib/alert-channel.ts before invoking this (send is treated as
 * an already-budgeted, paid action). Returns a rich result for logging.
 */
export async function sendWhatsApp(
  to: string,
  templateName: WhatsappTemplateName,
  params: { body: (string | number)[]; url?: string; buttons?: { text: string; url: string }[] },
  opts?: { purpose?: string; userId?: string },
): Promise<WhatsAppResult> {
  const waId = normalizeE164(to)
  if (!waId) {
    await persistWhatsAppLog({ waId: to, templateName, parameters: { params }, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "BAD_NUMBER", providerMessage: `Unparseable E.164: ${to}` })
    return { ok: false, code: "BAD_NUMBER", message: "Unparseable recipient number" }
  }
  if (!(templateName in TEMPLATES)) {
    await persistWhatsAppLog({ waId, templateName, parameters: { params }, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "NO_TEMPLATE", providerMessage: `Template not in whitelist: ${templateName}` })
    return { ok: false, code: "NO_TEMPLATE", message: "Template not approved" }
  }

  const { token, phoneNumberId } = config.whatsapp
  if (!token || !phoneNumberId) {
    console.error("[WHATSAPP] WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID not configured — skipping")
    await persistWhatsAppLog({ waId, templateName, parameters: { params }, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "NO_TOKEN", providerMessage: "WHATSAPP_TOKEN not configured" })
    return { ok: false, code: "NO_TOKEN", message: "WHATSAPP_TOKEN not configured" }
  }

  const url = `${GRAPH_BASE}/${config.whatsapp.apiVersion}/${phoneNumberId}/messages`
  const body = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: waId,
    type: "template",
    template: {
      name: templateName,
      language: { code: TEMPLATES[templateName].lang },
      components: buildComponents(templateName, params),
    },
  }

  try {
    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    const text = await res.text()
    let data: Record<string, unknown>
    try {
      data = JSON.parse(text)
    } catch {
      console.error("[WHATSAPP]", "Non-JSON response:", res.status, text)
      await persistWhatsAppLog({ waId, templateName, parameters: { params }, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "BAD_RESPONSE", providerMessage: `Non-JSON response (HTTP ${res.status})` })
      return { ok: false, code: "BAD_RESPONSE", message: `Non-JSON response (HTTP ${res.status})` }
    }

    // Meta envelope: HTTP 200 with `messages[0].id` = wamid. Errors arrive as
    // `error { code, message }`, sometimes with HTTP 401/404/429 or a 200-ish
    // status — inspect the payload, not just the status code.
    const error = data?.error as { code?: number; message?: string } | undefined
    const msgId = (data?.messages as { id?: string }[] | undefined)?.[0]?.id
    if (!error && msgId) {
      console.log("[WHATSAPP]", "Sent template:", templateName, "wamid:", msgId, "to:", waId)
      await persistWhatsAppLog({ waId, templateName, parameters: { params }, purpose: opts?.purpose, userId: opts?.userId, ok: true, code: "OK", providerMessage: "Sent", messageId: msgId })
      return { ok: true, code: "OK", message: "Sent", messageId: msgId }
    }

    const code = String(error?.code ?? res.status)
    const msg = error?.message ?? text
    console.error("[WHATSAPP]", "Rejected send:", code, msg)
    await persistWhatsAppLog({ waId, templateName, parameters: { params }, purpose: opts?.purpose, userId: opts?.userId, ok: false, code, providerMessage: msg })
    return { ok: false, code, message: msg }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[WHATSAPP]", "Failed to send:", message)
    await persistWhatsAppLog({ waId, templateName, parameters: { params }, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "NETWORK", providerMessage: message })
    return { ok: false, code: "NETWORK", message }
  }
}

/**
 * Verify a Meta webhook POST: `X-Hub-Signature-256` is `sha256=<hex>` of the
 * RAW body with the app secret. rawBody must be the exact bytes received —
 * pass req.rawBody stashed by the express.json verify hook (app.ts).
 */
export function verifyWhatsAppSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string,
): { ok: boolean; reason: string } {
  if (!appSecret) return { ok: false, reason: "WHATSAPP_APP_SECRET not configured" }
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return { ok: false, reason: "missing or malformed signature" }
  const expected = crypto.createHmac("sha256", appSecret).update(typeof rawBody === "string" ? rawBody : rawBody).digest("hex")
  const provided = signatureHeader.slice("sha256=".length)
  try {
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided))) return { ok: true, reason: "hmac match" }
  } catch {
    return { ok: false, reason: "signature length mismatch" }
  }
  return { ok: false, reason: "hmac mismatch" }
}
/** Log label for free-form service texts (no Meta template). */
export const SERVICE_TEXT = "SERVICE_TEXT" as const

/**
 * The path part of a URL, ready for a Meta dynamic URL button.
 */
export function buttonPath(fullUrl: string): string {
  let rest = fullUrl
  try {
    const parsed = new URL(fullUrl)
    rest = `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    // Not an absolute URL � fall through and treat it as a path.
  }
  return rest
    .replace(/^https?:\/\//, "")
    .replace(/^\/+/, "")
    .replace(/ /g, "%20")
}

/**
 * Send one free-form text reply. Allowed only inside the 24-hour customer
 * service window (the user messaged us first). No template, no Meta approval.
 */
export async function sendWhatsAppText(
  to: string,
  text: string,
  opts?: { purpose?: string; userId?: string },
): Promise<WhatsAppResult> {
  const waId = normalizeE164(to)
  const parameters = { text }
  if (!waId) {
    await persistWhatsAppLog({ waId: to, templateName: SERVICE_TEXT, parameters, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "BAD_NUMBER", providerMessage: `Unparseable E.164: ${to}` })
    return { ok: false, code: "BAD_NUMBER", message: "Unparseable recipient number" }
  }

  const { token, phoneNumberId } = config.whatsapp
  if (!token || !phoneNumberId) {
    console.error("[WHATSAPP] WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID not configured � skipping text")
    await persistWhatsAppLog({ waId: to, templateName: SERVICE_TEXT, parameters, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "NO_TOKEN", providerMessage: "WHATSAPP_TOKEN not configured" })
    return { ok: false, code: "NO_TOKEN", message: "WHATSAPP_TOKEN not configured" }
  }

  const url = `${GRAPH_BASE}/${config.whatsapp.apiVersion}/${phoneNumberId}/messages`
  const body = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: waId,
    type: "text",
    text: { preview_url: false, body: text.slice(0, 4096) },
  }

  try {
    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    const raw = await res.text()
    let data: Record<string, unknown>
    try {
      data = JSON.parse(raw)
    } catch {
      console.error("[WHATSAPP]", "Non-JSON text response:", res.status, raw)
      await persistWhatsAppLog({ waId: to, templateName: SERVICE_TEXT, parameters, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "BAD_RESPONSE", providerMessage: `Non-JSON response (HTTP ${res.status})` })
      return { ok: false, code: "BAD_RESPONSE", message: `Non-JSON response (HTTP ${res.status})` }
    }

    const error = data?.error as { code?: number; message?: string } | undefined
    const msgId = (data?.messages as { id?: string }[] | undefined)?.[0]?.id
    if (!error && msgId) {
      console.log("[WHATSAPP]", "Sent service text, wamid:", msgId, "to:", waId)
      await persistWhatsAppLog({ waId: to, templateName: SERVICE_TEXT, parameters, purpose: opts?.purpose, userId: opts?.userId, ok: true, code: "OK", providerMessage: "Sent", messageId: msgId })
      return { ok: true, code: "OK", message: "Sent", messageId: msgId }
    }

    const code = String(error?.code ?? res.status)
    const msg = error?.message ?? raw
    console.error("[WHATSAPP]", "Rejected text:", code, msg)
    await persistWhatsAppLog({ waId: to, templateName: SERVICE_TEXT, parameters, purpose: opts?.purpose, userId: opts?.userId, ok: false, code, providerMessage: msg })
    return { ok: false, code, message: msg }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[WHATSAPP]", "Failed to send text:", message)
    await persistWhatsAppLog({ waId: to, templateName: SERVICE_TEXT, parameters, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "NETWORK", providerMessage: message })
    return { ok: false, code: "NETWORK", message }
  }
}

