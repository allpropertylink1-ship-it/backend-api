import { prisma } from "./prisma"
import { getNotificationPolicy, resolveChannelDecision, resolveUserCategory, NOTIFICATION_CHANNELS, type NotificationChannel } from "./notification-policy"

/**
 * Per-user notification preferences — the user-owned layer UNDER the admin
 * MASTER channel policy.
 *
 *  - `users.notificationPrefs` Json? gives the model semantics; null is treated
 *    as all-on (no migration, zero behavior change on deploy).
 *  - In-app (bell) notifications are ALWAYS delivered and never gated here.
 *  - This layer only gates OUTBOUND paid channels (email/SMS/WhatsApp).
 *  - Final paid-send decision = adminMatrix(category, channel) AND
 *    user.channels[channel] AND user.events[group] AND per-feature toggle.
 */

export type OutboundChannel = NotificationChannel

export const OUTBOUND_CHANNELS: OutboundChannel[] = [...NOTIFICATION_CHANNELS]

export type NotificationEventGroup =
  | "PRICE_DROP"
  | "SAVED_SEARCH_MATCH"
  | "PROPERTY_REQUESTS"
  | "LISTING_LIFECYCLE"
  | "KYC_VERDICT"
  | "REVIEWS"
  | "SYSTEM"

export const EVENT_GROUPS: NotificationEventGroup[] = [
  "PRICE_DROP",
  "SAVED_SEARCH_MATCH",
  "PROPERTY_REQUESTS",
  "LISTING_LIFECYCLE",
  "KYC_VERDICT",
  "REVIEWS",
  "SYSTEM",
]

export interface NotificationPrefs {
  channels: Record<OutboundChannel, boolean>
  events: Record<NotificationEventGroup, boolean>
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  channels: { email: true, sms: true, whatsapp: true },
  events: {
    PRICE_DROP: true,
    SAVED_SEARCH_MATCH: true,
    PROPERTY_REQUESTS: true,
    LISTING_LIFECYCLE: true,
    KYC_VERDICT: true,
    REVIEWS: true,
    SYSTEM: true,
  },
}

/** Map a NotificationType (DB enum) onto the user-facing event group. */
export function notificationEventGroup(type: string): NotificationEventGroup {
  switch (type) {
    case "BLOG_POST_PUBLISHED": return "SYSTEM"
    case "PRICE_DROP": return "PRICE_DROP"
    case "SAVED_SEARCH_MATCH": return "SAVED_SEARCH_MATCH"
    case "REQUEST_MATCH":
    case "REQUEST_RESPONSE":
    case "REQUEST_MESSAGE":
      return "PROPERTY_REQUESTS"
    case "LISTING_APPROVED":
    case "LISTING_REJECTED":
    case "LISTING_EXPIRING":
    case "SERVICE_APPROVED":
    case "SERVICE_REJECTED":
      return "LISTING_LIFECYCLE"
    case "KYC_VERIFIED":
    case "KYC_REJECTED":
      return "KYC_VERDICT"
    case "NEW_REVIEW": return "REVIEWS"
    default: return "SYSTEM"
  }
}

/**
 * Pure: overlay any stored prefs object over the all-on defaults, stripping
 * unknown keys and coercing every cell to a boolean.
 */
export function normalizeNotificationPrefs(input: unknown): NotificationPrefs {
  const out: NotificationPrefs = {
    channels: { email: true, sms: true, whatsapp: true },
    events: {
      PRICE_DROP: true,
      SAVED_SEARCH_MATCH: true,
      PROPERTY_REQUESTS: true,
      LISTING_LIFECYCLE: true,
      KYC_VERDICT: true,
      REVIEWS: true,
      SYSTEM: true,
    },
  }
  if (typeof input !== "object" || input === null) return out
  const raw = input as Record<string, unknown>

  const ch = raw.channels
  if (typeof ch === "object" && ch !== null) {
    const channelObj = ch as Record<string, unknown>
    for (const c of NOTIFICATION_CHANNELS) {
      if (typeof channelObj[c] === "boolean") out.channels[c] = channelObj[c]
    }
  }

  const ev = raw.events
  if (typeof ev === "object" && ev !== null) {
    const eventObj = ev as Record<string, unknown>
    for (const g of EVENT_GROUPS) {
      if (typeof eventObj[g] === "boolean") out.events[g] = eventObj[g]
    }
  }
  return out
}

/** Pure: does this user's prefs allow this channel for this event group? */
export function notificationsUserAllows(
  prefs: NotificationPrefs,
  group: NotificationEventGroup,
  channel: OutboundChannel,
): boolean {
  if (!NOTIFICATION_CHANNELS.includes(channel)) return true
  return !!prefs?.channels?.[channel] && !!prefs?.events?.[group]
}

export async function getUserNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  try {
    const row = await prisma.user.findUnique({
      where: { id: userId },
      select: { notificationPrefs: true },
    })
    return normalizeNotificationPrefs(row?.notificationPrefs ?? null)
  } catch {
    // Fail-OPEN on a prefs read error: never block alerts on a settings hiccup.
    return DEFAULT_NOTIFICATION_PREFS
  }
}

export interface PaidSendContext {
  user: { primaryUserType?: string | null; userTypes?: string[] | null }
  group: NotificationEventGroup
  channel: OutboundChannel
}

/**
 * THE member-facing paid-send gate. Layers the admin MASTER policy over this
 * user's own preferences. Callers must ALSO apply their per-feature toggle
 * (e.g. SavedSearch.notifyEmail) and daily caps — this only answers "is the
 * user+channel+event combination allowed at all?".
 *
 * Email follows the admin policy's fail-OPEN rule; SMS/WhatsApp fail-CLOSED.
 */
export async function shouldDeliverPaid(opts: { userId: string } & PaidSendContext): Promise<boolean> {
  const adminPolicy = await getNotificationPolicy()
  const category = resolveUserCategory(opts.user.primaryUserType, opts.user.userTypes)
  const adminAllows = resolveChannelDecision(adminPolicy, category, opts.channel)
  if (!adminAllows) return false
  const prefs = await getUserNotificationPrefs(opts.userId)
  return notificationsUserAllows(prefs, opts.group, opts.channel)
}

/** Test hook only. */
export function defaultPrefs(): NotificationPrefs {
  return DEFAULT_NOTIFICATION_PREFS
}