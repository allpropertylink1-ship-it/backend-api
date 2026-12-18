import crypto from "crypto"
import { prisma } from "./prisma"
import { config } from "../config"
import { normalizeE164 } from "./phone"
import { sendWhatsAppText, SERVICE_TEXT } from "../services/whatsapp"

/**
 * WhatsApp relay — free service replies.
 *
 * Meta only allows free-form text inside a 24-hour customer service window,
 * and that window opens when the USER sends a message. So instead of paying
 * for a template, the app/email shows a wa.me link with pre-filled text. When
 * the member taps Send, the webhook replies with the same details as plain
 * text. The first 1,000 service messages per month, per business number, are
 * free. After that Meta charges per message.
 *
 * The reply is not free because it copies the email. It is free because the
 * window is open.
 */

export type RelayPurpose = "LISTING_SAVED"

export interface ListingSavedRelayPayload {
  ownerFirstName: string
  customerFirstName: string
  customerLastName: string
  listingTitle: string
  customerUrl: string
}

const RELAY_PREFIX = "APL1"
const RELAY_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** Meta's customer service window. */
export const WINDOW_MS = 24 * 60 * 60 * 1000

/** 1,000 free service messages per month, per business number. */
export const FREE_SERVICE_MESSAGES_PER_MONTH = 1000

/** Random, unguessable, URL-safe token. */
export function newRelayToken(): string {
  return `${RELAY_PREFIX}-${crypto.randomBytes(9).toString("base64url")}`
}

/**
 * Pull the relay reference out of a user message. The member may type more
 * text around it, so we search the whole message. Returns null when absent.
 */
export function relayTokenFromText(text: string): string | null {
  if (typeof text !== "string") return null
  const match = /\bAPL1-([A-Za-z0-9_-]{8,32})\b/.exec(text)
  return match ? match[1] : null
}

/** Build a wa.me link for the business number. Null when not configured. */
export function buildRelayUrl(messageText: string): string | null {
  const number = normalizeE164(config.whatsapp.businessNumber)
  if (!number) return null
  return `https://wa.me/${number}?text=${encodeURIComponent(messageText)}`
}

/** The text the member sends. It carries the reference token. */
export function listingSavedRelayText(listingTitle: string, token: string): string {
  return `Hi All Property Link, please send me the details of the person who saved my listing "${listingTitle}". Ref: ${token}`
}

/**
 * Reply body for a relay token. Pure on purpose: easy to test, no DB.
 * Returns null for an unknown purpose.
 */
export function buildRelayReply(purpose: string, payload: unknown): string | null {
  if (purpose === "LISTING_SAVED") {
    const p = (payload ?? {}) as Partial<ListingSavedRelayPayload>
    if (!p.customerFirstName || !p.listingTitle) return null
    const owner = p.ownerFirstName ? `Hi ${p.ownerFirstName}.` : "Hi."
    return [
      owner,
      "",
      `${p.customerFirstName} ${p.customerLastName ?? ""}`.trim() + ` saved your listing "${p.listingTitle}".`,
      "",
      "Open their details here:",
      p.customerUrl ?? `${config.frontendUrl}/dashboard/listings`,
      "",
      "Reach out and ask what they are looking for. You may have it.",
    ].join("\n")
  }
  return null
}

/** Message sent when the link is unknown, used, or expired. */
export function expiredRelayReply(): string {
  return [
    "Sorry, that link has expired or was already used.",
    "",
    `Open your dashboard: ${config.frontendUrl}/dashboard/listings`,
    "",
    "You can also reply HELP for support.",
  ].join("\n")
}

/**
 * Create a single-use relay link for the saved-listing notification.
 * Returns null when the business number or the token cannot be stored.
 */
