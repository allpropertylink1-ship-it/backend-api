import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

// Shared-host: dashboard fans out to ~24 queries; cache 60s so concurrent
// admin tabs don't hammer PG. Invalidated on writes via dashboard:* key
// would be overkill — TTL is sufficient for these aggregates.
let dashboardCache: { at: number; data: unknown } | null = null
const DASHBOARD_TTL_MS = 60 * 1000

const oldestSelect = { createdAt: true } as const

// Africa/Nairobi is UTC+3 year-round (no DST). Bucketing by UTC date
// misattributes 00:00–02:59 EAT signups to the previous day, so all
// registration buckets use Nairobi wall-calendar days instead.
const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000

function toNairobiDateString(d: Date): string {
  return new Date(d.getTime() + NAIROBI_OFFSET_MS).toISOString().slice(0, 10)
}

const KNOWN_USER_TYPES = [
  "PROPERTY_OWNER",
  "AGENT",
  "FUNDI",
  "SERVICE_PROVIDER",
  "CUSTOMER",
] as const

type KnownUserType = (typeof KNOWN_USER_TYPES)[number]

function categorizeUserType(primary: string | null | undefined, all: string[]): KnownUserType | "OTHER" {
  const pick = primary ?? all[0] ?? "OTHER"
  return (KNOWN_USER_TYPES as readonly string[]).includes(pick) ? (pick as KnownUserType) : "OTHER"
}

