import { config } from "../config"
import { normalizeKenyanPhone } from "../lib/phone"

const ZETTATEL_URL = "https://portal.zettatel.com/SMSApi/send"

/**
 * Single SMS entry point for the whole backend (OTP codes only).
 * Dispatches to the configured provider (SMS_PROVIDER=mobilesasa|zettatel|
 * africastalking, default zettatel). Returns true only when the provider
 * confirms acceptance.
 */
export async function sendSms(to: string, message: string): Promise<boolean> {
  const provider = (config.sms?.provider || "zettatel").toLowerCase()
  if (provider === "mobilesasa") return sendViaMobileSasa(to, message)
  if (provider === "africastalking") return sendViaAfricasTalking(to, message)
  return sendViaZettatel(to, message)
}

const MOBILESASA_URL = "https://api.mobilesasa.com/v1/send/message"

async function sendViaMobileSasa(to: string, message: string): Promise<boolean> {
  try {
    const { apiToken, senderId } = config.sms.mobilesasa
    if (!apiToken) {
      console.warn("[SMS] MOBILESASA_TOKEN not configured — skipping SMS")
      return false
    }

    // Shared fallback until our own sender ID is approved. senderID is
    // case-sensitive and the account must own it — unapproved names are
    // rejected with 0422, so never invent one here.
    const senderID = (senderId || "").trim() || "MOBILESASA"

    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(MOBILESASA_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${apiToken}`,
      },
      body: JSON.stringify({ senderID, phone: to, message }),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    const text = await res.text()
    let data: Record<string, unknown>
    try {
      data = JSON.parse(text)
    } catch {
      console.error("[SMS]", "MobileSasa non-JSON response:", res.status, text)
      return false
    }

    // 0200 = accepted/queued (NOT delivered — confirm via delivery reports).
    // Notable non-200s inside a 200 envelope: 0422 validation, 0402 no
    // balance, 0409 duplicate (same sender+text+number once/day).
    if (data?.status === true && String(data?.responseCode) === "0200") {
      console.log("[SMS]", "Sent via MobileSasa, messageId:", data?.messageId, "to:", to)
      return true
    }

    console.error("[SMS]", "MobileSasa rejected send:", data?.responseCode, data?.message ?? text)
    return false
  } catch (error) {
    console.error("[SMS]", "Failed to send SMS:", error instanceof Error ? error.message : error)
    return false
  }
}

async function sendViaZettatel(to: string, message: string): Promise<boolean> {
  try {
    const { apiKey, senderId } = config.sms.zettatel
    if (!apiKey || !senderId) {
      console.warn("[SMS] ZETTATEL_API_KEY or ZETTATEL_SENDER_ID not configured — skipping SMS")
      return false
    }

    // Zettatel wants the country code without a leading "+".
    const normalized = normalizeKenyanPhone(to)
    const mobile = (normalized ?? to).replace(/[^\d]/g, "")

    const formData = new URLSearchParams({
      sendMethod: "quick",
      mobile,
      msg: message,
      senderid: senderId,
      msgType: "text",
      duplicatecheck: "true",
      output: "json",
    })

    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(ZETTATEL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        apikey: apiKey,
      },
      body: formData.toString(),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    const text = await res.text()
    console.log("[SMS_DEBUG] Zettatel response:", res.status, text)

    if (!res.ok) {
      console.error("[SMS]", "Zettatel HTTP error:", res.status, text)
      return false
    }

    let data: Record<string, unknown>
    try {
      data = JSON.parse(text)
    } catch {
      console.error("[SMS]", "Zettatel non-JSON response:", text)
      return false
    }

    if (data?.status === "success" || String(data?.statusCode) === "200") {
      console.log("[SMS]", "Sent via Zettatel, txn:", data?.transactionId, "to:", to)
      return true
    }

    console.error("[SMS]", "Zettatel rejected send:", data?.reason || text)
    return false
  } catch (error) {
    console.error("[SMS]", "Failed to send SMS:", error instanceof Error ? error.message : error)
    return false
  }
}

async function sendViaAfricasTalking(to: string, message: string): Promise<boolean> {
  try {
    const { apiKey, username } = config.africastalking
    if (!apiKey || !username) {
      console.warn("[SMS] AT_API_KEY or AT_USERNAME not configured — skipping SMS")
      return false
    }

    const isSandbox = username === "sandbox"
    const baseUrl = isSandbox ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com"

    const formData = new URLSearchParams({
      username,
      to,
      message,
    })
    // Sandbox rejects unregistered alphanumeric senders — omit `from` there
    // and let Africa's Talking assign its default test sender.
    // Same for live without an approved Sender ID: omit `from` and AT
    // falls back to its shared shortcode. Only send `from` when
    // AT_SENDER_ID is an approved sender for the destination network.
    const senderId = (config.africastalking.from || "").trim()
    if (!isSandbox && senderId) {
      formData.append("from", senderId)
    }

    const controller = new AbortController()
    const t = setTimeout(() => controller.abort(), 8000)
    const res = await fetch(`${baseUrl}/version1/messaging`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        // Without this, AT answers in XML and every send looks like a failure.
        Accept: "application/json",
        apiKey,
      },
      body: formData.toString(),
      signal: controller.signal,
    }).finally(() => clearTimeout(t))

    const text = await res.text()
    console.log("[SMS_DEBUG] AT response:", res.status, text)

    if (!res.ok) {
      console.error("[SMS]", "Africa's Talking error:", res.status, text)
      return false
    }

    if (text.includes("UserInBlacklist")) {
      console.error("[SMS]", "Phone number is blacklisted:", to)
      return false
    }

    const responseData = JSON.parse(text)
    const smsData = responseData?.SMSMessageData
    const messageParts = smsData?.Message || ""

    if (messageParts.includes("Sent to 0/")) {
      console.error("[SMS]", "SMS not delivered:", messageParts)
      return false
    }

    const cost = smsData?.Recipients?.[0]?.cost || "unknown"
    console.log("[SMS]", "Sent via AT, cost:", cost, "to:", to)
    return true
  } catch (error) {
    console.error("[SMS]", "Failed to send SMS:", error instanceof Error ? error.message : error)
    return false
  }
}
