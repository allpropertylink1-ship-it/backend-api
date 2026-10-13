import crypto from "crypto"
import { config } from "../config"
import { normalizeKenyanPhone } from "../lib/phone"
import { prisma } from "../lib/prisma"

const MOBILESASA_URL = "https://api.mobilesasa.com/v1/send/message"
const MOBILESASA_BALANCE_URL = "https://api.mobilesasa.com/v1/get-balance/"
const MOBILESASA_DLR_URL = "https://api.mobilesasa.com/v1/dlr"

/**
 * MobileSasa is the ONLY SMS provider (OTP codes + transactional sends).
 * Response codes (docs.mobilesasa.com/responses): 0200 accepted, 0401 bad
 * token, 0402 no balance, 0403 token lacks scope, 0404 unknown resource,
 * 0409 duplicate (same sender+text+number once/day), 0422 validation.
 */
export interface SmsResult {
  ok: boolean
  /** MobileSasa responseCode ("0200", "0402", …) or "NO_TOKEN" / "NETWORK". */
  code: string
  /** Human-readable provider message (for server logs, not clients). */
  message: string
  /** Keep for delivery-report reconciliation (POST /v1/dlr, DLR webhooks). */
  messageId?: string
}

/**
 * Best-effort delivery-truth persistence. Never throws, never blocks the
 * send result — a DB failure must not mask a successful provider send.
 */
async function persistSmsLog(entry: {
  phone: string; message: string; senderId: string; purpose?: string; userId?: string;
  ok: boolean; code: string; providerMessage: string; messageId?: string;
}): Promise<void> {
  try {
    await prisma.smsLog.create({ data: entry })
  } catch (error) {
    console.error("[SMS]", "Failed to persist sms log:", error instanceof Error ? error.message : error)
  }
}

/**
 * Single SMS entry point for the whole backend. Returns a rich result so
 * callers can map provider failures to the right HTTP status (e.g. 0402 no
 * balance → 503, not a misleading "try again").
 */
export async function sendSms(to: string, message: string, opts?: { purpose?: string; userId?: string }): Promise<SmsResult> {
  try {
    const { apiToken, senderId } = config.sms.mobilesasa
    if (!apiToken) {
      console.error("[SMS] MOBILESASA_TOKEN not configured — skipping SMS")
      await persistSmsLog({ phone: to, message, senderId: "MOBILESASA", purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "NO_TOKEN", providerMessage: "MOBILESASA_TOKEN not configured" })
      return { ok: false, code: "NO_TOKEN", message: "MOBILESASA_TOKEN not configured" }
    }

    // Shared fallback until our own sender ID is approved. senderID is
    // case-sensitive and the account must own it — unapproved names are
    // rejected with 0422, so never invent one here.
    const senderID = (senderId || "").trim() || "MOBILESASA"

    // Docs accept 07…/2547…/+2547…; normalize to 2547… (digits-only).
    const normalized = normalizeKenyanPhone(to)
    const phone = (normalized ?? to).replace(/[^\d]/g, "")

    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(MOBILESASA_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${apiToken}`,
      },
      body: JSON.stringify({ senderID, phone, message }),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    const text = await res.text()
    let data: Record<string, unknown>
    try {
      data = JSON.parse(text)
    } catch {
      console.error("[SMS]", "MobileSasa non-JSON response:", res.status, text)
      await persistSmsLog({ phone, message, senderId: senderID, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "BAD_RESPONSE", providerMessage: `Non-JSON response (HTTP ${res.status})` })
      return { ok: false, code: "BAD_RESPONSE", message: `Non-JSON response (HTTP ${res.status})` }
    }

    const code = String(data?.responseCode ?? "")
    const providerMsg = String(data?.message ?? text)
    // 0200 = accepted/queued (NOT delivered — confirm via delivery reports).
    // Notable non-200s inside a 200 envelope: 0422 validation, 0402 no
    // balance, 0409 duplicate (same sender+text+number once/day).
    if (data?.status === true && code === "0200") {
      const messageId = typeof data?.messageId === "string" ? data.messageId : undefined
      console.log("[SMS]", "Sent via MobileSasa, messageId:", messageId, "to:", phone)
      await persistSmsLog({ phone, message, senderId: senderID, purpose: opts?.purpose, userId: opts?.userId, ok: true, code, providerMessage: providerMsg, messageId })
      return { ok: true, code, message: providerMsg, messageId }
    }

    console.error("[SMS]", "MobileSasa rejected send:", code, providerMsg)
    await persistSmsLog({ phone, message, senderId: senderID, purpose: opts?.purpose, userId: opts?.userId, ok: false, code: code || "REJECTED", providerMessage: providerMsg })
    return { ok: false, code: code || "REJECTED", message: providerMsg }
  } catch (error) {
    // Per docs: a timeout does NOT mean the message failed — it may already
    // be queued. Callers must NOT blind-retry sends on NETWORK failures.
    const message = error instanceof Error ? error.message : String(error)
    console.error("[SMS]", "Failed to send SMS:", message)
    await persistSmsLog({ phone: to, message, senderId: "MOBILESASA", purpose: opts?.purpose, userId: opts?.userId, ok: false, code: "NETWORK", providerMessage: message })
    return { ok: false, code: "NETWORK", message }
  }
}

/**
 * Map a failed SmsResult to the HTTP status + client-safe error the auth
 * routes should return. Provider internals stay in server logs.
 */
export function smsErrorResponse(result: SmsResult): { status: number; error: string } {
  if (result.code === "0402") {
    return { status: 503, error: "SMS service is temporarily unavailable. Please try again in a few minutes or use email instead." }
  }
  if (result.code === "0409") {
    return { status: 429, error: "A code was just sent to this number. Please wait a moment and use the latest code." }
  }
  return { status: 500, error: "Failed to send SMS verification code. Please try again or use email instead." }
}

export interface SmsBalance {
  ok: boolean
  balance?: number
  code: string
  message: string
}

/** SMS credit balance in message parts (docs.mobilesasa.com/sms/balance). */
export async function getSmsBalance(): Promise<SmsBalance> {
  try {
    const { apiToken } = config.sms.mobilesasa
    if (!apiToken) {
      return { ok: false, code: "NO_TOKEN", message: "MOBILESASA_TOKEN not configured" }
    }
    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(MOBILESASA_BALANCE_URL, {
      headers: { Accept: "application/json", Authorization: `Bearer ${apiToken}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(t))
    const data = (await res.json()) as Record<string, unknown>
    if (data?.status === true && String(data?.responseCode) === "0200" && typeof data?.balance === "number") {
      return { ok: true, balance: data.balance, code: "0200", message: String(data?.message ?? "OK") }
    }
    return { ok: false, code: String(data?.responseCode ?? "REJECTED"), message: String(data?.message ?? "Balance check failed") }
  } catch (error) {
    return { ok: false, code: "NETWORK", message: error instanceof Error ? error.message : String(error) }
  }
}