router.get("/", requireAdmin, requirePermission("dashboard", "read"), async (_req: Request, res: Response) => {
  try {
    if (dashboardCache && Date.now() - dashboardCache.at < DASHBOARD_TTL_MS) {
      return res.json(dashboardCache.data)
    }
    const now = new Date()
    // Start of today in Nairobi (as a UTC instant), so the 30 buckets are
    // full Nairobi calendar days, not a sliding 30x24h UTC window.
    const nairobiTodayStr = toNairobiDateString(now)
    const startOfTodayNairobiUtc = Date.parse(`${nairobiTodayStr}T00:00:00Z`) - NAIROBI_OFFSET_MS
    const thirtyDaysAgo = new Date(startOfTodayNairobiUtc - 29 * 24 * 60 * 60 * 1000)

    const [totalUsers, pendingApprovals, activeProperties, pendingReviews, kycPending, totalAgents, totalServices, totalReviews, unreadMessages, recentRegistrations, userRegistrations, topCities, recentProperties, recentServices, pendingClaimsCount, oldestPendingClaim, openDisputesCount, oldestOpenDispute, unresolvedContactsCount, oldestUnresolvedContact, oldestUnreadMessage, oldestPendingApproval, oldestKycPending, oldestPendingReview, mostSavedProperties, totalFavorites] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.user.count({ where: { accountStatus: "PENDING_APPROVAL", deletedAt: null } }),
      prisma.property.count({ where: { moderationStatus: "APPROVED", isPublished: true, deletedAt: null } }),
      prisma.property.count({ where: { moderationStatus: "PENDING_REVIEW", deletedAt: null } }),
      prisma.kycDocument.count({ where: { status: "PENDING" } }),
      prisma.aplAgent.count(),
      prisma.serviceListing.count({ where: { deletedAt: null } }),
      prisma.review.count(),
      prisma.contactMessage.count({ where: { read: false } }),
      prisma.user.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, firstName: true, lastName: true, email: true, role: true, accountStatus: true, createdAt: true, avatar: true } }),
      prisma.user.findMany({ where: { deletedAt: null, createdAt: { gte: thirtyDaysAgo } }, select: { createdAt: true, primaryUserType: true, userTypes: true } }),
      prisma.property.groupBy({ by: ["city"], _count: { city: true }, where: { deletedAt: null }, orderBy: { _count: { city: "desc" } }, take: 10 }),
      prisma.property.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, title: true, city: true, moderationStatus: true, createdAt: true } }),
      prisma.serviceListing.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, title: true, city: true, moderationStatus: true, createdAt: true } }),
      prisma.paymentClaim.count({ where: { status: "PENDING" } }),
      prisma.paymentClaim.findFirst({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, select: oldestSelect }),
      prisma.dispute.count({ where: { status: { notIn: ["RESOLVED", "REJECTED"] } } }),
      prisma.dispute.findFirst({ where: { status: { notIn: ["RESOLVED", "REJECTED"] } }, orderBy: { createdAt: "asc" }, select: oldestSelect }),
      prisma.contactMessage.count({ where: { resolved: false } }),
      prisma.contactMessage.findFirst({ where: { resolved: false }, orderBy: { createdAt: "asc" }, select: oldestSelect }),
      prisma.contactMessage.findFirst({ where: { read: false }, orderBy: { createdAt: "asc" }, select: oldestSelect }),
      prisma.user.findFirst({ where: { accountStatus: "PENDING_APPROVAL", deletedAt: null }, orderBy: { createdAt: "asc" }, select: oldestSelect }),
      prisma.kycDocument.findFirst({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, select: oldestSelect }),
      prisma.property.findFirst({ where: { moderationStatus: "PENDING_REVIEW", deletedAt: null }, orderBy: { createdAt: "asc" }, select: oldestSelect }),
      // Most-saved properties: ORDER BY relation count (Prisma supports
      // ordering by the to-many `favorites` _count).
      prisma.property.findMany({
        where: { deletedAt: null },
        orderBy: { favorites: { _count: "desc" } },
        take: 5,
        select: { id: true, title: true, city: true, price: true, _count: { select: { favorites: true } } },
      }),
      prisma.favorite.count(),
    ])

    // 30 Nairobi calendar days ending today. Each entry keeps the total
    // plus a per-type breakdown so the admin chart can stack-color by
    // PROPERTY_OWNER / AGENT / FUNDI / SERVICE_PROVIDER / CUSTOMER / OTHER.
    // A user counts exactly once, by primaryUserType ?? userTypes[0].
    const registrationsByDay: { date: string; count: number; byType: Record<string, number> }[] = []
    for (let i = 29; i >= 0; i -= 1) {
      const dayInstant = new Date(startOfTodayNairobiUtc - i * 24 * 60 * 60 * 1000)
      // dayInstant is a UTC instant; adding the offset back gives the Nairobi wall date.
      const dateStr = new Date(dayInstant.getTime() + NAIROBI_OFFSET_MS).toISOString().slice(0, 10)
      const dayRows = userRegistrations.filter((r) => toNairobiDateString(r.createdAt) === dateStr)
      const byType: Record<string, number> = {}
      for (const row of dayRows) {
        const key = categorizeUserType(row.primaryUserType, row.userTypes ?? [])
        byType[key] = (byType[key] ?? 0) + 1
      }
      registrationsByDay.push({ date: dateStr, count: dayRows.length, byType })
    }

    const payload = {
      totalUsers, pendingApprovals, activeProperties, pendingReviews,
      kycPending, totalAgents, totalServices, totalReviews, unreadMessages,
      recentRegistrations,
      recentProperties,
      recentServices,
      queue: {
        pendingApprovals: { count: pendingApprovals, oldestCreatedAt: oldestPendingApproval?.createdAt ?? null },
        pendingReviews: { count: pendingReviews, oldestCreatedAt: oldestPendingReview?.createdAt ?? null },
        kycPending: { count: kycPending, oldestCreatedAt: oldestKycPending?.createdAt ?? null },
        pendingClaims: { count: pendingClaimsCount, oldestCreatedAt: oldestPendingClaim?.createdAt ?? null },
        openDisputes: { count: openDisputesCount, oldestCreatedAt: oldestOpenDispute?.createdAt ?? null },
        unreadMessages: { count: unreadMessages, oldestCreatedAt: oldestUnreadMessage?.createdAt ?? null },
        unresolvedContacts: { count: unresolvedContactsCount, oldestCreatedAt: oldestUnresolvedContact?.createdAt ?? null },
      },
      topCities: topCities.map((c) => ({ city: c.city, count: c._count.city })),
      registrationsByDay,
      totalFavorites,
      mostSavedProperties: mostSavedProperties.map((p) => ({
        id: p.id, title: p.title, city: p.city, price: p.price, savedCount: p._count.favorites,
      })),
    }
    dashboardCache = { at: Date.now(), data: payload }
    res.json(payload)
  } catch (error) {
    console.error("[ADMIN/DASHBOARD]", "Dashboard API error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
