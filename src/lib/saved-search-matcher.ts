import { prisma } from "./prisma"
import { slugifyCity } from "./slug"
import { createNotification } from "../services/notification"
import { sendSms } from "../services/sms"
import { sendWhatsApp } from "../services/whatsapp"
import { sendSavedSearchMatchEmail, sendRequestMatchEmail } from "../services/email"
import { FANOUT_CAP, isUnderAlertCap } from "./alert-channel"
import { shouldDeliverPaid } from "./user-notification-prefs"
import { matchesRequest, type PropertyLike, type RequestLike } from "./request-matcher"

/**
 * Shared listing-match matcher — saved searches AND open property requests.
 *
 * FIRES ONLY from user-facing listing-create paths (owner POST + rep POST),
 * NEVER from admin imports/fixtures/migrations (bulk backfills would fan out
 * thousands of alerts). Matches at create-time: Phase 3 publishes on create
 * (moderationStatus APPROVED + isPublished true), so no publish event exists
 * yet. If a draft→publish flow appears, hook this there too.
 *
 * Dedupe rule: ONE match alert per user per listing, across saved searches and
 * requests. The `ListingMatchAlert` row (propertyId, userId) is written before
 * any send. If it already exists, all channels are skipped for that user.
 * A reply by an owner/agent (REQUEST_RESPONSE) is a separate event and does
 * not use this table.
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
  address?: string | null
  city: string
  region: string
  propertyType: string
  listingPurpose: string | null
  subType?: string | null
  price: number | null
  pricePeriod?: string | null
  currency?: string | null
  bedrooms: number | null
  bathrooms?: number | null
  area?: number | null
  plotSize?: { toString(): string } | number | string | null
  plotSizeUnit?: string | null
  features?: string[] | null
  slug: string
  units?: {
    bedrooms: number | null
    bathrooms?: number | null
    price: number | null
    pricePeriod?: string | null
    listingPurpose?: string | null
    area?: number | null
    areaUnit?: string | null
    status?: string | null
  }[]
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
 * Pure AND-semantics matcher for saved searches. Unit-testable; no DB access.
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

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002"
}

type PaidChannel = "email" | "sms" | "whatsapp"
interface AlertUser {
  id: string
  email: string | null
  phone: string | null
  phoneVerified: boolean
  primaryUserType: string | null
  userTypes: string[]
}

/**
 * Fire-and-forget matcher entry point. NEVER awaited by callers, NEVER throws.
 * Handles saved searches and open requests in one pass, with one alert per
 * user per listing. One in-app notification per matching user.
 */
