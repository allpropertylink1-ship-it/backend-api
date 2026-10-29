import { prisma } from "./prisma"
import { slugifyCity } from "./slug"
import { createNotification } from "../services/notification"
import { sendSms } from "../services/sms"
import { sendWhatsApp } from "../services/whatsapp"
import { sendSavedSearchMatchEmail } from "../services/email"
import { FANOUT_CAP, isUnderAlertCap } from "./alert-channel"
import { shouldDeliverPaid } from "./user-notification-prefs"

/**
 * Saved-search matcher — the FAQ-advertised "save a search, get alerts".
 *
 * FIRES ONLY from user-facing listing-create paths (owner POST + rep POST),
 * NEVER from admin imports/fixtures/migrations (bulk backfills would fan out
 * thousands of alerts). Matches at create-time: Phase 3 publishes on create
 * (moderationStatus APPROVED + isPublished true), so no publish event exists
 * yet. If a draft→publish flow appears, hook this there too.
 */

export interface SavedSearchCriteria {
  query?: string
  city?: string
  propertyType?: string
  listingPurpose?: string
  minPrice?: number
  maxPrice?: number
  bedrooms?: number
}

interface MatchProperty {
  id: string
  title: string
  description: string
  city: string
  region: string
  propertyType: string
  listingPurpose: string | null
  price: number | null
  bedrooms: number | null
  slug: string
  units?: { bedrooms: number | null; price: number | null }[]
}

function effectivePrice(p: MatchProperty): number | null {
  if (p.price !== null && p.price !== undefined) return Number(p.price)
  const unitPrices = (p.units ?? [])
    .map((u) => (u.price === null || u.price === undefined ? NaN : Number(u.price)))
    .filter((v) => Number.isFinite(v))
  return unitPrices.length > 0 ? Math.min(...unitPrices) : null
}

function effectiveBeds(p: MatchProperty): number | null {
  if (p.bedrooms !== null && p.bedrooms !== undefined && p.bedrooms > 0) return Number(p.bedrooms)
  const unitBeds = (p.units ?? [])
    .map((u) => (u.bedrooms === null || u.bedrooms === undefined ? 0 : Number(u.bedrooms)))
    .filter((b) => b > 0)
  return unitBeds.length > 0 ? Math.max(...unitBeds) : null
}

function includesInsensitive(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase())
}

/**
 * Pure AND-semantics matcher. Unit-testable; no DB access.
 */
export function matchesCriteria(criteria: SavedSearchCriteria, p: MatchProperty): boolean {
  if (criteria.query) {
    const q = criteria.query.trim()
    if (q) {
      const hay = `${p.title} ${p.description || ""} ${p.city} ${p.region || ""}`
      if (!includesInsensitive(hay, q)) return false
    }
  }
  if (criteria.city) {
    const c = criteria.city.trim()
    if (c && !includesInsensitive(p.city, c)) return false
  }
  if (criteria.propertyType) {
    const t = criteria.propertyType.trim().toUpperCase()
    if (t && p.propertyType.trim().toUpperCase() !== t) return false
  }
  if (criteria.listingPurpose) {
    const lp = criteria.listingPurpose.trim().toUpperCase()
    if (lp && (p.listingPurpose || "").trim().toUpperCase() !== lp) return false
  }
  const price = effectivePrice(p)
  if (criteria.minPrice != null && price !== null && price < criteria.minPrice) return false
  if (criteria.maxPrice != null && price !== null && price > criteria.maxPrice) return false
  if (criteria.bedrooms != null) {
    const beds = effectiveBeds(p)
    if (beds === null || beds < criteria.bedrooms) return false
  }
  return true
}

function propertyPath(p: MatchProperty): string {
  const base = (p.propertyType || "").toUpperCase() === "LAND" ? "/land" : "/properties"
  return `${base}/${slugifyCity(p.city)}/${p.slug}`
}

export interface SavedSearchMatchContext {
  /** "user" (owner POST /api/properties) or "rep" (rep referral create). */
  source: "user" | "rep"
}

/**
 * Fire-and-forget matcher entry point. NEVER awaited by callers, NEVER throws.
 * Dedupes per user per listing; enforces per-listing channel fan-out caps and
 * per-user daily budgets (SMS 2, WhatsApp 2) + optional email. One in-app
 * SAVED_SEARCH_MATCH notification per matching user.
 */