/** Spot-check one send: POST /v1/dlr { messageId } → harmonised status. */
export async function lookupDlr(messageId: string): Promise<SmsResult> {
  try {
    const { apiToken } = config.sms.mobilesasa
    if (!apiToken) {
      return { ok: false, code: "NO_TOKEN", message: "MOBILESASA_TOKEN not configured" }
    }
    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(MOBILESASA_DLR_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${apiToken}`,
      },
      body: JSON.stringify({ messageId }),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))
    const data = (await res.json()) as Record<string, unknown>
    const code = String(data?.responseCode ?? "")
    if (data?.status === true && code === "0200") {
      return { ok: true, code, message: String(data?.message ?? "OK"), messageId }
    }
    return { ok: false, code: code || "REJECTED", message: String(data?.message ?? "DLR lookup failed") }
  } catch (error) {
    return { ok: false, code: "NETWORK", message: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Verify a MobileSasa webhook (DLR push, inbound SMS): X-MobileSasa-Secret
 * equality first, then HMAC-SHA256("<t>.<raw body>") vs v1 in
 * X-MobileSasa-Signature with a 5-minute replay window
 * (docs.mobilesasa.com/webhooks/security). rawBody must be the exact bytes
 * received — pass req.rawBody stashed by the express.json verify hook.
 */
export function verifyDlrSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secretHeader: string | undefined,
  secret: string,
  nowMs = Date.now(),
): { ok: boolean; reason: string } {
  if (!secret) return { ok: false, reason: "webhook secret not configured" }
  if (secretHeader && secretHeader !== secret) return { ok: false, reason: "secret mismatch" }
  if (!signatureHeader) {
    // Secret equality alone is sufficient over HTTPS per docs.
    if (secretHeader === secret) return { ok: true, reason: "secret match" }
    return { ok: false, reason: "missing signature" }
  }
  const parts = Object.fromEntries(signatureHeader.split(",").map((p) => {
    const i = p.indexOf("=")
    return i === -1 ? [p, ""] : [p.slice(0, i), p.slice(i + 1)]
  }))
  if (!parts.t || !parts.v1) return { ok: false, reason: "malformed signature" }
  if (Math.abs(nowMs / 1000 - Number(parts.t)) > 300) return { ok: false, reason: "stale timestamp" }
  const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8")
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${body}`).digest("hex")
  try {
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1))) {
      return { ok: true, reason: "hmac match" }
    }
  } catch {
    return { ok: false, reason: "signature length mismatch" }
  }
  return { ok: false, reason: "hmac mismatch" }
}