export async function runSavedSearchMatch(propertyId: string, _ctx: SavedSearchMatchContext): Promise<void> {
  try {
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true, title: true, description: true, address: true, city: true, region: true,
        propertyType: true, listingPurpose: true, subType: true, price: true, pricePeriod: true,
        currency: true, bedrooms: true, bathrooms: true, area: true, plotSize: true, plotSizeUnit: true,
        features: true, slug: true,
        status: true, deletedAt: true, isPublished: true, moderationStatus: true,
        units: { select: { bedrooms: true, bathrooms: true, price: true, pricePeriod: true, listingPurpose: true, area: true, areaUnit: true, status: true } },
      },
    })
    if (!property) return

    // An unavailable listing must never match (or re-match) a saved search or request.
    if (
      property.deletedAt ||
      property.status !== "AVAILABLE" ||
      !property.isPublished ||
      property.moderationStatus !== "APPROVED"
    ) {
      return
    }

    const now = new Date()
    const [searches, requests] = await Promise.all([
      prisma.savedSearch.findMany({ where: { active: true } }),
      prisma.propertyRequest.findMany({
        where: { status: "OPEN", hiddenAt: null, expiresAt: { gt: now } },
      }),
    ])
    if (searches.length === 0 && requests.length === 0) return

    type MatchedRequest = typeof requests[number]
    interface UserMatch {
      search?: typeof searches[number]
      requests: MatchedRequest[]
    }
    const byUser = new Map<string, UserMatch>()
    const matchedSearchIds = new Set<string>()
    const matchedRequestIds = new Set<string>()

    for (const s of searches) {
      const crit = (s.criteria ?? {}) as SavedSearchCriteria
      if (!matchesCriteria(crit, property as unknown as MatchProperty)) continue
      matchedSearchIds.add(s.id)
      const entry = byUser.get(s.userId) ?? { requests: [] }
      // Per-user dedupe: a user's FIRST matching search wins.
      if (!entry.search) entry.search = s
      byUser.set(s.userId, entry)
    }

    for (const r of requests) {
      if (!matchesRequest(r as unknown as RequestLike, property as unknown as PropertyLike)) continue
      matchedRequestIds.add(r.id)
      const entry = byUser.get(r.userId) ?? { requests: [] }
      entry.requests.push(r)
      byUser.set(r.userId, entry)
    }

    if (byUser.size === 0) return

    const users = await prisma.user.findMany({
      where: { id: { in: Array.from(byUser.keys()) } },
      select: { id: true, email: true, phone: true, phoneVerified: true, primaryUserType: true, userTypes: true },
    })
    const userById = new Map(users.map((u) => [u.id, u]))

    const link = propertyPath(property as unknown as MatchProperty)
    const title = property.title
    const city = property.city
    const typeLabel = (property.propertyType || "").toLowerCase().replace(/_/g, " ")
    const typeCity = [typeLabel, city].filter(Boolean).join(" in ")

    // Per-listing fan-out caps (channel is the cost guard at the hot-listing
    // scale, before per-user budgets kick in).
    let emailSent = 0
    let smsSent = 0
    let whatsappSent = 0

    for (const [userId, match] of byUser) {
      const user = userById.get(userId) as AlertUser | undefined
      if (!user) continue

      const matchesSearch = !!match.search
      const matchesReq = match.requests.length > 0
      const requestTitle = match.requests[0]?.title ?? ""

      // Dedupe first: one match alert per user per listing. The row is written
      // before any send. If it exists (P2002), skip all channels for this user.
      try {
        await prisma.listingMatchAlert.create({
          data: { propertyId, userId, source: matchesReq ? "REQUEST" : "SAVED_SEARCH" },
        })
      } catch (error) {
        if (isUniqueViolation(error)) continue
        console.error("[SAVED-SEARCH]", "Alert dedupe write failed:", error instanceof Error ? error.message : error)
        continue // fail closed: no alert without a dedupe row
      }

      // Admin MASTER policy AND the user's own prefs. If both sources matched,
      // either matching group may allow the channel.
      const deliverPaid = async (channel: PaidChannel): Promise<boolean> => {
        if (matchesSearch && await shouldDeliverPaid({ userId: user.id, user, group: "SAVED_SEARCH_MATCH", channel })) return true
        if (matchesReq && await shouldDeliverPaid({ userId: user.id, user, group: "PROPERTY_REQUESTS", channel })) return true
        return false
      }

      const notificationTitle = "New matching property"
      const notificationMessage = matchesReq
        ? `${title} (${typeCity}). Matches ${matchesSearch ? "your saved search and your request" : "your request"} "${requestTitle}". Tap to view.`
        : `${title} (${typeCity}). Tap to view.`

      await createNotification({
        userId,
        type: matchesReq ? "REQUEST_MATCH" : "SAVED_SEARCH_MATCH",
        title: notificationTitle,
        message: notificationMessage,
        link,
      })

      const emailOn = (matchesSearch && !!match.search?.notifyEmail) || (matchesReq && match.requests.some((r) => r.notifyEmail))
      const smsOn = (matchesSearch && !!match.search?.notifySms) || (matchesReq && match.requests.some((r) => r.notifySms))
      const waOn = (matchesSearch && !!match.search?.notifyWhatsApp) || (matchesReq && match.requests.some((r) => r.notifyWhatsApp))

      // Email
      if (emailOn && user.email && emailSent < FANOUT_CAP.EMAIL && (await deliverPaid("email"))) {
        emailSent += 1
        if (matchesReq) {
          void sendRequestMatchEmail({
            to: user.email,
            property: { title, city: property.city as string, slug: property.slug as string, propertyType: property.propertyType },
            requestTitle: requestTitle,
            matchedSavedSearch: matchesSearch,
          }).catch(() => {})
        } else {
          void sendSavedSearchMatchEmail({ to: user.email, property: { title, city: property.city as string, slug: property.slug as string } }).catch(() => {})
        }
      }

      // SMS (+ daily budget + admin/user policy)
      if (smsOn && user.phone && smsSent < FANOUT_CAP.SMS && (await deliverPaid("sms"))) {
        try {
          if (await isUnderAlertCap(user.id, "SMS")) {
            smsSent += 1
            const smsBody = matchesReq
              ? `${title} (${typeCity}). Matches your request "${requestTitle}". View on All Property Link: ${link}`
              : `${title} (${typeCity}). View on All Property Link: ${link}`
            void sendSms(user.phone, smsBody, {
              purpose: "SAVED_SEARCH_ALERT",
              userId: user.id,
            }).catch(() => {})
          }
        } catch { /* budget check failed — skip channel */ }
      }

      // WhatsApp (+ verified phone + daily budget + admin/user policy).
      // Uses the approved listing-match template for both saved searches and requests.
      if (waOn && user.phone && user.phoneVerified && whatsappSent < FANOUT_CAP.WHATSAPP && (await deliverPaid("whatsapp"))) {
        try {
          const priceLabel = effectivePrice(property as unknown as MatchProperty)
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

    if (matchedSearchIds.size > 0) {
      await prisma.savedSearch.updateMany({
        where: { id: { in: Array.from(matchedSearchIds) } },
        data: { lastMatchedAt: new Date() },
      })
    }
    if (matchedRequestIds.size > 0) {
      await prisma.propertyRequest.updateMany({
        where: { id: { in: Array.from(matchedRequestIds) } },
        data: { lastMatchedAt: new Date() },
      })
    }
  } catch (error) {
    console.error("[SAVED-SEARCH]", "Matcher error:", error instanceof Error ? error.message : error)
  }
}

/**
 * Invalidate a property from future match results.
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
