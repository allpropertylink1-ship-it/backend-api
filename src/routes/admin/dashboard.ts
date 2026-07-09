import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"

const router = Router()

router.get("/", authenticate, requireRole("ADMIN"), async (_req: Request, res: Response) => {
  try {
    const now = new Date()
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    const [totalUsers, pendingApprovals, activeProperties, pendingReviews, totalInquiries, pendingInquiries, kycPending, totalAgents, recentRegistrations, recentInquiries, userRegistrations, topCities, commissionStats, commissionPaidAgg] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.user.count({ where: { accountStatus: "PENDING_APPROVAL", deletedAt: null } }),
      prisma.property.count({ where: { moderationStatus: "APPROVED", isPublished: true, deletedAt: null } }),
      prisma.property.count({ where: { moderationStatus: "PENDING_REVIEW", deletedAt: null } }),
      prisma.inquiry.count(),
      prisma.inquiry.count({ where: { status: "PENDING" } }),
      prisma.kycDocument.count({ where: { status: "PENDING" } }),
      prisma.aplAgent.count(),
      prisma.user.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, firstName: true, lastName: true, email: true, role: true, accountStatus: true, createdAt: true, avatar: true } }),
      prisma.inquiry.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, name: true, email: true, message: true, status: true, createdAt: true } }),
      prisma.user.findMany({ where: { deletedAt: null, createdAt: { gte: thirtyDaysAgo } }, select: { createdAt: true } }),
      prisma.property.groupBy({ by: ["city"], _count: { city: true }, where: { deletedAt: null }, orderBy: { _count: { city: "desc" } }, take: 10 }),
      prisma.commission.groupBy({ by: ["status"], _count: true }),
      prisma.commission.aggregate({ where: { status: "PAID" }, _sum: { amount: true } }),
    ])

    const registrationsByDay: { date: string; count: number }[] = []
    const cursor = new Date(thirtyDaysAgo)
    while (cursor <= now) {
      const dateStr = cursor.toISOString().slice(0, 10)
      registrationsByDay.push({ date: dateStr, count: userRegistrations.filter((r) => r.createdAt.toISOString().slice(0, 10) === dateStr).length })
      cursor.setDate(cursor.getDate() + 1)
    }

    const totalCommissions = commissionStats.reduce((s, c) => s + c._count, 0)
    const pendingCommissions = commissionStats.find(c => c.status === "PENDING")?._count || 0
    const paidCommissions = commissionStats.find(c => c.status === "PAID")?._count || 0

    res.json({
      totalUsers, pendingApprovals, activeProperties, pendingReviews,
      totalInquiries, pendingInquiries, kycPending, totalAgents,
      recentRegistrations, recentInquiries,
      topCities: topCities.map((c) => ({ city: c.city, count: c._count.city })),
      registrationsByDay,
      commissions: { total: totalCommissions, pending: pendingCommissions, paid: paidCommissions, totalPaidAmount: commissionPaidAgg._sum.amount || 0 },
    })
  } catch (error) {
    console.error("[ADMIN/DASHBOARD]", "Dashboard API error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
