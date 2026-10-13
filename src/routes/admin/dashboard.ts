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

router.get("/", requireAdmin, requirePermission("dashboard", "read"), async (_req: Request, res: Response) => {
  try {
    if (dashboardCache && Date.now() - dashboardCache.at < DASHBOARD_TTL_MS) {
      return res.json(dashboardCache.data)
    }
    const now = new Date()
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    const [totalUsers, pendingApprovals, activeProperties, pendingReviews, kycPending, totalAgents, totalServices, totalReviews, unreadMessages, recentRegistrations, userRegistrations, topCities, recentProperties, recentServices, pendingClaimsCount, oldestPendingClaim, openDisputesCount, oldestOpenDispute, unresolvedContactsCount, oldestUnresolvedContact, oldestUnreadMessage, oldestPendingApproval, oldestKycPending, oldestPendingReview] = await Promise.all([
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
      prisma.user.findMany({ where: { deletedAt: null, createdAt: { gte: thirtyDaysAgo } }, select: { createdAt: true } }),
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
    ])

    const registrationsByDay: { date: string; count: number }[] = []
    const cursor = new Date(thirtyDaysAgo)
    while (cursor <= now) {
      const dateStr = cursor.toISOString().slice(0, 10)
      registrationsByDay.push({ date: dateStr, count: userRegistrations.filter((r) => r.createdAt.toISOString().slice(0, 10) === dateStr).length })
      cursor.setDate(cursor.getDate() + 1)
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
    }
    dashboardCache = { at: Date.now(), data: payload }
    res.json(payload)
  } catch (error) {
    console.error("[ADMIN/DASHBOARD]", "Dashboard API error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