export async function runSavedSearchMatch(propertyId: string, _ctx: SavedSearchMatchContext): Promise<void> {
  try {
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true, title: true, description: true, city: true, region: true,
        propertyType: true, listingPurpose: true, price: true, bedrooms: true, slug: true,
        status: true, deletedAt: true, isPublished: true, moderationStatus: true,
        units: { select: { bedrooms: true, price: true } },
      },
    })
    if (!property) return

    // An unavailable listing must never match (or re-match) a saved search.
    if (
      property.deletedAt ||
      property.status !== "AVAILABLE" ||
      !property.isPublished ||
      property.moderationStatus !== "APPROVED"
    ) {
      return
    }

    const searches = await prisma.savedSearch.findMany({ where: { active: true } })
    if (searches.length === 0) return

    // Per-user dedupe: a user's FIRST matching search wins (avoids the same
    // listing hitting 3 searches of one person with 3 identical alerts).
    const byUser = new Map<string, typeof searches[number]>()
    const matchedSearchIds = new Set<string>()
    for (const s of searches) {
      const crit = (s.criteria ?? {}) as SavedSearchCriteria
      if (!matchesCriteria(crit, property as MatchProperty)) continue
      if (!byUser.has(s.userId)) byUser.set(s.userId, s)
      matchedSearchIds.add(s.id)
    }
    if (byUser.size === 0) return

    const users = await prisma.user.findMany({
      where: { id: { in: Array.from(byUser.keys()) } },
      select: { id: true, email: true, phone: true, phoneVerified: true, primaryUserType: true, userTypes: true },
    })
    const userById = new Map(users.map((u) => [u.id, u]))
    // Admin MASTER policy ANDED with this user's own preferences — the
    // membership paid-send gate (email/SMS/WhatsApp only; bell never gated).
    const deliverPaid = (user: { id: string; primaryUserType?: string | null; userTypes?: string[] | null }, channel: "email" | "sms" | "whatsapp") =>
      shouldDeliverPaid({ userId: user.id, user, group: "SAVED_SEARCH_MATCH", channel })
    const link = propertyPath(property as MatchProperty)
    const title = property.title
    const city = property.city
    const typeLabel = (property.propertyType || "").toLowerCase().replace(/_/g, " ")
    const typeCity = [typeLabel, city].filter(Boolean).join(" in ")

    // Per-listing fan-out caps (channel is the cost guard at the hot-listing
    // scale, before per-user budgets kick in).
    let emailSent = 0
    let smsSent = 0
    let whatsappSent = 0

    const notificationRows: {
      userId: string; type: "SAVED_SEARCH_MATCH"; title: string; message: string; link: string
    }[] = []

    for (const [userId, search] of byUser) {
      notificationRows.push({
        userId,
        type: "SAVED_SEARCH_MATCH",
        title: "New matching property",
        message: `${title} (${typeCity}). Tap to view.`,
        link,
      })

      const user = userById.get(userId)
      if (!user) continue

      // Email
      if (search.notifyEmail && user.email && emailSent < FANOUT_CAP.EMAIL && (await deliverPaid(user, "email"))) {
        emailSent += 1
        void sendSavedSearchMatchEmail({ to: user.email, property: { title, city: property.city as string, slug: property.slug as string } }).catch(() => {})
      }

      // SMS (+ daily budget + admin/user policy)
      if (search.notifySms && user.phone && smsSent < FANOUT_CAP.SMS && (await deliverPaid(user, "sms"))) {
        try {
          if (await isUnderAlertCap(user.id, "SMS")) {
            smsSent += 1
            void sendSms(user.phone, `${title} (${typeCity}). View on All Property Link: ${link}`, {
              purpose: "SAVED_SEARCH_ALERT",
              userId: user.id,
            }).catch(() => {})
          }
        } catch { /* budget check failed — skip channel */ }
      }

      // WhatsApp (+ verified phone + daily budget + admin/user policy)
      if (search.notifyWhatsApp && user.phone && user.phoneVerified && whatsappSent < FANOUT_CAP.WHATSAPP && (await deliverPaid(user, "whatsapp"))) {
        try {
          const priceLabel = effectivePrice(property as MatchProperty)
          const priceText = priceLabel !== null ? `KES ${priceLabel.toLocaleString()}` : "Price on request"
          if (await isUnderAlertCap(user.id, "WHATSAPP")) {
            whatsappSent += 1
            void sendWhatsApp(
              user.phone,
              "apl_new_listing_match",
              { body: [typeLabel, city, title.slice(0, 60), priceText], url: link },
              { purpose: "SAVED_SEARCH_ALERT", userId: user.id },
            ).catch(() => {})
          }
        } catch { /* budget check failed — skip channel */ }
      }
    }

    await prisma.notification.createMany({ data: notificationRows })
    if (matchedSearchIds.size > 0) {
      await prisma.savedSearch.updateMany({
        where: { id: { in: Array.from(matchedSearchIds) } },
        data: { lastMatchedAt: new Date() },
      })
    }
  } catch (error) {
    console.error("[SAVED-SEARCH]", "Matcher error:", error instanceof Error ? error.message : error)
  }
}

/**
 * Invalidate a property from future saved-search match results.
 *
 * The persistent mark is the property's own availability
 * (status/deletedAt/isPublished/moderationStatus), which callers
 * (markNoLongerAvailable, deactivateListing, purge) already set before
 * invoking this hook. runSavedSearchMatch guards on availability, so an
 * invalidated property can never be (re-)matched. Kept as an explicit,
 * nameable hook so call sites document intent and a future exclusion table
 * can be added here without touching callers.
 */
export async function invalidateSavedSearchMatchesForProperty(propertyId: string): Promise<void> {
  // Enforcement lives in runSavedSearchMatch's availability guard.
  return
}