import { prisma } from "./prisma"

/**
 * Per-user DAILY budget for paid outbound alert channels (SMS via MobileSasa,
 * WhatsApp via Meta Cloud API). WhatsApp is billed per business-initiated
 * CONVERSATION (24h window), SMS per message — both must be throttled.
 *
 * "Day" = Africa/Nairobi wall calendar day (UTC+3, no DST), matching the date
 * bucketing used by the admin dashboard (routes/admin/dashboard.ts) so the
 * 00:00–02:59 EAT window isn't misattributed to the previous UTC day.
 */

export const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000

// Budgets per channel per user per Nairobi day.
export const DAILY_ALERT_CAP: Record<"SMS" | "WHATSAPP", number> = {
  SMS: 2,
  WHATSAPP: 2,
}

// Hard ceiling per channel per single listing event (dedupe + fan-out guard
// for hot listings; matcher is overridden in the same request otherwise).
export const FANOUT_CAP = {
  SMS: 20,
  WHATSAPP: 20,
  EMAIL: 100,
} as const

// Log rows with these purposes count against the daily budget.
export const ALERT_PURPOSES = ["SAVED_SEARCH_ALERT", "PRICE_DROP_ALERT"] as const
export type AlertPurpose = (typeof ALERT_PURPOSES)[number]

export function nairobiDayStartUtc(now = new Date()): Date {
  const nairobiToday = new Date(now.getTime() + NAIROBI_OFFSET_MS).toISOString().slice(0, 10)
  return new Date(Date.parse(`${nairobiToday}T00:00:00Z`) - NAIROBI_OFFSET_MS)
}

/**
 * Count successful alert-channel sends for a user since the current Nairobi
 * day started. Channel contract:
 *  - "WHATSAPP" → whatsapp_logs (ok = true)
 *  - "SMS"      → sms_logs (ok = true)
 * Returns the number used so far today.
 */
export async function alertBudgetUsed(userId: string, channel: "SMS" | "WHATSAPP"): Promise<number> {
  const since = nairobiDayStartUtc()
  try {
    if (channel === "WHATSAPP") {
      return prisma.whatsAppLog.count({
        where: { userId, ok: true, purpose: { in: [...ALERT_PURPOSES] }, createdAt: { gte: since } },
      })
    }
    return prisma.smsLog.count({
      where: { userId, ok: true, purpose: { in: [...ALERT_PURPOSES] }, createdAt: { gte: since } },
    })
  } catch {
    // Fail open on a counting hiccup: a broken budget must never silently
    // block an alert the user asked for.
    return 0
  }
}

export async function isUnderAlertCap(userId: string, channel: "SMS" | "WHATSAPP"): Promise<boolean> {
  const used = await alertBudgetUsed(userId, channel)
  return used < DAILY_ALERT_CAP[channel]
}