export async function createListingSavedRelay(params: {
  userId: string
  ownerFirstName?: string | null
  customerFirstName: string
  customerLastName: string
  listingTitle: string
  customerUrl: string
}): Promise<string | null> {
  try {
    const token = newRelayToken()
    const payload: ListingSavedRelayPayload = {
      ownerFirstName: params.ownerFirstName ?? "",
      customerFirstName: params.customerFirstName,
      customerLastName: params.customerLastName,
      listingTitle: params.listingTitle,
      customerUrl: params.customerUrl,
    }
    const url = buildRelayUrl(listingSavedRelayText(params.listingTitle, token))
    if (!url) return null

    await prisma.whatsAppRelayToken.create({
      data: {
        token,
        userId: params.userId,
        purpose: "LISTING_SAVED" satisfies RelayPurpose,
        payload: payload as unknown as never,
        expiresAt: new Date(Date.now() + RELAY_TTL_MS),
      },
    })
    return url
  } catch (error) {
    console.error("[WHATSAPP-RELAY]", "create link failed:", error instanceof Error ? error.message : error)
    return null
  }
}

/** Store the time of the user's last message. Never throws. */
export async function recordInbound(waId: string, userId?: string | null): Promise<void> {
  try {
    const normalized = normalizeE164(waId) ?? waId
    await prisma.whatsAppWindow.upsert({
      where: { waId: normalized },
      update: { lastInboundAt: new Date(), ...(userId ? { userId } : {}) },
      create: { waId: normalized, lastInboundAt: new Date(), userId: userId ?? null },
    })
  } catch (error) {
    console.error("[WHATSAPP-RELAY]", "record inbound failed:", error instanceof Error ? error.message : error)
  }
}

/** True when the user messaged us in the last 24 hours. */
export async function isWindowOpen(waId: string): Promise<boolean> {
  try {
    const normalized = normalizeE164(waId) ?? waId
    const row = await prisma.whatsAppWindow.findUnique({ where: { waId: normalized } })
    if (!row) return false
    return Date.now() - row.lastInboundAt.getTime() < WINDOW_MS
  } catch {
    return false
  }
}

/** Log a warning when the monthly free tier is used up. Never throws. */
async function warnWhenFreeTierUsed(): Promise<void> {
  try {
    const monthStart = new Date()
    monthStart.setDate(1)
    monthStart.setHours(0, 0, 0, 0)
    const sent = await prisma.whatsAppLog.count({
      where: { templateName: SERVICE_TEXT, ok: true, createdAt: { gte: monthStart } },
    })
    if (sent > FREE_SERVICE_MESSAGES_PER_MONTH) {
      console.warn(
        "[WHATSAPP-RELAY]",
        `Free tier used: ${sent} service texts this month. Meta now charges per message.`,
      )
    }
  } catch {
    // Counting is diagnostics only.
  }
}

/**
 * Handle one inbound WhatsApp message. Saves the window, then answers a relay
 * reference with a plain-text reply. Never throws: Meta must get a 200.
 */
export async function handleInboundWhatsApp(input: {
  waId: string
  text: string
  userId?: string | null
}): Promise<void> {
  const { waId, text } = input
  if (!waId) return
  await recordInbound(waId, input.userId)

  const token = relayTokenFromText(text)
  if (!token) return

  try {
    const row = await prisma.whatsAppRelayToken.findUnique({ where: { token } })
    if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) {
      await sendWhatsAppText(waId, expiredRelayReply(), { purpose: "RELAY_EXPIRED", userId: row?.userId })
      await warnWhenFreeTierUsed()
      return
    }

    // Mark used first: one tap, one reply.
    const claimed = await prisma.whatsAppRelayToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    })
    if (claimed.count === 0) {
      await sendWhatsAppText(waId, expiredRelayReply(), { purpose: "RELAY_EXPIRED", userId: row.userId })
      await warnWhenFreeTierUsed()
      return
    }

    const reply = buildRelayReply(row.purpose, row.payload)
    const body = reply ?? expiredRelayReply()
    await sendWhatsAppText(waId, body, { purpose: row.purpose, userId: row.userId })
    console.log("[WHATSAPP-RELAY]", `replied purpose=${row.purpose} token=${token.slice(0, 8)}…`)
    await warnWhenFreeTierUsed()
  } catch (error) {
    console.error("[WHATSAPP-RELAY]", "reply failed:", error instanceof Error ? error.message : error)
  }
}
