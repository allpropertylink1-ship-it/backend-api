import { prisma } from "./prisma"

/**
 * Admin notification channel policy — the platform MASTER switch.
 *
 * Admin-editable matrix stored in PlatformSettings.settings.notificationPolicy
 * (channel × user-category). Enforced on every member-facing PAID send as an
 * AND-gate: a channel blocked here overrides user opt-ins and feature toggles.
 *
 *  - Email:    fail-OPEN — if the policy can't be read, still send (cheap, and
 *              users expect it).
 *  - SMS/WA:   fail-CLOSED — if the policy can't be read, do NOT send (paid
 *              channels; an unknown policy must not spend).
 *  - In-app bell notifications are ALWAYS delivered (never gated) so critical
 *    verdicts (KYC, listing approval) can't be siloed by a misconfiguration.
 *  - Auth-critical delivers (OTP SMS/email, password reset, magic link, email
 *    verification, rep/admin invites, rep-program + admin emails) NEVER consult
 *    this policy.
 */

export const USER_CATEGORIES = [
  "PROPERTY_OWNER",
  "AGENT",
  "FUNDI",
  "SERVICE_PROVIDER",
  "CUSTOMER",
] as const
export type UserCategory = (typeof USER_CATEGORIES)[number]

export const NOTIFICATION_CHANNELS = ["email", "sms", "whatsapp"] as const
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number]

export type NotificationPolicyMatrix = Record<UserCategory, Record<NotificationChannel, boolean>>

export const DEFAULT_POLICY: NotificationPolicyMatrix = USER_CATEGORIES.reduce(
  (acc, cat) => {
    acc[cat] = { email: true, sms: true, whatsapp: true }
    return acc
  },
  {} as NotificationPolicyMatrix,
)

/**
 * Pure: overlay any stored matrix over the all-on defaults, stripping unknown
 * categories/channels and coercing every cell to a boolean. Cells the admin
 * never touched stay ON. Safe against arbitrary admin-panel payloads.
 */
export function normalizeNotificationPolicy(input: unknown): NotificationPolicyMatrix {
  const out: NotificationPolicyMatrix = USER_CATEGORIES.reduce((acc, cat) => {
    acc[cat] = { email: true, sms: true, whatsapp: true }
    return acc
  }, {} as NotificationPolicyMatrix)

  if (typeof input !== "object" || input === null) return out
  const raw = input as Record<string, unknown>
  for (const cat of USER_CATEGORIES) {
    const catVal = raw[cat]
    if (typeof catVal !== "object" || catVal === null) continue
    const catObj = catVal as Record<string, unknown>
    for (const channel of NOTIFICATION_CHANNELS) {
      if (typeof catObj[channel] === "boolean") out[cat][channel] = catObj[channel]
    }
  }
  return out
}

/**
 * Pure: map a user's account type onto the 5 policy categories.
 * primaryUserType wins; falls back to the first userType; blank/unrecognized
 * accounts bucket to CUSTOMER (so not-yet-onboarded members are governed by
 * the CUSTOMER row — surfaced in the admin UI help text).
 */
export function resolveUserCategory(
  primaryUserType: string | null | undefined,
  userTypes?: string[] | null,
): UserCategory {
  const pick = primaryUserType ?? userTypes?.[0] ?? "CUSTOMER"
  return (USER_CATEGORIES as readonly string[]).includes(pick) ? (pick as UserCategory) : "CUSTOMER"
}

/**
 * Pure: the fail-open/closed + explicit-toggle decision for one (category,
 * channel) against a loaded matrix. `policy` may be null when the read failed
 * or the row doesn't exist yet.
 */
export function resolveChannelDecision(
  policy: NotificationPolicyMatrix | null | undefined,
  category: UserCategory,
  channel: NotificationChannel,
): boolean {
  if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(channel)) return true
  const cell = policy?.[category]?.[channel]
  if (cell === undefined) {
    // Nothing configured (missing row / DB blip): email fails OPEN, paid fails CLOSED.
    return channel === "email"
  }
  return cell === true
}

let policyCache: { at: number; policy: NotificationPolicyMatrix | null } | null = null
const POLICY_TTL_MS = 30_000

/**
 * Load + normalize the policy (30s in-memory TTL — settings writes are rare and
 * the single row is tiny). Returns null instead of throwing so callers can apply
 * per-channel fail-open/closed in resolveChannelDecision.
 */
export async function getNotificationPolicy(): Promise<NotificationPolicyMatrix | null> {
  const now = Date.now()
  if (policyCache && now - policyCache.at < POLICY_TTL_MS) return policyCache.policy
  let policy: NotificationPolicyMatrix | null = null
  try {
    const row = await prisma.platformSettings.findUnique({
      where: { id: "singleton" },
      select: { settings: true },
    })
    const settings = row?.settings as Record<string, unknown> | undefined
    policy = normalizeNotificationPolicy(settings?.notificationPolicy ?? null)
  } catch (error) {
    console.error("[NOTIFICATION-POLICY]", "Policy load failed (fail-open email / fail-closed paid):", error instanceof Error ? error.message : error)
    policy = null
  }
  policyCache = { at: now, policy }
  return policy
}

/** Convenience wrapper used at send sites. */
export async function canUseChannel(category: UserCategory, channel: NotificationChannel): Promise<boolean> {
  const policy = await getNotificationPolicy()
  return resolveChannelDecision(policy, category, channel)
}

export async function channelAllowedForUser(
  user: { primaryUserType?: string | null; userTypes?: string[] | null },
  channel: NotificationChannel,
): Promise<boolean> {
  return canUseChannel(resolveUserCategory(user.primaryUserType, user.userTypes), channel)
}

/** Test hook: clear the cache (unit tests + admin-save invalidation). */
export function clearNotificationPolicyCache(): void {
  policyCache = null
}