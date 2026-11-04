import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { invalidateCache } from "../../lib/cache-invalidate"
import { auditLogStore } from "../../lib/audit"

const router = Router()

router.get("/", requireAdmin, requirePermission("claims", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const claimType = (req.query.claimType as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    if (status) where.status = status
    if (claimType) where.claimType = claimType
    const agentId = (req.query.agentId as string) || ""
    if (agentId) where.aplAgentId = agentId
    if (search) {
      where.OR = [
        { aplAgent: { fullName: { contains: search, mode: "insensitive" } } },
        { referredUser: { firstName: { contains: search, mode: "insensitive" } } },
        { referredUser: { lastName: { contains: search, mode: "insensitive" } } },
        { referredUser: { phone: { contains: search, mode: "insensitive" } } },
      ]
    }

    const [claims, total] = await Promise.all([
      prisma.paymentClaim.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
          referredUser: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, userTypes: true, primaryUserType: true } },
          claimListings: {
            orderBy: { createdAt: "asc" },
            include: {
              property: {
                select: { id: true, title: true, slug: true, city: true, price: true, propertyType: true, moderationStatus: true },
              },
            },
          },
        },
      }),
      prisma.paymentClaim.count({ where: where as any }),
    ])

    res.json({ claims, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/stats", requireAdmin, requirePermission("claims", "read"), async (req: Request, res: Response) => {
  try {
    const [total, pending, paid, rejected] = await Promise.all([
      prisma.paymentClaim.count(),
      prisma.paymentClaim.count({ where: { status: "PENDING" } }),
      prisma.paymentClaim.count({ where: { status: "PAID" } }),
      prisma.paymentClaim.count({ where: { status: "REJECTED" } }),
    ])
    const byType = await prisma.paymentClaim.groupBy({
      by: ["claimType"],
      _sum: { amount: true },
      _count: { id: true },
    })
    res.json({ total, pending, paid, rejected, byType })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("claims", "read"), async (req: Request, res: Response) => {
  try {
    const claim = await prisma.paymentClaim.findUnique({
      where: { id: String(req.params.id) },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true, phone: true } },
        referredUser: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, userTypes: true, primaryUserType: true } },
        claimListings: {
          orderBy: { createdAt: "asc" },
          include: {
            property: {
              select: { id: true, title: true, slug: true, city: true, price: true, propertyType: true, moderationStatus: true },
            },
          },
        },
      },
    })
    if (!claim) { res.status(404).json({ error: "Claim not found" }); return }
    res.json({ claim })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("claims", "write"), async (req: Request, res: Response) => {
  try {
    const { status, adminNotes, adminModifiedAmount } = req.body
    const id = String(req.params.id)

    const existing = await prisma.paymentClaim.findUnique({ where: { id } })
    if (!existing) { res.status(404).json({ error: "Claim not found" }); return }

    const data: Record<string, unknown> = {
      reviewedById: req.adminId,
      reviewedAt: new Date(),
    }
    if (adminNotes !== undefined) data.adminNotes = adminNotes

    if (status === "PAID") {
      if (existing.status !== "PENDING" && existing.status !== "AWAITING_AGENT_ACCEPTANCE") {
        res.status(400).json({ error: "Claim cannot be marked as paid from current status" }); return
      }
      data.status = "PAID"
      data.paidAt = new Date()
    } else if (status === "MODIFIED") {
      if (existing.status !== "PENDING") {
        res.status(400).json({ error: "Only pending claims can be modified" }); return
      }
      if (!adminModifiedAmount || adminModifiedAmount <= 0) {
        res.status(400).json({ error: "adminModifiedAmount must be greater than 0" }); return
      }
      data.status = "AWAITING_AGENT_ACCEPTANCE"
      data.adminModifiedAmount = adminModifiedAmount
    } else if (status === "REJECTED") {
      if (existing.status !== "PENDING") {
        res.status(400).json({ error: "Only pending claims can be rejected" }); return
      }
      data.status = "REJECTED"
    } else {
      res.status(400).json({ error: "Invalid status" }); return
    }

    const claim = await prisma.paymentClaim.update({
      where: { id },
      data,
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
        referredUser: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
      },
    })

    await invalidateCache("claims:*")

    try {
      await auditLogStore.create({
        action: "REVIEW_CLAIM",
        entityType: "PAYMENT_CLAIM",
        entityId: id,
        oldData: { status: existing.status },
        newData: {
          status: claim.status,
          adminModifiedAmount: adminModifiedAmount ?? null,
          adminNotes: adminNotes ?? null,
          adminEmail: req.adminEmail,
        },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.json({ claim })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("claims", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action, adminNotes } = req.body as { ids?: string[]; action?: string; adminNotes?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "approve": {
        const approvedClaims = await prisma.paymentClaim.findMany({
          where: { id: { in: ids }, status: { in: ["PENDING", "AWAITING_AGENT_ACCEPTANCE"] } },
        })
        const approvedIds = approvedClaims.map(c => c.id)
        await prisma.paymentClaim.updateMany({
          where: { id: { in: approvedIds } },
          data: { status: "PAID", paidAt: new Date(), adminNotes: adminNotes || null, reviewedAt: new Date() },
        })
        break
      }
      case "reject":
        await prisma.paymentClaim.updateMany({
          where: { id: { in: ids }, status: "PENDING" },
          data: { status: "REJECTED", reviewedAt: new Date(), adminNotes: adminNotes || null },
        })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    await invalidateCache("claims:*")

    try {
      await auditLogStore.create({
        action: "BULK_CLAIM_ACTION",
        entityType: "PAYMENT_CLAIM",
        entityId: ids.join(","),
        newData: { action, count: ids.length, adminNotes: adminNotes || null, adminEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
